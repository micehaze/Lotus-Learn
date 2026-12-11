// Admin editor for one dictionary entry: every field is edited in place. Empty fields stay empty.
// Part of speech, level and tag open a list with edit (pencil) and delete (bin) buttons and an Add line.
import { h, api, state, toast, confirmDialog, win } from '../core.js';
import { pairsToText, textToPairs } from './admin.js';

const FIELDS = [
  { key: 'tamil', label: 'Word', script: 'native', get: (a) => a.tamil },
  { key: 'transliteration', label: 'Transliteration', get: (a) => a.transliteration },
  { key: 'pronunciation', label: 'Pronunciation guide', get: (a) => a.pronunciation },
  { key: 'english', label: 'English', get: (a) => a.english },
  { key: 'alt_english', label: 'Other English meanings', list: true, get: (a) => (a.altEnglish || []).join(', ') },
  { key: 'hindi', label: 'Hindi', script: 'hi', get: (a) => a.hindi },
  { key: 'malayalam', label: 'Malayalam', script: 'ml', get: (a) => a.malayalam },
  { key: 'dialect', label: 'Dialect / regional notes', get: (a) => a.dialect },
  { key: 'definition', label: 'Definition', get: (a) => a.definition },
  { key: 'synonyms', label: 'Synonyms', script: 'native', list: true, get: (a) => (a.synonyms || []).join(', ') },
  { key: 'antonyms', label: 'Antonyms', script: 'native', list: true, get: (a) => (a.antonyms || []).join(', ') },
  { key: 'related', label: 'Related words', list: true, get: (a) => (a.related || []).join(', ') },
  { key: 'collocations', label: 'Collocations', hint: 'one per line: Tamil with [[target]] | English | form', script: 'native', multi: true, get: (a) => pairsToText(a.collocations) },
  { key: 'examples', label: 'Example sentences', hint: 'one per line: Tamil with [[target]] | English | form', script: 'native', multi: true, get: (a) => pairsToText(a.examples) },
  { key: 'forms', label: 'Verb forms', hint: 'one per line: name: form', multi: true, get: (a) => Object.entries(a.forms || {}).map(([k, v]) => `${k}: ${v}`).join('\n') },
];

const posName = (code) => (state.meta?.partsOfSpeech || []).find((p) => p.code === code)?.name;
const tagOf = (id) => (state.meta?.topics || []).find((t) => String(t.id) === String(id));
const labels = (d) => ({
  pos: posName(d.pos) || '— part of speech —',
  level: d.level || '— level —',
  tag: tagOf(d.topic) ? `#${tagOf(d.topic).slug}` : '— tag —',
});

const PICK = {
  pos: {
    key: 'pos', title: 'part of speech', placeholder: 'New part of speech',
    items: () => (state.meta?.partsOfSpeech || []).map((p) => ({ val: p.code, label: p.name, edit: p.name })),
    path: (v) => `/admin/parts-of-speech/${encodeURIComponent(v)}`,
    add: (v) => ({ path: '/admin/parts-of-speech', body: { code: v.toLowerCase(), name: v } }),
  },
  level: {
    key: 'level', title: 'level', placeholder: 'New level code, e.g. B2',
    items: () => (state.meta?.levels || []).map((l) => ({ val: l.code, label: l.name && l.name !== l.code ? `${l.code} · ${l.name}` : l.code, edit: l.name || l.code })),
    path: (v) => `/admin/levels/${encodeURIComponent(v)}`,
    add: (v) => ({ path: '/admin/levels', body: { code: v.toUpperCase(), name: v.toUpperCase() } }),
  },
  tag: {
    key: 'topic', title: 'tag', placeholder: 'New tag, e.g. Family',
    items: () => (state.meta?.topics || []).map((t) => ({ val: String(t.id), label: `#${t.slug}`, edit: t.name })),
    path: (v) => `/admin/topics/${encodeURIComponent(v)}`,
    add: (v) => ({ path: '/admin/topics', body: { name: v } }),
  },
};

