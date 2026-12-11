// The block model for grammar notes. A note is an ordered list of blocks. Containers (tabs, accordion) hold
// lists of blocks one level down. This file is the one source of truth for the server (validation, storage)
// and the browser (editor and learner view), so both check a note in the same way.
import { sanitizeRich, richToText, textToRich } from './rich.js';
import { validateNative } from './indic.js';

export const PALETTE = ['salmon', 'green', 'cyan', 'bloom'];
export const LIMITS = { blocks: 200, nested: 30, text: 2000, html: 20000, cols: 12, rows: 40, items: 60, options: 8, parts: 12, tabs: 10, points: 20 };
export const CONTAINERS = ['tabs', 'accordion'];
const TONES = ['tip', 'warning', 'note'];

/** Every block type, with the group and text the window library shows. */
export const TYPES = {
  text: { title: 'Text', group: 'Text', desc: 'Paragraphs and headings. Use the toolbar for bold, colour, lists and headings.' },
  transliteration: { title: 'Transliteration line', group: 'Text', desc: 'A Tamil line with its romanisation under it.' },
  divider: { title: 'Divider', group: 'Text', desc: 'A line that separates parts of a note.' },
  textPanel: { title: 'Text panel', group: 'Text', desc: 'A titled, coloured box with rich text.' },
  rule: { title: 'Rule box', group: 'Text', desc: 'The main rule, highlighted with an icon.' },
  callout: { title: 'Tip, warning or note', group: 'Text', desc: 'A short callout in one of three colours.' },
  examplePair: { title: 'Example pair', group: 'Examples', desc: 'One sentence, its English line and a note.' },
  exampleList: { title: 'Example list', group: 'Examples', desc: 'Several example pairs, numbered.' },
  table: { title: 'Table', group: 'Structure', desc: 'Rows and columns with a header row.' },
  comparison: { title: 'Comparison', group: 'Structure', desc: 'Side-by-side columns; the first column labels each row.' },
  tabs: { title: 'Tabs', group: 'Structure', desc: 'Tabs the learner clicks. Each tab holds blocks.' },
  accordion: { title: 'Accordion', group: 'Structure', desc: 'Collapsible sections. Each section holds blocks.' },
  image: { title: 'Picture', group: 'Media', desc: 'A picture with an optional caption.' },
  audio: { title: 'Audio', group: 'Media', desc: 'An audio clip with an optional transcript.' },
  video: { title: 'Video (YouTube)', group: 'Media', desc: 'An embedded YouTube video with a caption.' },
  reveal: { title: 'Reveal (flip)', group: 'Interactive', desc: 'Front text; the learner taps to show the back.' },
  quiz: { title: 'Quiz', group: 'Interactive', desc: 'A question with options; the learner gets feedback.' },
  fillBlank: { title: 'Fill in the blank', group: 'Interactive', desc: 'A sentence with a gap the learner types into.' },
  ordering: { title: 'Ordering', group: 'Interactive', desc: 'Parts of a sentence the learner puts in order.' },
  hotspots: { title: 'Picture with points', group: 'Interactive', desc: 'A picture; the learner taps points to read labels.' },
};
/** Types that may sit inside a tab or an accordion section. Containers cannot be nested. */
export const NESTABLE = Object.keys(TYPES).filter((t) => !CONTAINERS.includes(t));

const DEFAULTS = {
  text: () => ({ html: '' }),
  transliteration: () => ({ text: '', roman: '' }),
  divider: () => ({}),
  textPanel: () => ({ title: '', color: 'cyan', html: '' }),
  rule: () => ({ title: 'Rule', color: 'salmon', html: '' }),
  callout: () => ({ tone: 'tip', title: '', html: '' }),
  examplePair: () => ({ native: '', en: '', note: '', color: 'green' }),
  exampleList: () => ({ title: '', color: 'green', items: [{ native: '', en: '', note: '' }] }),
  table: () => ({ title: '', color: 'cyan', rows: [['', ''], ['', '']] }),
  comparison: () => ({ title: '', color: 'bloom', rows: [['', '', ''], ['', '', '']] }),
  tabs: () => ({ title: '', color: 'salmon', tabs: [{ name: 'Tab 1', blocks: [] }] }),
  accordion: () => ({ title: '', color: 'green', sections: [{ name: 'Section 1', blocks: [] }] }),
  image: () => ({ mediaId: null, caption: '', alt: '' }),
  audio: () => ({ title: '', mediaId: null, transcript: '' }),
  video: () => ({ title: '', url: '', videoId: '', caption: '' }),
  reveal: () => ({ title: '', color: 'bloom', front: '', back: '' }),
  quiz: () => ({ title: 'Quiz', color: 'cyan', question: '', options: ['', ''], correct: 0, explanation: '' }),
  fillBlank: () => ({ title: 'Fill in the gap', color: 'bloom', sentence: '', answer: '', hint: '', explanation: '' }),
  ordering: () => ({ title: 'Put in order', color: 'green', parts: ['', ''] }),
  hotspots: () => ({ title: '', color: 'cyan', mediaId: null, points: [] }),
};

