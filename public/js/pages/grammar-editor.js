// Admin: the blank page for one grammar note. Write or paste text and pictures, add windows from the library,
// and keep unfinished work as a draft. Drafts save by themselves; posted notes are saved with "Save changes".
// Undo and redo work while this page is open; history across sessions is a later phase.
import { h, raw, api, state, toast, modal, confirmDialog, transliterate } from '../core.js';
import { chip, labels, openPicker } from './dictionary-admin.js';
import { shrinkPicture } from './card-editor.js';
import { PALETTE, TYPES, NESTABLE, newBlock, newId, youtubeId } from '/shared/blocks.js';
import { sanitizeRich } from '/shared/rich.js';
import { renderBlocks, bindBlocks } from '../grammar-blocks.js';

const AUTOSAVE_MS = 20000;
const TYPING_MS = 700;
const HISTORY_MAX = 30;
const MEDIA_MAX_BYTES = 450 * 1024;
const GROUPS = ['Text', 'Examples', 'Structure', 'Media', 'Interactive'];
const mediaUrl = (id) => `/api/grammar-media/${id}`;
const rich = (html) => raw(sanitizeRich(html));
const clampPct = (v) => Math.min(100, Math.max(0, Math.round(v * 10) / 10));

function startState(note) {
  const blocks = note?.blocks ? structuredClone(note.blocks) : [];
  return {
    id: note?.id ?? null,
    tmp: `new-${Date.now()}`,
    title: note?.title ?? '',
    level: note?.level ?? null,
    topicId: note?.topicId ?? null,
    categoryId: note?.categoryId ?? null,
    status: note?.status ?? 'draft',
    lang: note?.lang ?? state.lang,
    blocks,
    problems: note?.validation?.problems ?? [],
    dirty: false, saving: false, savedAt: null,
    undo: [], redo: [], lastSnap: JSON.stringify(blocks), typing: null,
    pendingPick: null, activeRich: null,
  };
}

// ---------- the block tree: a path is "2" (top level) or "2.tabs.0.1" (inside tab 0 of block 2)
function listAt(S, prefix) {
  if (!prefix) return S.blocks;
  const t = prefix.split('.');
  let list = S.blocks;
  for (let i = 0; i < t.length; i += 3) {
    const block = list?.[Number(t[i])];
    const group = block?.data?.[t[i + 1]]?.[Number(t[i + 2])];
    if (!group) return null;
    list = group.blocks;
  }
  return list;
}
function resolve(S, path) {
  const t = String(path).split('.');
  const index = Number(t.pop());
  const list = listAt(S, t.join('.'));
  const block = list?.[index];
  return block ? { list, index, block } : null;
}
function setDeep(obj, key, value) {
  const parts = key.split('.');
  let cur = obj;
  for (const k of parts.slice(0, -1)) cur = cur[k];
  cur[parts[parts.length - 1]] = value;
}
function cloneWithIds(block) {
  const c = JSON.parse(JSON.stringify(block));
  const walk = (b) => { b.id = newId(); for (const part of [...(b.data?.tabs || []), ...(b.data?.sections || [])]) part.blocks.forEach(walk); };
  walk(c);
  return c;
}
const readDataUrl = (file) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => fail(new Error('This file could not be read.')); r.readAsDataURL(file); });

async function uploadMedia(kind, file) {
  let dataUrl;
  if (kind === 'image') {
    if (!file.type.startsWith('image/')) throw new Error('Choose a picture file.');
    dataUrl = await shrinkPicture(file);
    if (!dataUrl) throw new Error('This picture could not be read. Try a JPEG or PNG.');
  } else {
    if (file.size > MEDIA_MAX_BYTES) throw new Error('This audio file is larger than 450 KB. Make it smaller and try again.');
    dataUrl = await readDataUrl(file);
  }
  return (await api('/admin/grammar-media', { method: 'POST', body: { dataUrl } })).id;
}

function askName(title) {
  return new Promise((done) => {
    modal({
      title,
      body: h`<form data-ask><label class="field"><span>Name</span><input name="name" maxlength="80" required></label><div class="btn-row"><button class="btn" type="submit">Save</button></div></form>`,
      onMount(el, close) {
        el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(e.target.name.value.trim()); close(); });
      },
      onClose: () => done(''),
    });
  });
}

// ---------- form pieces
const F = {
  text: (label, value, key, max = 300, ph = '', lang = '') => h`<label class="field"><span>${label}</span><input data-set="${key}" value="${value ?? ''}" maxlength="${max}" placeholder="${ph}" ${lang ? h`lang="${lang}"` : ''}></label>`,
  area: (label, value, key, max = 1000, rows = 2) => h`<label class="field ge-wide"><span>${label}</span><textarea data-set="${key}" rows="${rows}" maxlength="${max}">${value ?? ''}</textarea></label>`,
  color: (value) => h`<label class="field"><span>Colour</span><select data-set="color">${PALETTE.map((c) => h`<option value="${c}" ${c === value ? raw('selected') : ''}>${c}</option>`)}</select></label>`,
  rich: (label, html) => h`<div class="field ge-wide"><span>${label}</span><div class="ge-rich" contenteditable="true" spellcheck="true" data-set="html" data-placeholder="Write here…">${rich(html)}</div></div>`,
  row: (inner) => h`<div class="ge-row">${inner}</div>`,
};

