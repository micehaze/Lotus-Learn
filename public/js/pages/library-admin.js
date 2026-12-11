// Admin-only "Add" windows for the Reading and Videos libraries.
// The story window is a two-column editor: Tamil paragraphs on the left, English on the right,
// matched by position. The video window takes a link (or YouTube ID) and a description.
import { h, api, state, toast, modal, errorsBox } from '../core.js';

const STORY_CATEGORIES = ['short-story', 'everyday', 'dialogue', 'fairy-tale', 'folklore', 'historical', 'romance', 'adventure', 'mystery', 'science-fiction', 'cultural', 'news-style', 'educational', 'literary-excerpt'];
const VIDEO_CATEGORIES = ['conversation', 'interview', 'podcast', 'cooking', 'travel', 'news', 'entertainment', 'educational', 'music', 'documentary', 'short-story', 'street-interview', 'children', 'cultural'];
const SOURCE_TYPES = ['original', 'public-domain', 'open-license', 'ai-generated'];

const levelCodes = () => (state.meta?.levels || []).map((l) => (typeof l === 'string' ? l : l.code)).filter(Boolean);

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
    category: v.category,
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
    category: v.category,
    description: String(v.description || '').trim(),
    status: v.publish ? 'published' : 'pending',
  };
}

export function openStoryForm(onDone) {
  const levels = levelCodes();
  modal({
    title: 'Add a story', variant: 'salmon', wide: true,
    body: h`<form class="stack" data-story-form>
      <div class="filters">
        <label class="field" style="flex:2"><span>Title</span><input name="title" maxlength="200"></label>
        <label class="field"><span>Level</span><select name="level">${levels.map((l) => h`<option value="${l}">${l}</option>`)}</select></label>
        <label class="field"><span>Category</span><select name="category">${STORY_CATEGORIES.map((c) => h`<option value="${c}">${c}</option>`)}</select></label>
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
  const levels = levelCodes();
  modal({
    title: 'Add a video', variant: 'salmon', wide: true,
    body: h`<form class="stack" data-video-form>
      <div class="filters">
        <label class="field" style="flex:2"><span>Link (YouTube or an https page), or video ID</span><input name="url" placeholder="https://www.youtube.com/watch?v=…"></label>
        <label class="field" style="flex:2"><span>Title (needed for links that are not YouTube)</span><input name="title"></label>
      </div>
      <div class="filters">
        <label class="field"><span>Level</span><select name="level"><option value="">— none —</option>${levels.map((l) => h`<option value="${l}">${l}</option>`)}</select></label>
        <label class="field"><span>Category</span><select name="category">${VIDEO_CATEGORIES.map((c) => h`<option value="${c}">${c}</option>`)}</select></label>
      </div>
      <label class="field"><span>Description</span><textarea name="description" rows="14" placeholder="What the video is about, who speaks, what a learner gets from it"></textarea></label>
      <label class="field-inline"><input type="checkbox" name="publish" checked> Publish now (otherwise it stays pending)</label>
      <div data-err></div>
      <div class="btn-row"><button class="btn btn--bloom" type="submit">Save video</button><button class="btn btn--ghost" type="button" data-close>Cancel</button></div>
    </form>`,
    onMount(el, close) {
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