export const newId = () => `b${Math.random().toString(36).slice(2, 10)}`;
export function defaults(type) {
  if (!DEFAULTS[type]) throw new Error(`Unknown block type: ${String(type).slice(0, 40)}`);
  return DEFAULTS[type]();
}
export function newBlock(type) { return { id: newId(), type, data: defaults(type) }; }

/** Extracts the 11-character video ID from a YouTube link or an ID. Returns '' when it is not YouTube. */
export function youtubeId(input) {
  const s = String(input ?? '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/.exec(s);
  return m ? m[1] : '';
}

const clampStr = (v, max) => String(v ?? '').replace(/\r/g, '').slice(0, max).trim();
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').slice(0, max).trim();
const colorOf = (v) => (PALETTE.includes(v) ? v : PALETTE[0]);
const richOf = (v) => sanitizeRich(String(v ?? '').slice(0, LIMITS.html));
const intIn = (v, min, max, fallback) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
const numIn = (v, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 10) / 10)) : min; };

/**
 * Cleans a list of blocks. Structural mistakes (unknown type, too many blocks, containers inside containers)
 * throw an Error. Incomplete content (a quiz without a question, an example without an English line, a picture
 * that is missing) is returned in `problems` and stays in the note as a draft.
 */
export function normalizeBlocks(list, { depth = 0, lang = 'ta', mediaOk = () => false } = {}) {
  if (!Array.isArray(list)) throw new Error('A note is a list of blocks');
  const max = depth ? LIMITS.nested : LIMITS.blocks;
  if (list.length > max) throw new Error(`A ${depth ? 'tab or section' : 'note'} can hold at most ${max} blocks`);
  const problems = [];
  const blocks = list.map((raw, i) => {
    if (!raw || typeof raw !== 'object') throw new Error('Each block must be an object');
    const type = raw.type;
    if (!TYPES[type]) throw new Error(`Unknown block type: ${String(type).slice(0, 40)}`);
    if (depth && CONTAINERS.includes(type)) throw new Error('Tabs and accordions cannot go inside tabs or accordions');
    const ctx = { lang, mediaOk, problems, depth, where: `${TYPES[type].title} ${i + 1}` };
    return { id: oneLine(raw.id, 40) || newId(), type, data: cleanData(type, raw.data && typeof raw.data === 'object' ? raw.data : {}, ctx) };
  });
  return { blocks, problems, warnings: [] };
}