/** The editing form for one block, by type. `path` is the block's path, used for nested lists. */
function body(S, b, path, depth) {
  const d = b.data;
  const lang = S.lang;
  switch (b.type) {
    case 'text': return F.rich('Text', d.html);
    case 'transliteration': return h`${F.text('Tamil line', d.text, 'text', 300, '', lang)}${F.text('Romanisation', d.roman, 'roman', 300)}${F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="translit">Suggest romanisation</button>`)}`;
    case 'divider': return h`<hr class="gb-divider">`;
    case 'textPanel': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}${F.rich('Text', d.html)}`;
    case 'rule': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}${F.rich('Rule', d.html)}`;
    case 'callout': return h`<label class="field"><span>Type</span><select data-set="tone">${['tip', 'warning', 'note'].map((t) => h`<option value="${t}" ${t === d.tone ? raw('selected') : ''}>${t}</option>`)}</select></label>${F.text('Title (optional)', d.title, 'title', 120)}${F.rich('Text', d.html)}`;
    case 'examplePair': return h`${F.text('Sentence', d.native, 'native', 500, '', lang)}${F.text('English', d.en, 'en', 500)}${F.text('Note (optional)', d.note, 'note', 300)}${F.color(d.color)}`;
    case 'exampleList': return h`${F.text('Title (optional)', d.title, 'title', 120)}${F.color(d.color)}
      ${d.items.map((e, i) => h`<div class="ge-item"><input lang="${lang}" data-set="items.${i}.native" value="${e.native}" placeholder="Sentence" maxlength="500" aria-label="Sentence ${i + 1}"><input data-set="items.${i}.en" value="${e.en}" placeholder="English" maxlength="500" aria-label="English ${i + 1}"><input data-set="items.${i}.note" value="${e.note}" placeholder="Note" maxlength="300" aria-label="Note ${i + 1}">
        <button type="button" class="ge-x" data-act="mvitem" data-list="items" data-dir="-1" data-i="${i}" aria-label="Move up">↑</button><button type="button" class="ge-x" data-act="mvitem" data-list="items" data-dir="1" data-i="${i}" aria-label="Move down">↓</button><button type="button" class="ge-x" data-act="delitem" data-list="items" data-i="${i}" aria-label="Delete example">🗑</button></div>`)}
      ${F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="additem" data-list="items">+ Add example</button>`)}`;
    case 'table':
    case 'comparison': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}
      <p class="small muted">The first row is the header${b.type === 'comparison' ? '; the first column labels each row' : ''}.</p>
      <div class="ge-grid-wrap"><table class="ge-grid">${d.rows.map((r, ri) => h`<tr>${r.map((c, ci) => h`<td><input data-set="rows.${ri}.${ci}" value="${c}" maxlength="200" aria-label="Row ${ri + 1} column ${ci + 1}" ${ri === 0 ? raw('class="is-head"') : ''}></td>`)}</tr>`)}</table></div>
      ${F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="addrow">+ Row</button><button type="button" class="btn btn--small btn--ghost" data-act="delrow">− Last row</button><button type="button" class="btn btn--small btn--ghost" data-act="addcol">+ Column</button><button type="button" class="btn btn--small btn--ghost" data-act="delcol">− Last column</button>`)}`;
    case 'tabs': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}
      ${d.tabs.map((t, ti) => h`<div class="ge-sub"><div class="ge-row"><input data-set="tabs.${ti}.name" value="${t.name}" maxlength="60" placeholder="Tab name" aria-label="Tab ${ti + 1} name"><button type="button" class="btn btn--small btn--ghost" data-act="deltab" data-i="${ti}">Delete tab</button></div>
        <div class="ge-sub-blocks">${blockList(S, t.blocks, `${path}.tabs.${ti}`, depth + 1)}</div>
        ${F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="libchild" data-target="${path}.tabs.${ti}">+ Add window to this tab</button>`)}</div>`)}
      ${F.row(h`<button type="button" class="btn btn--small" data-act="addtab">+ Add tab</button>`)}`;
    case 'accordion': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}
      ${d.sections.map((s, si) => h`<div class="ge-sub"><div class="ge-row"><input data-set="sections.${si}.name" value="${s.name}" maxlength="60" placeholder="Section title" aria-label="Section ${si + 1} title"><button type="button" class="btn btn--small btn--ghost" data-act="delsec" data-i="${si}">Delete section</button></div>
        <div class="ge-sub-blocks">${blockList(S, s.blocks, `${path}.sections.${si}`, depth + 1)}</div>
        ${F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="libchild" data-target="${path}.sections.${si}">+ Add window to this section</button>`)}</div>`)}
      ${F.row(h`<button type="button" class="btn btn--small" data-act="addsec">+ Add section</button>`)}`;
    case 'image': return h`${d.mediaId ? h`<img class="ge-preview" src="${mediaUrl(d.mediaId)}" alt="">` : h`<p class="small muted">No picture yet.</p>`}
      ${F.row(h`<button type="button" class="btn btn--small" data-act="pick" data-kind="image">${d.mediaId ? 'Change picture' : 'Choose picture'}</button>`)}
      ${F.text('Caption (optional)', d.caption, 'caption', 300)}${F.text('Description for screen readers', d.alt, 'alt', 200)}`;
    case 'audio': return h`${F.text('Title', d.title, 'title', 120)}
      ${d.mediaId ? h`<audio controls preload="none" src="${mediaUrl(d.mediaId)}"></audio>` : h`<p class="small muted">No audio yet (MP3, OGG, WAV or MP4, up to 450 KB).</p>`}
      ${F.row(h`<button type="button" class="btn btn--small" data-act="pick" data-kind="audio">${d.mediaId ? 'Change audio' : 'Choose audio'}</button>`)}
      ${F.area('Transcript (optional)', d.transcript, 'transcript', 5000, 4)}`;
    case 'video': {
      const vid = youtubeId(d.url);
      return h`${F.text('Title', d.title, 'title', 120)}${F.text('YouTube link or video ID', d.url, 'url', 300)}
        <p class="small ${vid ? 'muted' : 'status-failed'} ge-vid">${vid ? `Video ID: ${vid}` : d.url ? 'Not a YouTube link' : 'Paste a link to start'}</p>${F.text('Caption (optional)', d.caption, 'caption', 300)}`;
    }
    case 'reveal': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}${F.area('Front (what the learner sees)', d.front, 'front', 500)}${F.area('Back (shown after tapping)', d.back, 'back', 1000)}`;
    case 'quiz': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}${F.area('Question', d.question, 'question', 500)}
      <fieldset class="ge-opts"><legend>Options — mark the correct one</legend>
        ${d.options.map((o, i) => h`<div class="ge-item"><input type="radio" name="correct-${path}" value="${i}" data-set="correct" data-num ${i === d.correct ? raw('checked') : ''} aria-label="Option ${i + 1} is correct"><input data-set="options.${i}" value="${o}" maxlength="200" placeholder="Option ${i + 1}" aria-label="Option ${i + 1}">${d.options.length > 2 ? h`<button type="button" class="ge-x" data-act="delitem" data-list="options" data-i="${i}" aria-label="Delete option">🗑</button>` : ''}</div>`)}
        ${d.options.length < 8 ? F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="additem" data-list="options">+ Add option</button>`) : ''}</fieldset>
      ${F.area('Explanation (shown after the answer)', d.explanation, 'explanation', 1000)}`;
    case 'fillBlank': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}${F.text('Sentence (write ___ for the gap)', d.sentence, 'sentence', 500, 'Ali ___ every day.', lang)}${F.text('Correct word for the gap', d.answer, 'answer', 100, '', lang)}${F.text('Hint (optional)', d.hint, 'hint', 200)}${F.area('Explanation (optional)', d.explanation, 'explanation', 1000)}`;
    case 'ordering': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}<p class="small muted">Write the parts in the correct order. The learner gets them shuffled.</p>
      ${d.parts.map((p, i) => h`<div class="ge-item"><input lang="${lang}" data-set="parts.${i}" value="${p}" maxlength="200" aria-label="Part ${i + 1}"><button type="button" class="ge-x" data-act="mvitem" data-list="parts" data-dir="-1" data-i="${i}" aria-label="Move up">↑</button><button type="button" class="ge-x" data-act="mvitem" data-list="parts" data-dir="1" data-i="${i}" aria-label="Move down">↓</button><button type="button" class="ge-x" data-act="delitem" data-list="parts" data-i="${i}" aria-label="Delete part">🗑</button></div>`)}
      ${d.parts.length < 12 ? F.row(h`<button type="button" class="btn btn--small btn--ghost" data-act="additem" data-list="parts">+ Add part</button>`) : ''}`;
    case 'hotspots': return h`${F.text('Title', d.title, 'title', 120)}${F.color(d.color)}
      ${d.mediaId ? h`<div class="ge-hot-edit" data-hot><img src="${mediaUrl(d.mediaId)}" alt="">${d.points.map((p, i) => h`<span class="gb-dot" style="left:${p.x}%;top:${p.y}%">${i + 1}</span>`)}</div><p class="small muted">Click on the picture to add a point (up to 20).</p>` : h`<p class="small muted">Choose a picture first.</p>`}
      ${F.row(h`<button type="button" class="btn btn--small" data-act="pick" data-kind="image">${d.mediaId ? 'Change picture' : 'Choose picture'}</button>`)}
      ${d.points.map((p, i) => h`<div class="ge-item"><span class="ge-num">${i + 1}</span><input data-set="points.${i}.label" value="${p.label}" maxlength="120" placeholder="Label" aria-label="Label for point ${i + 1}"><button type="button" class="ge-x" data-act="delitem" data-list="points" data-i="${i}" aria-label="Delete point">🗑</button></div>`)}`;
    default: return '';
  }
}

function card(S, b, path, index, count, depth) {
  return h`<div class="ge-block" data-path="${path}" data-type="${b.type}">
    <div class="ge-bar"><span class="ge-kind">${TYPES[b.type].title}</span>
      <span class="ge-bar-btns">
        <button type="button" data-act="mv" data-dir="-1" aria-label="Move up" title="Move up" ${index === 0 ? raw('disabled') : ''}>↑</button>
        <button type="button" data-act="mv" data-dir="1" aria-label="Move down" title="Move down" ${index === count - 1 ? raw('disabled') : ''}>↓</button>
        <button type="button" data-act="tpl" aria-label="Save as template" title="Save as template">☆</button>
        <button type="button" data-act="del" aria-label="Delete this block" title="Delete">🗑</button>
      </span></div>
    <div class="ge-body">${body(S, b, path, depth)}</div></div>`;
}

function blockList(S, list, base, depth) {
  return list.length
    ? list.map((b, i) => card(S, b, base ? `${base}.${i}` : `${i}`, i, list.length, depth))
    : h`<p class="small muted ge-none">Nothing here yet.</p>`;
}

const FORMAT = h`<div class="ge-fmt" data-fmt role="toolbar" aria-label="Text style">
  <button type="button" data-cmd="h2">H2</button><button type="button" data-cmd="h3">H3</button>
  <button type="button" data-cmd="bold" aria-label="Bold"><b>B</b></button><button type="button" data-cmd="italic" aria-label="Italic"><i>I</i></button><button type="button" data-cmd="underline" aria-label="Underline"><u>U</u></button>
  <span class="ge-sep"></span>
  ${PALETTE.map((c) => h`<button type="button" data-cmd="color" data-val="${c}" class="ge-sw ge-sw-${c}" aria-label="Text colour ${c}" title="Text colour ${c}"></button>`)}
  <span class="ge-sep"></span>
  ${PALETTE.map((c) => h`<button type="button" data-cmd="hl" data-val="${c}" class="ge-sw ge-hl-${c}" aria-label="Highlight ${c}" title="Highlight ${c}">▮</button>`)}
  <span class="ge-sep"></span>
  <button type="button" data-cmd="ul">• List</button><button type="button" data-cmd="ol">1. List</button><button type="button" data-cmd="blockquote">❝ Quote</button><button type="button" data-cmd="clear">Clear</button>
