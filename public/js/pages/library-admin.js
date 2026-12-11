// Admin-only "Add" windows for the Reading and Videos libraries.
// The story window is a two-column editor: Tamil paragraphs on the left, English on the right,
// matched by position. The video window takes a link (or YouTube ID) and a description.
// Level and tag are chosen with the same pickers the dictionary uses (chips that open a list
// with edit, delete and Add), so both places behave identically.
import { h, api, state, toast, modal, errorsBox } from '../core.js';
import { chip, labels, openPicker } from './dictionary-admin.js';

const SOURCE_TYPES = ['original', 'public-domain', 'open-license', 'ai-generated'];

/** Paragraphs are separated by an empty line; a line break inside a paragraph becomes a space. */
export function splitParagraphs(text) {
  return String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
}

export function storyBody(v) {
  const ta = splitParagraphs(v.ta);
  const en = splitParagraphs(v.en);
  return {
    title: String(v.title || '').trim(),
    level: v.level || null,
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

/** Level and tag chips for a Reading or Video window. `draft` holds the choice: { level, topic }. */
const pickerChips = (draft) => {
  const L = labels({ level: draft.level, topic: draft.topic });
  return h`<div class="ae-chips">${chip('level', L.level)}${chip('tag', L.tag)}</div>`;
};

/** Connects the chips inside `root` to the shared pickers. `draft` is updated in place. */
function bindChips(root, draft) {
  root.querySelectorAll('[data-chip]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openPicker(btn.dataset.chip, btn, draft, root);
  }));
}


export function openStoryForm(onDone) {
  const draft = { level: null, topic: null };
  modal({
    title: 'Add a story', variant: 'salmon', wide: true,
    body: h`<form class="stack" data-story-form>
      ${pickerChips(draft)}
      <div class="filters">
        <label class="field" style="flex:2"><span>Title</span><input name="title" maxlength="200"></label>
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
      const form = el.querySelector('form');
      bindChips(form, draft);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = { ...Object.fromEntries(new FormData(e.target)), level: draft.level, topic_id: draft.topic };
        try {
          const r = await api('/admin/stories', { method: 'POST', body: storyBody(v) });
          toast('Story saved.');
          close();
          onDone?.(r);
        } catch (err) { el.querySelector('[data-err]').innerHTML = String(errorsBox(err)); }
      });
    },
  });
}

export function openVideoForm(onDone) {
  const draft = { level: null, topic: null };
  modal({
    title: 'Add a video', variant: 'salmon', wide: true,
    body: h`<form class="stack" data-video-form>
      ${pickerChips(draft)}
      <div class="filters">
        <label class="field" style="flex:2"><span>Link (YouTube or an https page), or video ID</span><input name="url" placeholder="https://www.youtube.com/watch?v=…"></label>
        <label class="field" style="flex:2"><span>Title (needed for links that are not YouTube)</span><input name="title"></label>
      </div>
      <label class="field"><span>Description</span><textarea name="description" rows="14" placeholder="What the video is about, who speaks, what a learner gets from it"></textarea></label>
      <label class="field-inline"><input type="checkbox" name="publish" checked> Publish now (otherwise it stays pending)</label>
      <div data-err></div>
      <div class="btn-row"><button class="btn btn--bloom" type="submit">Save video</button><button class="btn btn--ghost" type="button" data-close>Cancel</button></div>
    </form>`,
    onMount(el, close) {
      const form = el.querySelector('form');
      bindChips(form, draft);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = { ...Object.fromEntries(new FormData(e.target)), level: draft.level, topic_id: draft.topic };
        try {
          const r = await api('/admin/videos', { method: 'POST', body: videoBody(v) });
          toast('Video saved.');
          close();
          onDone?.(r);
        } catch (err) { el.querySelector('[data-err]').innerHTML = String(errorsBox(err)); }
      });
    },
  });
}