function cleanData(type, d, ctx) {
  const P = (msg) => ctx.problems.push(`${ctx.where}: ${msg}`);
  const picture = (kind) => {
    const id = Number(d.mediaId);
    if (!Number.isInteger(id) || id <= 0) { P(kind === 'audio' ? 'add an audio file' : 'add a picture'); return null; }
    if (!ctx.mediaOk(id, kind)) { P(`the ${kind} file is missing; upload it again`); return null; }
    return id;
  };
  const example = (e) => ({ native: clampStr(e?.native, 500), en: oneLine(e?.en, 500), note: clampStr(e?.note, 300) });
  const checkExample = (ex) => {
    if (!ex.native || !ex.en) { P('every example needs the sentence and an English line'); return; }
    const p = validateNative(ex.native, ctx.lang, { minRatio: 0.6 });
    if (p.length) P(p.join(', '));
  };
  const children = (list, depth) => {
    const r = normalizeBlocks(Array.isArray(list) ? list : [], { depth, lang: ctx.lang, mediaOk: ctx.mediaOk });
    ctx.problems.push(...r.problems);
    return r.blocks;
  };
  const title = oneLine(d.title, 120);
  const color = colorOf(d.color);
  switch (type) {
    case 'text': return { html: richOf(d.html) };
    case 'transliteration': return { text: oneLine(d.text, 300), roman: oneLine(d.roman, 300) };
    case 'divider': return {};
    case 'textPanel': return { title, color, html: richOf(d.html) };
    case 'rule': {
      const html = richOf(d.html);
      if (!richToText(html)) P('write the rule');
      return { title: title || 'Rule', color, html };
    }
    case 'callout': {
      const html = richOf(d.html);
      if (!richToText(html)) P('write the text');
      return { tone: TONES.includes(d.tone) ? d.tone : 'tip', title: oneLine(d.title, 120), html };
    }
    case 'examplePair': { const ex = example(d); checkExample(ex); return { ...ex, color }; }
    case 'exampleList': {
      const items = (Array.isArray(d.items) ? d.items : []).slice(0, LIMITS.items).map(example).filter((e) => e.native || e.en || e.note);
      if (!items.length) P('add at least one example');
      items.forEach(checkExample);
      return { title, color, items };
    }
    case 'table':
    case 'comparison': {
      const rows = (Array.isArray(d.rows) ? d.rows : []).slice(0, LIMITS.rows)
        .map((r) => (Array.isArray(r) ? r : []).slice(0, LIMITS.cols).map((c) => oneLine(c, 200)));
      const width = Math.max(1, ...rows.map((r) => r.length));
      const grid = rows.length ? rows.map((r) => Array.from({ length: width }, (_, k) => r[k] ?? '')) : [Array.from({ length: width }, () => '')];
      return { title, color, rows: grid };
    }
    case 'tabs': {
      const tabs = (Array.isArray(d.tabs) ? d.tabs : []).slice(0, LIMITS.tabs).map((t, i) => {
        const name = oneLine(t?.name, 60);
        if (!name) P(`tab ${i + 1} needs a name`);
        const blocks = children(t?.blocks, ctx.depth + 1);
        if (!blocks.length) P(`${name || `tab ${i + 1}`} needs at least one example or text`);
        return { name: name || `Tab ${i + 1}`, blocks };
      });
      if (!tabs.length) P('add at least one tab');
      return { title, color, tabs };
    }
    case 'accordion': {
      const sections = (Array.isArray(d.sections) ? d.sections : []).slice(0, LIMITS.tabs).map((s, i) => {
        const name = oneLine(s?.name, 60);
        if (!name) P(`section ${i + 1} needs a title`);
        const blocks = children(s?.blocks, ctx.depth + 1);
        if (!blocks.length) P(`${name || `section ${i + 1}`} needs at least one example or text`);
        return { name: name || `Section ${i + 1}`, blocks };
      });
      if (!sections.length) P('add at least one section');
      return { title, color, sections };
    }
    case 'image': return { mediaId: picture('image'), caption: oneLine(d.caption, 300), alt: oneLine(d.alt, 200) };
    case 'audio': return { title, mediaId: picture('audio'), transcript: clampStr(d.transcript, 5000) };
    case 'video': {
      const url = oneLine(d.url, 300);
      const videoId = youtubeId(url);
      if (!videoId) P('paste a YouTube link or an 11-character video ID');
      return { title, url, videoId, caption: oneLine(d.caption, 300) };
    }
    case 'reveal': {
      const front = clampStr(d.front, 500); const back = clampStr(d.back, 1000);
      if (!front || !back) P('write both sides');
      return { title, color, front, back };
    }
    case 'quiz': {
      const options = (Array.isArray(d.options) ? d.options : []).slice(0, LIMITS.options).map((o) => oneLine(o, 200));
      const correct = intIn(d.correct, 0, Math.max(0, options.length - 1), 0);
      const question = clampStr(d.question, 500);
      if (!question) P('write the question');
      if (options.length < 2) P('add at least two options');
      if (options.some((o) => !o)) P('every option needs text');
      if (!options[correct]) P('mark the correct option');
      return { title: title || 'Quiz', color, question, options, correct, explanation: clampStr(d.explanation, 1000) };
    }
    case 'fillBlank': {
      const sentence = clampStr(d.sentence, 500); const answer = oneLine(d.answer, 100);
      if (!sentence.includes('___')) P('the sentence needs a gap written as ___');
      if (!answer) P('write the correct word for the gap');
      return { title: title || 'Fill in the gap', color, sentence, answer, hint: oneLine(d.hint, 200), explanation: clampStr(d.explanation, 1000) };
    }
    case 'ordering': {
      const parts = (Array.isArray(d.parts) ? d.parts : []).slice(0, LIMITS.parts).map((p) => oneLine(p, 200)).filter(Boolean);
      if (parts.length < 2) P('add at least two parts');
      return { title: title || 'Put in order', color, parts };
    }
    case 'hotspots': {
      const mediaId = picture('image');
      const points = (Array.isArray(d.points) ? d.points : []).slice(0, LIMITS.points)
        .map((p) => ({ x: numIn(p?.x, 0, 100), y: numIn(p?.y, 0, 100), label: oneLine(p?.label, 120) }));
      if (points.some((p) => !p.label)) P('every point needs a label');
      return { title, color, mediaId, points };
    }
    default: return {};
  }
}