</div>`;

const savedText = (S) => (S.saving ? 'Saving…' : S.dirty ? 'Unsaved changes' : S.savedAt ? `Saved ${S.savedAt}` : S.id == null ? 'Not saved yet' : 'Saved');

function actionsHtml(S) {
  const st = S.status;
  const del = S.id ? h`<button type="button" class="btn btn--danger" data-del-note>Delete note</button>` : '';
  if (S.id == null || st === 'draft') return h`<button type="button" class="btn btn--ghost" data-save>Save draft</button><button type="button" class="btn" data-post="pending">Post for review</button><button type="button" class="btn btn--green" data-post="published">Publish</button>${del}`;
  if (st === 'pending') return h`<button type="button" class="btn" data-save>Save changes</button><button type="button" class="btn btn--green" data-post="published">Publish</button><button type="button" class="btn btn--ghost" data-post="draft">Move to drafts</button>${del}`;
  if (st === 'rejected') return h`<button type="button" class="btn" data-save>Save changes</button><button type="button" class="btn" data-post="pending">Post for review</button><button type="button" class="btn btn--ghost" data-post="draft">Move to drafts</button>${del}`;
  return h`<button type="button" class="btn" data-save>Save changes</button><button type="button" class="btn btn--ghost" data-post="draft">Move to drafts</button>${del}`;
}

/** The whole editor for one note. Returns the tab's HTML and the function that brings it to life. */
export async function editorTab(noteParam, cats) {
  const note = noteParam === 'new' ? null : await api(`/admin/grammar/${noteParam}`);
  const S = startState(note);
  const html = h`<div class="ge" data-editor>
    <div class="ge-head">
      <a class="btn btn--ghost btn--small" href="/admin/grammar">← All notes</a>
      <input class="ge-title" data-title aria-label="Title" placeholder="Title of the note" value="${S.title}" maxlength="160">
      <span class="ge-saved" data-saved>${savedText(S)}</span>
      <span class="status-${S.status}" data-status>${S.status}</span>
    </div>
    <div class="ge-meta">
      ${chip('level', labels({ level: S.level }).level)}${chip('tag', labels({ topic: S.topicId }).tag)}
      <label class="ge-cat"><span class="small">Category</span><select data-cat><option value="">— category —</option>${cats.map((c) => h`<option value="${c.id}" ${c.id === S.categoryId ? raw('selected') : ''}>${c.parent ? `${c.parent} › ` : ''}${c.name}</option>`)}</select></label>
      ${S.id ? h`<span class="small muted">Note #${S.id}</span>` : ''}
    </div>
    <div class="ge-tools">
      <button type="button" class="btn btn--small btn--ghost" data-top="undo" title="Undo (Ctrl+Z)">Undo</button>
      <button type="button" class="btn btn--small btn--ghost" data-top="redo" title="Redo (Ctrl+Y)">Redo</button>
      <button type="button" class="btn btn--small btn--ghost" data-top="preview">Preview</button>
      <button type="button" class="btn btn--small btn--bloom" data-top="library">+ Add window</button>
      <button type="button" class="btn btn--small" data-top="text">+ Text</button>
      <button type="button" class="btn btn--small" data-top="picture">+ Picture</button>
      ${FORMAT}
    </div>
    <div class="ge-missing" data-missing></div>
    <div class="ge-page" data-page></div>
    <div class="ge-foot" data-actions>${actionsHtml(S)}</div>
    <input type="file" data-file hidden>
  </div>`;
  return { html, mount: (root) => mountEditor(root, S, cats) };
}

function mountEditor(root, S, cats) {
  const fileInput = root.querySelector('[data-file]');
  const page = () => root.querySelector('[data-page]');
  const isEditable = () => S.status === 'draft' || S.id == null;
  const pathOf = (el) => el.closest('[data-path]')?.dataset.path;

  // draft object for the dictionary's level and tag pickers: writes go to the note
  const draft = {
    get level() { return S.level; },
    set level(v) { S.level = v || null; changed(false); },
    get topic() { return S.topicId == null ? null : String(S.topicId); },
    set topic(v) { S.topicId = v ? Number(v) : null; changed(false); },
  };

  // ---------- history (undo/redo) for this open page
  /** Records the state before the latest change, so Undo can return to it. */
  function commit() {
    clearTimeout(S.typing); S.typing = null;
    const cur = JSON.stringify(S.blocks);
    if (cur === S.lastSnap) return;
    S.undo.push(S.lastSnap);
    if (S.undo.length > HISTORY_MAX) S.undo.shift();
    S.lastSnap = cur;
    S.redo = [];
  }
  const flushTyping = () => { if (S.typing) commit(); };
  const touch = () => { clearTimeout(S.typing); S.typing = setTimeout(commit, TYPING_MS); };

  function undo() {
    flushTyping();
    if (!S.undo.length) return toast('Nothing to undo.');
    S.redo.push(JSON.stringify(S.blocks));
    S.blocks = JSON.parse(S.undo.pop());
    S.lastSnap = JSON.stringify(S.blocks);
    S.dirty = true; renderPage(); renderStatus();
  }
  function redo() {
    flushTyping();
    if (!S.redo.length) return toast('Nothing to redo.');
    S.undo.push(JSON.stringify(S.blocks));
    S.blocks = JSON.parse(S.redo.pop());
    S.lastSnap = JSON.stringify(S.blocks);
    S.dirty = true; renderPage(); renderStatus();
  }

  // ---------- rendering
  function renderPage() {
    page().innerHTML = String(h`${S.blocks.length ? blockList(S, S.blocks, '', 0) : h`<div class="ge-empty"><p>This page is empty. Start with a paragraph, paste a picture, or add a window from the library.</p></div>`}`);
  }
  function renderMissing() {
    const box = root.querySelector('[data-missing]');
    box.innerHTML = S.problems.length
      ? String(h`<div class="errors" role="status"><strong>Still missing before it can be posted:</strong><ul>${S.problems.map((p) => h`<li>${p}</li>`)}</ul></div>`)
      : '';
  }
  function renderSaved() { root.querySelector('[data-saved]').textContent = savedText(S); }
  function renderStatus() {
    renderSaved();
    const st = root.querySelector('[data-status]');
    st.textContent = S.status;
    st.className = `status-${S.status}`;
    root.querySelector('[data-actions]').innerHTML = String(actionsHtml(S));
  }
  /** Call after any change. `structural` (blocks added, moved or removed) records a history step and re-draws the page. */
  function changed(structural) {
    S.dirty = true;
    if (structural) { commit(); renderPage(); renderStatus(); } else { touch(); renderSaved(); }
  }
  const focusLast = () => { const rs = root.querySelectorAll('.ge-block .ge-rich'); rs[rs.length - 1]?.focus(); };
  function insertAt(target, block, after = null) {
    const list = listAt(S, target ?? '');
    if (!list) return;
    if (after == null) list.push(block); else list.splice(after + 1, 0, block);
    changed(true);
    if (block.type === 'text') focusLast();
  }

  // ---------- saving
  async function save(mode = 'manual') {
    if (S.saving) return false;
    S.saving = true; renderStatus();
    const body = { title: S.title, level: S.level || '', topic_id: S.topicId, category_id: S.categoryId, blocks: S.blocks };
    try {
      if (S.id == null) {
        const r = await api('/admin/grammar', { method: 'POST', body: { ...body, status: 'draft' } });
        S.id = r.id; S.status = 'draft';
        history.replaceState(null, '', `/admin/grammar?note=${S.id}`);
      } else {
        await api(`/admin/grammar/${S.id}`, { method: 'PATCH', body });
      }
      S.dirty = false;
      S.savedAt = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      if (mode === 'manual') { S.problems = []; renderMissing(); toast('Saved.'); }
      renderSaved();
      return true;
    } catch (e) {
      S.problems = e.details?.problems?.length ? e.details.problems : [e.message];
      renderMissing();
      toast(e.message, 'bad');
      return false;
    } finally {
      S.saving = false;
      renderStatus();
    }
  }
  async function post(status) {
    flushTyping();
    if (!(await save('manual'))) return;
    try {
      await api(`/admin/grammar/${S.id}/status`, { method: 'POST', body: { status } });
      S.status = status; S.problems = [];
      toast(status === 'draft' ? 'Moved to drafts.' : status === 'pending' ? 'Sent for review.' : 'Published.');
    } catch (e) {
      S.problems = e.details?.problems?.length ? e.details.problems : [e.message];
      toast(e.message, 'bad');
    }
    renderMissing(); renderStatus();
  }
  function applyFormat(cmd, val) {
    const el = S.activeRich;
    if (!el || !root.contains(el)) return toast('Click inside a text block first.', 'bad');
    el.focus();
    const wrap = (tag, cls) => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (range.collapsed) return;
      const node = document.createElement(tag); node.className = cls;
      node.appendChild(range.extractContents()); range.insertNode(node);
      sel.removeAllRanges(); const after = document.createRange(); after.selectNodeContents(node); after.collapse(false); sel.addRange(after);
    };
    switch (cmd) {
      case 'h2': case 'h3': case 'blockquote': document.execCommand('formatBlock', false, cmd); break;
      case 'bold': document.execCommand('bold'); break;
      case 'italic': document.execCommand('italic'); break;
      case 'underline': document.execCommand('underline'); break;
      case 'ul': document.execCommand('insertUnorderedList'); break;
      case 'ol': document.execCommand('insertOrderedList'); break;
      case 'clear': document.execCommand('removeFormat'); break;
      case 'color': wrap('span', `c-${val}`); break;
      case 'hl': wrap('mark', `hl-${val}`); break;
      default: return;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function openLibrary(target, nested = false) {
    let tplList = [];
    const types = Object.entries(TYPES).filter(([t]) => !nested || NESTABLE.includes(t));
    api('/admin/grammar-templates').then((r) => { tplList = r.items; }).catch(() => { tplList = []; }).finally(() => {
      const holder = document.querySelector('[data-lib-templates]');
      if (holder) holder.innerHTML = String(templatesHtml());
    });
    const templatesHtml = () => (tplList.length
      ? h`<div class="ge-lib-grid">${tplList.map((t) => h`<div class="ge-lib-item"><button type="button" data-add-tpl="${t.id}"><strong>${t.name}</strong><span class="small muted">${TYPES[t.type]?.title || t.type}</span></button><button type="button" class="ge-x" data-del-tpl="${t.id}" aria-label="Delete template ${t.name}">🗑</button></div>`)}</div>`
      : h`<p class="small muted">Save a window with ☆ and it appears here.</p>`);
    modal({
      title: 'Window library', wide: true,
      body: h`<div class="ge-lib" data-lib>
        ${GROUPS.map((g) => {
          const items = types.filter(([, t]) => t.group === g);
          return items.length ? h`<h4 class="ge-lib-group">${g}</h4><div class="ge-lib-grid">${items.map(([type, t]) => h`<button type="button" class="ge-lib-item" data-add-type="${type}"><strong>${t.title}</strong><span class="small muted">${t.desc}</span></button>`)}</div>` : '';
        })}
        <h4 class="ge-lib-group">My templates</h4><div data-lib-templates>${templatesHtml()}</div></div>`,
      onMount(el, close) {
        el.querySelector('[data-lib]').addEventListener('click', async (e) => {
          const add = e.target.closest('[data-add-type]');
          const tpl = e.target.closest('[data-add-tpl]');
          const del = e.target.closest('[data-del-tpl]');
          try {
            if (add) { close(); insertAt(target, newBlock(add.dataset.addType)); }
            if (tpl) { const t = tplList.find((x) => String(x.id) === tpl.dataset.addTpl); close(); if (t) insertAt(target, cloneWithIds(t.block)); }
            if (del && await confirmDialog({ text: 'Delete this template? Blocks already on pages stay.' })) {
              await api(`/admin/grammar-templates/${del.dataset.delTpl}`, { method: 'DELETE' });
              tplList = tplList.filter((x) => String(x.id) !== del.dataset.delTpl);
              el.querySelector('[data-lib-templates]').innerHTML = String(templatesHtml());
            }
          } catch (x) { toast(x.message, 'bad'); }
        });
      },
    });
  }

  // ---------- events
  root.addEventListener('click', async (e) => {
    const top = e.target.closest('[data-top]');
    if (top && root.contains(top)) {
      switch (top.dataset.top) {
        case 'undo': return undo();
        case 'redo': return redo();
        case 'library': return openLibrary('', false);
        case 'text': return insertAt('', newBlock('text'));
        case 'picture': {
          const block = newBlock('image');
          S.blocks.push(block); changed(true);
          S.pendingPick = { path: String(S.blocks.length - 1), kind: 'image' };
          fileInput.accept = 'image/*'; fileInput.click();
          return;
        }
        case 'preview': return modal({
          title: 'Preview', wide: true,
          body: h`<div data-pv>${renderBlocks(S.blocks, S.lang)}</div>`,
          onMount(el) { bindBlocks(el.querySelector('[data-pv]')); },
        });
        default: return;
      }
    }
    const fmt = e.target.closest('[data-cmd]');
    if (fmt && root.contains(fmt)) return applyFormat(fmt.dataset.cmd, fmt.dataset.val);
    const chipBtn = e.target.closest('[data-chip]');
    if (chipBtn && root.contains(chipBtn)) { e.stopPropagation(); return openPicker(chipBtn.dataset.chip, chipBtn, draft, root); }
    const hot = e.target.closest('[data-hot]');
    if (hot && root.contains(hot) && !e.target.closest('.gb-dot')) {
      const r = resolve(S, pathOf(hot));
      if (!r) return;
      if (r.block.data.points.length >= 20) return toast('A picture can have up to 20 points.', 'bad');
      const rect = hot.getBoundingClientRect();
      r.block.data.points.push({ x: clampPct(((e.clientX - rect.left) / rect.width) * 100), y: clampPct(((e.clientY - rect.top) / rect.height) * 100), label: '' });
      return changed(true);
    }
    if (e.target.closest('[data-save]')) return save('manual');
    const postBtn = e.target.closest('[data-post]');
    if (postBtn && root.contains(postBtn)) return post(postBtn.dataset.post);
    if (e.target.closest('[data-del-note]')) {
      if (!(await confirmDialog({ title: 'Delete this note?', text: 'Its bookmarks and progress are removed too. This cannot be undone.' }))) return;
      try {
        if (S.id) await api(`/admin/grammar/${S.id}`, { method: 'DELETE' });
        location.assign('/admin/grammar');
      } catch (x) { toast(x.message, 'bad'); }
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act && root.contains(act)) return handleAct(act);
  });

  async function handleAct(act) {
    const path = pathOf(act);
    const r = path != null ? resolve(S, path) : null;
    const d = r?.block?.data;
    const i = Number(act.dataset.i);
    switch (act.dataset.act) {
      case 'mv': {
        const to = r.index + Number(act.dataset.dir);
        if (to < 0 || to >= r.list.length) return;
        [r.list[r.index], r.list[to]] = [r.list[to], r.list[r.index]];
        return changed(true);
      }
      case 'del': r.list.splice(r.index, 1); return changed(true);
      case 'tpl': {
        const name = await askName('Save as template');
        if (!name) return;
        try {
          await api('/admin/grammar-templates', { method: 'POST', body: { name, block: r.block } });
          toast('Template saved. Find it in the window library.');
        } catch (x) { toast(x.message, 'bad'); }
        return;
      }
      case 'translit': {
        d.roman = transliterate(d.text || '');
        act.closest('.ge-body').querySelector('[data-set="roman"]').value = d.roman;
        return changed(false);
      }
      case 'mvitem': {
        const list = d[act.dataset.list];
        const to = i + Number(act.dataset.dir);
        if (to < 0 || to >= list.length) return;
        [list[i], list[to]] = [list[to], list[i]];
        return changed(true);
      }
      case 'delitem': {
        const list = d[act.dataset.list];
        if (act.dataset.list === 'options') {
          if (i < d.correct) d.correct -= 1;
          list.splice(i, 1);
          if (d.correct >= list.length) d.correct = Math.max(0, list.length - 1);
        } else list.splice(i, 1);
        return changed(true);
      }
      case 'additem': {
        const list = d[act.dataset.list];
        if (act.dataset.list === 'items') list.push({ native: '', en: '', note: '' });
        else list.push('');
        return changed(true);
      }
      case 'addtab': d.tabs.push({ name: `Tab ${d.tabs.length + 1}`, blocks: [] }); return changed(true);
      case 'deltab': d.tabs.splice(i, 1); return changed(true);
      case 'addsec': d.sections.push({ name: `Section ${d.sections.length + 1}`, blocks: [] }); return changed(true);
      case 'delsec': d.sections.splice(i, 1); return changed(true);
      case 'libchild': return openLibrary(act.dataset.target, true);
      case 'addrow': d.rows.push(Array.from({ length: d.rows[0]?.length || 2 }, () => '')); return changed(true);
      case 'delrow': if (d.rows.length > 1) d.rows.pop(); return changed(true);
      case 'addcol': d.rows.forEach((row) => row.push('')); return changed(true);
      case 'delcol': if (d.rows[0].length > 1) d.rows.forEach((row) => row.pop()); return changed(true);
      case 'pick':
        S.pendingPick = { path, kind: act.dataset.kind };
        fileInput.accept = act.dataset.kind === 'image' ? 'image/*' : 'audio/*';
        fileInput.click();
        return;
      default: return undefined;
    }
  }

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches('[data-title]')) { S.title = el.value; return changed(false); }
    if (el.matches('[data-cat]')) return undefined;
    if (el.dataset.set === undefined) return;
    const card = el.closest('[data-path]');
    const r = card && resolve(S, card.dataset.path);
    if (!r) return undefined;
    const value = el.isContentEditable ? el.innerHTML : el.dataset.num !== undefined ? Number(el.value) : el.value;
    setDeep(r.block.data, el.dataset.set, value);
    if (r.block.type === 'video' && el.dataset.set === 'url') {
      const vid = youtubeId(value); r.block.data.videoId = vid;
      const note = card.querySelector('.ge-vid');
      if (note) { note.textContent = vid ? `Video ID: ${vid}` : value ? 'Not a YouTube link' : 'Paste a link to start'; note.className = `small ge-vid ${vid || !value ? 'muted' : 'status-failed'}`; }
    }
    changed(false);
    return undefined;
  });
  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('[data-cat]')) { S.categoryId = Number(el.value) || null; return changed(false); }
    if (el.matches('select[data-set], input[type=radio][data-set]')) {
      const card = el.closest('[data-path]');
      const r = card && resolve(S, card.dataset.path);
      if (r) { setDeep(r.block.data, el.dataset.set, el.dataset.num !== undefined ? Number(el.value) : el.value); changed(false); }
    }
  });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    const pick = S.pendingPick;
    S.pendingPick = null;
    if (!f || !pick) return;
    try {
      const id = await uploadMedia(pick.kind, f);
      const r = resolve(S, pick.path);
      if (!r) return;
      r.block.data.mediaId = id;
      changed(true);
      toast('Picture added.');
    } catch (x) { toast(x.message, 'bad'); }
  });
  root.addEventListener('paste', async (e) => {
    const richEl = e.target.closest('.ge-rich');
    const img = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (img) {
      e.preventDefault();
      try {
        const id = await uploadMedia('image', img);
        const b = newBlock('image'); b.data.mediaId = id;
        const at = richEl ? Number(pathOf(richEl)?.split('.').pop()) : null;
        const owner = richEl ? pathOf(richEl) : null;
        if (owner != null && at != null && !owner.includes('.')) insertAt('', b, at);
        else insertAt('', b);
        toast('Picture pasted.');
      } catch (x) { toast(x.message, 'bad'); }
      return;
    }
    if (richEl) {
      const text = e.clipboardData?.getData('text/plain');
      if (text) { e.preventDefault(); document.execCommand('insertText', false, text); }
    }
  });
  root.addEventListener('focusin', (e) => { const rc = e.target.closest?.('.ge-rich'); if (rc) S.activeRich = rc; });
  root.addEventListener('focusout', (e) => {
    if (e.target.closest?.('[data-path]')) flushTyping();
    if (S.dirty && isEditable()) setTimeout(() => { if (S.dirty && isEditable()) save('auto'); }, 600);
  });
  root.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const inText = e.target.matches('input, textarea, [contenteditable="true"]');
    if (mod && key === 's') { e.preventDefault(); save('manual'); return; }
    if (mod && key === 'z' && !e.shiftKey && !inText) { e.preventDefault(); undo(); }
    if (mod && (key === 'y' || (key === 'z' && e.shiftKey)) && !inText) { e.preventDefault(); redo(); }
  });
  root.querySelector('[data-fmt]').addEventListener('mousedown', (e) => e.preventDefault());

  // ---------- start
  renderPage(); renderMissing(); renderStatus();
  S.lastSnap = JSON.stringify(S.blocks);
  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer);
    if (S.dirty && isEditable()) save('auto');
    return undefined;
  }, AUTOSAVE_MS);
  window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.execCommand('defaultParagraphSeparator', false, 'p');
}