const chip = (kind, text) => h`<span class="ae-anchor"><button type="button" class="chip ae-chip" data-chip="${kind}">${text}</button></span>`;

const field = (f, a) => h`<div class="ae-field"><span class="ae-label">${f.label}${f.hint ? h` <span class="ae-hint">(${f.hint})</span>` : ''}</span><div class="ae-val inline-edit" contenteditable="true" spellcheck="false" data-key="${f.key}" data-placeholder="— empty —" data-multi="${f.multi ? '1' : ''}" lang="${f.script === 'native' ? a.lang : (f.script || 'en')}">${f.get(a)}</div></div>`;

export function adminEntryHtml(a) {
  const L = labels({ pos: a.partOfSpeech || null, level: a.level || null, topic: a.topicId ?? null });
  return h`<div class="admin-bar"><a class="btn btn--ghost btn--small" href="/dictionary">Back</a><button class="btn btn--small" type="button" data-admin-save>Save</button><button class="btn btn--danger btn--small" type="button" data-del-entry>Delete</button></div>
    ${win({ title: `Edit entry · ${a.english || a.tamil}`, variant: 'salmon', corner: 'hibiscus', cornerBr: true,
      body: h`<div class="ae-chips">${chip('pos', L.pos)}${chip('level', L.level)}${chip('tag', L.tag)}</div><div class="ae-fields">${FIELDS.map((f) => field(f, a))}</div>` })}`;
}

function parseForms(t) {
  const o = {};
  for (const line of t.split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k && v) o[k] = v;
  }
  return o;
}

function updateChips(root, draft) {
  const L = labels(draft);
  root.querySelector('[data-chip="pos"]').textContent = L.pos;
  root.querySelector('[data-chip="level"]').textContent = L.level;
  root.querySelector('[data-chip="tag"]').textContent = L.tag;
}

let openPop = null;
function closePicker() { openPop?.remove(); openPop = null; document.removeEventListener('click', onDocClick, true); }
function onDocClick(e) { if (openPop && !openPop.contains(e.target) && !e.target.closest('[data-chip]')) closePicker(); }
const reloadMeta = async () => { state.meta = await api('/meta'); };

function openPicker(kind, btn, draft, root) {
  const same = openPop && openPop.dataset.kind === kind;
  closePicker();
  if (same) return;
  const cfg = PICK[kind];
  const pop = document.createElement('div');
  pop.className = 'ae-pop';
  pop.dataset.kind = kind;
  btn.closest('.ae-anchor').append(pop);
  openPop = pop;
  document.addEventListener('click', onDocClick, true);

  const render = () => {
    const cur = draft[cfg.key] == null ? '' : String(draft[cfg.key]);
    pop.innerHTML = String(h`<div>
      <div class="ae-row2"><button type="button" class="ae-opt ${cur === '' ? 'is-on' : ''}" data-val="">— none —</button></div>
      ${cfg.items().map((it) => h`<div class="ae-row2"><button type="button" class="ae-opt ${String(it.val) === cur ? 'is-on' : ''}" data-val="${it.val}">${it.label}</button><button type="button" class="ae-ico" data-rename="${it.val}" title="Edit" aria-label="Edit">✎</button><button type="button" class="ae-ico" data-remove="${it.val}" title="Delete" aria-label="Delete">🗑</button></div>`)}
      <form class="ae-add" data-add><input name="v" placeholder="${cfg.placeholder}" autocomplete="off"><button class="btn btn--small" type="submit">Add</button></form></div>`);
  };

  const startRename = (renBtn) => {
    const v = renBtn.dataset.rename;
    const item = cfg.items().find((x) => String(x.val) === String(v));
    const opt = renBtn.closest('.ae-row2').querySelector('.ae-opt');
    const inp = document.createElement('input');
    inp.className = 'ae-inp';
    inp.value = item?.edit || '';
    opt.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const commit = async (save) => {
      if (done) return;
      done = true;
      const name = inp.value.trim();
      if (save && name && name !== (item?.edit || '')) {
        try { await api(cfg.path(v), { method: 'PATCH', body: { name } }); await reloadMeta(); }
        catch (x) { toast(x.message || 'Could not rename', 'bad'); }
      }
      render();
      updateChips(root, draft);
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(true); } if (e.key === 'Escape') commit(false); });
    inp.addEventListener('blur', () => commit(true));
  };

  pop.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-val]');
    const ren = e.target.closest('[data-rename]');
    const rem = e.target.closest('[data-remove]');
    if (pick) { draft[cfg.key] = pick.dataset.val || null; updateChips(root, draft); closePicker(); return; }
    if (ren) { startRename(ren); return; }
    if (rem) {
      const v = rem.dataset.remove;
      const ok = await confirmDialog({ title: `Delete ${cfg.title}`, text: `Delete this ${cfg.title}? Words keep existing and lose it.`, confirmLabel: 'Delete' });
      if (!ok) return;
      try {
        await api(cfg.path(v), { method: 'DELETE' });
        if (String(draft[cfg.key] ?? '') === String(v)) draft[cfg.key] = null;
        await reloadMeta();
        updateChips(root, draft);
        render();
      } catch (x) { toast(x.message || 'Could not delete', 'bad'); }
    }
  });

  pop.addEventListener('submit', async (e) => {
    if (!e.target.matches('[data-add]')) return;
    e.preventDefault();
    const v = e.target.v.value.trim();
    if (!v) return;
    try {
      const a = cfg.add(v);
      await api(a.path, { method: 'POST', body: a.body });
      await reloadMeta();
      e.target.v.value = '';
      render();
      updateChips(root, draft);
    } catch (x) { toast(x.message || 'Could not add', 'bad'); }
  });

  render();
}