/** Every media ID a note uses, including ones inside tabs and sections. */
export function collectMediaIds(blocks, out = new Set()) {
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (Number.isInteger(b?.data?.mediaId)) out.add(b.data.mediaId);
    for (const part of [...(b?.data?.tabs || []), ...(b?.data?.sections || [])]) collectMediaIds(part.blocks, out);
  }
  return out;
}

const SKIP_KEYS = new Set(['id', 'type', 'color', 'tone', 'mediaId', 'videoId', 'url', 'alt', 'correct', 'x', 'y']);
/** All the words of a note, as plain text. Used for search and for the content hash. */
export function blockPlainText(blocks) {
  const out = [];
  const walk = (v, key = '') => {
    if (typeof v === 'string') { if (!SKIP_KEYS.has(key)) out.push(key === 'html' ? richToText(v) : v); return; }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, key)); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(blocks);
  return out.join('\n');
}

/** Example pairs in the order they appear, for the older list-shaped fields and for the list cards. */
export function exampleItems(blocks, out = []) {
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (b.type === 'examplePair') out.push({ native: b.data.native, en: b.data.en, note: b.data.note });
    if (b.type === 'exampleList') out.push(...(b.data.items || []));
    for (const part of [...(b.data?.tabs || []), ...(b.data?.sections || [])]) exampleItems(part.blocks, out);
  }
  return out;
}

/** Plain text of the rule boxes, for search. */
export function ruleText(blocks) {
  return (blocks || []).filter((b) => b.type === 'rule').map((b) => richToText(b.data.html)).join('\n');
}

/** Rows of the first comparison block, for the older comparison field. */
export function comparisonRows(blocks) {
  const c = (blocks || []).find((b) => b.type === 'comparison');
  return c ? c.data.rows : [];
}

/** Converts a lesson stored in the older fixed form (rule, nuances, variations, examples, comparison) to blocks. */
export function legacyToBlocks({ rule = '', nuances = '', variations = [], examples = [], comparison = [] } = {}) {
  const out = [];
  if (String(rule).trim()) out.push({ type: 'rule', data: { title: 'Rule', color: 'salmon', html: textToRich(rule) } });
  if (String(nuances).trim()) out.push({ type: 'callout', data: { tone: 'note', title: 'Nuances', html: textToRich(nuances) } });
  const item = (e) => ({ native: String(e?.native ?? ''), en: String(e?.en ?? e?.english ?? ''), note: String(e?.note ?? '') });
  const ex = (Array.isArray(examples) ? examples : []).map(item).filter((e) => e.native || e.en);
  if (ex.length) out.push({ type: 'exampleList', data: { title: 'Examples', color: 'green', items: ex } });
  const sections = (Array.isArray(variations) ? variations : []).map((v) => {
    const inner = [];
    if (v?.description) inner.push({ type: 'text', data: { html: textToRich(v.description) } });
    const items = (Array.isArray(v?.examples) ? v.examples : []).map(item).filter((e) => e.native || e.en);
    if (items.length) inner.push({ type: 'exampleList', data: { title: '', color: 'green', items } });
    return { name: String(v?.name || 'Variation').slice(0, 60), blocks: inner };
  });
  if (sections.length) out.push({ type: 'accordion', data: { title: 'Variations', color: 'green', sections } });
  const rows = (Array.isArray(comparison) ? comparison : []).filter((r) => Array.isArray(r));
  if (rows.length) out.push({ type: 'comparison', data: { title: 'Comparison', color: 'bloom', rows: rows.map((r) => r.map((c) => String(c))) } });
  return out;
}
