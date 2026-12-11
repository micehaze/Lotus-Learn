// Admin-only "Add" windows for the Reading and Videos libraries.
// The story window is a two-column editor: Tamil paragraphs on the left, English on the right,
// matched by position. The video window takes a link (or YouTube ID) and a description.
// Level and tag come from the same lists the dictionary uses, and the admin can edit those lists here.
import { h, api, state, toast, modal, errorsBox, confirmDialog } from '../core.js';

const SOURCE_TYPES = ['original', 'public-domain', 'open-license', 'ai-generated'];

const levelList = () => (state.meta?.levels || []).map((l) => ({ code: l.code, name: l.name || '' }));
const tagList = () => (state.meta?.topics || []).map((t) => ({ id: t.id, name: t.name }));

/** Paragraphs are separated by an empty line; a line break inside a paragraph becomes a space. */
export function splitParagraphs(text) {
  return String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
}

export function storyBody(v) {
  const ta = splitParagraphs(v.ta);
  const en = splitParagraphs(v.en);
  return {
    title: String(v.title || '').trim(),
    level: v.level,
    topic_id: v.topic_id ? Number(v.topic_id) : null,
    source_type: v.source_type,
    license: String(v.license || '').trim(),
    source_note: String(v.source_note || '').trim(),
    paragraphs: ta.map((t, i) => ({ ta: t, en: en[i] || '' })),
    status: v.publish ? 'published' : 'pending',
  };
}

export function videoBody(v) {
  return {
    url: String(v.url || '').trim(),
    title: String(v.title || '').trim(),
    level: v.level || null,
    topic_id: v.topic_id ? Number(v.topic_id) : null,
    description: String(v.description || '').trim(),
    status: v.publish ? 'published' : 'pending',
  };
}

const levelOptions = () => levelList().map((l) => h`<option value="${l.code}">${l.code}${l.name ? ` · ${l.name}` : ''}</option>`);
const tagOptions = () => [h`<option value="">— none —</option>`, ...tagList().map((t) => h`<option value="${t.id}">${t.name}</option>`)];

/** Rebuilds the level and tag choices after the lists change. */
function refreshChoices(el) {
  const level = el.querySelector('select[name=level]');
  const tag = el.querySelector('select[name=topic]');
  if (level) { const keep = level.value; level.innerHTML = String(h`${levelOptions()}`); level.value = keep; }
  if (tag) { const keep = tag.value; tag.innerHTML = String(h`${tagOptions()}`); tag.value = keep; }
}

function listButtons(el) {
  el.querySelectorAll('[data-manage]').forEach((b) => b.addEventListener('click', () => openListManager(b.dataset.manage, () => refreshChoices(el))));
}

/**
 * Lets the admin add, rename and delete levels or tags, the same way the dictionary does.
 * `onChange` runs after each change so the open window can show the new list.
 */
export function openListManager(kind, onChange) {
  const isTags = kind === 'tags';
  const draw = (root) => {
    const rows = isTags ? tagList() : levelList();
    root.innerHTML = String(h`<div class="stack">
      ${rows.map((r) => h`<div class="row spread" data-row="${isTags ? r.id : r.code}"><span><strong>${isTags ? r.name : r.code}</strong>${!isTags && r.name ? h` · ${r.name}` : ''}</span>
        <span class="btn-row"><button class="btn btn--small btn--ghost" type="button" data-rename="${isTags ? r.id : r.code}" aria-label="Rename">✎</button><button class="btn btn--small btn--danger" type="button" data-delete="${isTags ? r.id : r.code}" aria-label="Delete">🗑</button></span></div>`)}
      ${rows.length ? '' : h`<p class="muted">No ${isTags ? 'tags' : 'levels'} yet.</p>`}
      <form class="filters" data-add>
        ${isTags ? '' : h`<label class="field"><span>Code</span><input name="code" maxlength="10" placeholder="A1"></label>`}
        <label class="field" style="flex:2"><span>${isTags ? 'New tag' : 'Name'}</span><input name="name" maxlength="80" placeholder="${isTags ? 'family' : 'Beginner'}"></label>
        <button class="btn btn--cyan" type="submit">Add</button>
      </form>
    </div>`);
    bind(root);
  };
  const reload = async (root) => {
    state.meta = await api('/meta');
    draw(root);
    onChange?.();
  };
  const bind = (root) => {
    root.querySelector('[data-add]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const name = String(f.get('name') || '').trim();
      if (!name) return;
      try {
        if (isTags) await api('/admin/topics', { method: 'POST', body: { name } });
        else await api('/admin/levels', { method: 'POST', body: { code: String(f.get('code') || '').trim().toUpperCase(), name } });
        await reload(root);
      } catch (err) { toast(err.message || 'Could not add', 'bad'); }
    });
    root.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
      const current = b.closest('[data-row]').querySelector('strong').textContent;
      const name = window.prompt(isTags ? 'Tag name' : 'Level name', current);
      if (!name || !name.trim()) return;
      try {
        if (isTags) await api(`/admin/topics/${b.dataset.rename}`, { method: 'PATCH', body: { name: name.trim() } });
        else await api(`/admin/levels/${b.dataset.rename}`, { method: 'PATCH', body: { name: name.trim() } });
        await reload(root);
      } catch (err) { toast(err.message || 'Could not rename', 'bad'); }
    }));
    root.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: isTags ? 'Delete tag' : 'Delete level', text: 'Words and stories keep working; they simply lose this one.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      try {
        if (isTags) await api(`/admin/topics/${b.dataset.delete}`, { method: 'DELETE' });
        else await api(`/admin/levels/${b.dataset.delete}`, { method: 'DELETE' });
        await reload(root);
      } catch (err) { toast(err.message || 'Could not delete', 'bad'); }
    }));
  };
  modal({
    title: isTags ? 'Tags' : 'Levels', variant: 'green',
    body: h`<div data-list-root></div>`,
    onMount(el) { draw(el.querySelector('[data-list-root]')); },
  });
}