async function save(root, a, draft, navigate) {
  const body = {};
  for (const f of FIELDS) {
    const el = root.querySelector(`[data-key="${f.key}"]`);
    if (!el) continue;
    const t = el.innerText.replace(/ /g, ' ').replace(/\r/g, '').trim();
    if (f.multi && f.key === 'forms') body[f.key] = parseForms(t);
    else if (f.multi) body[f.key] = textToPairs(t);
    else if (f.list) body[f.key] = t.split('\n').map((s) => s.trim()).filter(Boolean).join(', ');
    else body[f.key] = t.replace(/\s*\n\s*/g, ' ');
  }
  body.part_of_speech = draft.pos || '';
  body.level = draft.level || '';
  body.topic_id = draft.topic ? Number(draft.topic) : null;
  try {
    await api(`/admin/vocabulary/${a.id}`, { method: 'PATCH', body });
    toast('Saved');
    navigate(location.pathname + location.search);
  } catch (x) { toast(x.message || 'Could not save', 'bad'); }
}

export function bindAdminEntryEditor(root, a, navigate) {
  const draft = { pos: a.partOfSpeech || null, level: a.level || null, topic: a.topicId != null ? String(a.topicId) : null };
  root.querySelectorAll('.ae-val').forEach((el) => {
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && el.dataset.multi !== '1') e.preventDefault(); });
    el.addEventListener('input', () => { if (!el.textContent.trim() && el.innerHTML) el.innerHTML = ''; });
    el.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
  });
  root.querySelectorAll('[data-chip]').forEach((btn) => btn.addEventListener('click', (e) => { e.stopPropagation(); openPicker(btn.dataset.chip, btn, draft, root); }));
  root.querySelector('[data-admin-save]')?.addEventListener('click', () => save(root, a, draft, navigate));
  root.querySelector('[data-del-entry]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete word', text: `Delete "${a.english}" from the dictionary?`, confirmLabel: 'Delete' });
    if (!ok) return;
    try {
      await api(`/admin/vocabulary/${a.id}`, { method: 'DELETE' });
      toast('Word deleted');
      navigate('/dictionary');
    } catch (x) { toast(x.message || 'Could not delete', 'bad'); }
  });
}