const manageRow = () => h`<div class="btn-row"><button class="btn btn--small btn--ghost" type="button" data-manage="levels">Edit levels</button><button class="btn btn--small btn--ghost" type="button" data-manage="tags">Edit tags</button></div>`;

export function openStoryForm(onDone) {
  modal({
    title: 'Add a story', variant: 'salmon', wide: true,
    body: h`<form class="stack" data-story-form>
      ${manageRow()}
      <div class="filters">
        <label class="field" style="flex:2"><span>Title</span><input name="title" maxlength="200"></label>
        <label class="field"><span>Level</span><select name="level">${levelOptions()}</select></label>
        <label class="field"><span>Tag</span><select name="topic">${tagOptions()}</select></label>
        <label class="field"><span>Source</span><select name="source_type">${SOURCE_TYPES.map((s) => h`<option value="${s}">${s}</option>`)}</select></label>
      </div>
      <div class="filters">
        <label class="field" style="flex:1"><span>Licence (public domain or open licence only)</span><input name="license"></label>
        <label class="field" style="flex:1"><span>Source note</span><input name="source_note"></label>
      </div>
      <div class="pair-editor">
        <label class="field"><span>Text in Tamil</span><textarea name="ta" placeholder="Paragraphs separated by an empty line"></textarea></label>
        <label class="field"><span>English translation</span><textarea name="en" placeholder="One English paragraph for each Tamil paragraph, in the same order"></textarea></label>
      </div>
      <p class="small muted">A story needs at least 20 sentences in the target language.</p>
      <label class="field-inline"><input type="checkbox" name="publish" checked> Publish now (otherwise it stays pending)</label>
      <div data-err></div>
      <div class="btn-row"><button class="btn btn--bloom" type="submit">Save story</button><button class="btn btn--ghost" type="button" data-close>Cancel</button></div>
    </form>`,
    onMount(el, close) {
      listButtons(el);
      el.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const r = await api('/admin/stories', { method: 'POST', body: storyBody(Object.fromEntries(new FormData(e.target))) });
          toast('Story saved.');
          close();
          onDone?.(r);
        } catch (err) { el.querySelector('[data-err]').innerHTML = String(errorsBox(err)); }
      });
    },
  });
}

export function openVideoForm(onDone) {
  modal({
    title: 'Add a video', variant: 'salmon', wide: true,
    body: h`<form class="stack" data-video-form>
      ${manageRow()}
      <div class="filters">
        <label class="field" style="flex:2"><span>Link (YouTube or an https page), or video ID</span><input name="url" placeholder="https://www.youtube.com/watch?v=…"></label>
        <label class="field" style="flex:2"><span>Title (needed for links that are not YouTube)</span><input name="title"></label>
      </div>
      <div class="filters">
        <label class="field"><span>Level</span><select name="level"><option value="">— none —</option>${levelOptions()}</select></label>
        <label class="field"><span>Tag</span><select name="topic">${tagOptions()}</select></label>
      </div>
      <label class="field"><span>Description</span><textarea name="description" rows="14" placeholder="What the video is about, who speaks, what a learner gets from it"></textarea></label>
      <label class="field-inline"><input type="checkbox" name="publish" checked> Publish now (otherwise it stays pending)</label>
      <div data-err></div>
      <div class="btn-row"><button class="btn btn--bloom" type="submit">Save video</button><button class="btn btn--ghost" type="button" data-close>Cancel</button></div>
    </form>`,
    onMount(el, close) {
      listButtons(el);
      el.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const r = await api('/admin/videos', { method: 'POST', body: videoBody(Object.fromEntries(new FormData(e.target))) });
          toast('Video saved.');
          close();
          onDone?.(r);
        } catch (err) { el.querySelector('[data-err]').innerHTML = String(errorsBox(err)); }
      });
    },
  });
}
