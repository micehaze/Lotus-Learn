import { randomUUID } from 'node:crypto';
import { isLang, LANGUAGES } from '../../shared/indic.js';
import { normalizeText } from '../../shared/tamil.js';
import { normalizeBlocks, collectMediaIds, blockPlainText, exampleItems, ruleText, comparisonRows, legacyToBlocks } from '../../shared/blocks.js';
import { bad, notFound, conflict, parseJSON, j, sha256, slugify } from '../util.js';

/** Hierarchy shared by all four languages. Names describe the real structures (postpositions and case
 *  suffixes, no article system) rather than forcing English categories onto Dravidian grammar. */
export const GRAMMAR_TREE = [
  ['nouns', 'Nouns', [['number-plural', 'Number and plural'], ['gender', 'Gender and noun classes']]],
  ['pronouns', 'Pronouns', [['personal-pronouns', 'Personal pronouns and politeness']]],
  ['adjectives', 'Adjectives and adjectival forms', []],
  ['adverbs', 'Adverbs and adverbial forms', []],
  ['cases', 'Case suffixes and postpositions', [['dative', 'Dative case'], ['locative', 'Locative case'], ['accusative', 'Accusative case'], ['postpositions', 'Postpositions']]],
  ['determiners', 'Determiners and definiteness', []],
  ['verbs', 'Verbs', [['conjugation', 'Verb conjugation'], ['tense', 'Tense'], ['aspect', 'Aspect'], ['mood', 'Mood'], ['negation', 'Negation'], ['imperatives', 'Imperatives']]],
  ['agreement', 'Agreement (person, number, gender)', []],
  ['word-order', 'Word order', []],
  ['questions', 'Questions', []],
  ['sentences', 'Sentence structure', [['simple', 'Simple sentences'], ['compound', 'Compound sentences'], ['complex', 'Complex sentences'], ['conditionals', 'Conditional constructions'], ['relative-clauses', 'Relative (adjectival) clauses'], ['participles', 'Participles']]],
  ['copula', 'Being and having (copula & existence)', []],
  ['spoken-formal', 'Spoken versus formal grammar', []],
  ['exceptions', 'Common exceptions', []],
];

/** Lesson statuses. Only published lessons reach learners. Drafts are kept for the admin to finish later. */
export const STATUSES = ['draft', 'pending', 'published', 'rejected'];

export const MEDIA_KINDS = { 'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'audio/mpeg': 'audio', 'audio/ogg': 'audio', 'audio/wav': 'audio', 'audio/mp4': 'audio' };
export const MAX_MEDIA_BYTES = 450 * 1024;

export function createGrammarService({ db, clock, meta }) {
  const now = () => clock.now().toISOString();

  function ensureCategories(lang) {
    db.tx(() => GRAMMAR_TREE.forEach(([slug, name, kids], i) => {
      db.run('INSERT OR IGNORE INTO grammar_categories(lang, slug, name, sort_order) VALUES (?,?,?,?)', lang, slug, name, i * 10);
      const pid = db.get('SELECT id FROM grammar_categories WHERE lang = ? AND slug = ?', lang, slug).id;
      kids.forEach(([ks, kn], k) => db.run('INSERT OR IGNORE INTO grammar_categories(lang, slug, name, parent_id, sort_order) VALUES (?,?,?,?,?)', lang, ks, kn, pid, i * 10 + k + 1));
    }));
  }

  function categories(lang, { includeEmpty = true } = {}) {
    const rows = db.all(`SELECT c.*, (SELECT COUNT(*) FROM grammar_lessons l WHERE l.category_id = c.id AND l.status = 'published') AS lessons
      FROM grammar_categories c WHERE c.lang = ? ORDER BY c.sort_order, c.id`, lang);
    const top = rows.filter((r) => !r.parent_id).map((r) => ({ id: r.id, slug: r.slug, name: r.name, lessons: r.lessons, children: [] }));
    const byId = new Map(top.map((t) => [t.id, t]));
    for (const r of rows.filter((x) => x.parent_id)) byId.get(r.parent_id)?.children.push({ id: r.id, slug: r.slug, name: r.name, lessons: r.lessons });
    for (const t of top) t.total = t.lessons + t.children.reduce((a, c) => a + c.lessons, 0);
    return includeEmpty ? top : top.filter((t) => t.total > 0);
  }

  function view(r, progress) {
    return {
      id: r.id, lang: r.lang, slug: r.slug, title: r.title, level: r.level || null,
      categoryId: r.category_id, category: r.category_name, parentCategory: r.parent_name || null,
      topicId: r.topic_id ?? null, topic: r.topic_slug || null, topicName: r.topic_name || null,
      blocks: parseJSON(r.blocks, []),
      rule: r.rule, nuances: r.nuances, variations: parseJSON(r.variations, []), examples: parseJSON(r.examples, []), comparison: parseJSON(r.comparison, []),
      status: r.status, source: r.source, reviewStatus: r.review_status, validation: parseJSON(r.validation, {}),
      createdAt: r.created_at, updatedAt: r.updated_at, publishedAt: r.published_at,
      progress: progress ? { bookmarked: !!progress.bookmarked, studiedAt: progress.studied_at, lastViewedAt: progress.last_viewed_at } : null,
    };
  }
  const SELECT = `SELECT l.*, c.name AS category_name, p.name AS parent_name, t.slug AS topic_slug, t.name AS topic_name FROM grammar_lessons l LEFT JOIN grammar_categories c ON c.id = l.category_id LEFT JOIN grammar_categories p ON p.id = c.parent_id LEFT JOIN topics t ON t.id = l.topic_id`;

  function list(lang, { userId, category, level, topic, q, status = 'published', bookmarked, studied, limit = 200 } = {}) {
    const where = ['l.lang = ?', 'l.status = ?']; const args = [lang, status];
    if (category) { where.push('(c.slug = ? OR p.slug = ?)'); args.push(category, category); }
    if (topic) { where.push('t.slug = ?'); args.push(topic); }
    if (level) { where.push('l.level = ?'); args.push(level); }
    if (q) { where.push('(lower(l.title) LIKE ? OR lower(l.blocks) LIKE ?)'); const like = `%${String(q).toLowerCase()}%`; args.push(like, like); }
    const rows = db.all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY COALESCE(l.published_at, l.created_at) DESC, l.id DESC LIMIT ?`, ...args, Math.min(500, limit));
    const prog = userId ? new Map(db.all('SELECT * FROM grammar_progress WHERE user_id = ?', userId).map((p) => [p.lesson_id, p])) : new Map();
    let items = rows.map((r) => view(r, prog.get(r.id)));
    if (bookmarked === 'true') items = items.filter((i) => i.progress?.bookmarked);
    if (studied === 'true') items = items.filter((i) => i.progress?.studiedAt);
    if (studied === 'false') items = items.filter((i) => !i.progress?.studiedAt);
    const studiedCount = userId ? db.get("SELECT COUNT(*) AS n FROM grammar_progress g JOIN grammar_lessons l ON l.id = g.lesson_id WHERE g.user_id = ? AND l.lang = ? AND g.studied_at IS NOT NULL", userId, lang).n : 0;
    const total = db.get("SELECT COUNT(*) AS n FROM grammar_lessons WHERE lang = ? AND status = 'published'", lang).n;
    return { items, total, studied: studiedCount };
  }

  function get(id, { userId, any = false } = {}) {
    const r = db.get(`${SELECT} WHERE l.id = ? ${any ? '' : "AND l.status = 'published'"}`, id);
    if (!r) throw notFound('Grammar lesson not found');
    if (userId && r.status === 'published') db.run('INSERT INTO grammar_progress(user_id, lesson_id, last_viewed_at) VALUES (?,?,?) ON CONFLICT(user_id, lesson_id) DO UPDATE SET last_viewed_at = excluded.last_viewed_at', userId, id, now());
    const prog = userId ? db.get('SELECT * FROM grammar_progress WHERE user_id = ? AND lesson_id = ?', userId, id) : null;
    const related = db.all("SELECT id, title, level FROM grammar_lessons WHERE category_id = ? AND id != ? AND status = 'published' ORDER BY level, title LIMIT 6", r.category_id, id);
    return { ...view(r, prog), related };
  }

  function setProgress(userId, id, { bookmarked, studied }) {
    get(id);
    const cur = db.get('SELECT * FROM grammar_progress WHERE user_id = ? AND lesson_id = ?', userId, id) || { bookmarked: 0, studied_at: null };
    const b = bookmarked === undefined ? cur.bookmarked : bookmarked ? 1 : 0;
    const s = studied === undefined ? cur.studied_at : studied ? (cur.studied_at || now()) : null;
    db.run('INSERT INTO grammar_progress(user_id, lesson_id, bookmarked, studied_at, last_viewed_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id, lesson_id) DO UPDATE SET bookmarked = excluded.bookmarked, studied_at = excluded.studied_at', userId, id, b, s, now());
    return { bookmarked: !!b, studiedAt: s };
  }

  /** Checks a note. Structural mistakes throw; missing content comes back in `problems` (a draft may have it). */
  function validate(input) {
    const problems = []; const warnings = [];
    const lang = input.lang;
    if (!isLang(lang)) problems.push('Unknown language');
    const title = String(input.title || '').trim();
    if (!title) problems.push('Title is required');
    const level = String(input.level || '').toUpperCase();
    const levelOk = meta.snapshot().levels.has(level);
    if (!levelOk) problems.push(level ? 'Unknown level' : 'Choose a level');
    let categoryId = null;
    if (isLang(lang)) {
      ensureCategories(lang);
      const c = db.get('SELECT id FROM grammar_categories WHERE lang = ? AND (id = ? OR slug = ?)', lang, Number(input.category_id ?? input.categoryId) || -1, String(input.category || ''));
      if (!c) problems.push('Choose an existing grammar category'); else categoryId = c.id;
    }
    let topicId = null;
    const tagInput = input.topic_id ?? input.topicId;
    if (tagInput !== undefined && tagInput !== null && tagInput !== '') {
      const t = db.get('SELECT id FROM topics WHERE id = ?', Number(tagInput));
      if (!t) problems.push('Choose an existing tag'); else topicId = t.id;
    }
    let blocks = [];
    const source = Array.isArray(input.blocks) ? input.blocks : legacyToBlocks(input);
    try {
      const r = normalizeBlocks(source, { lang: isLang(lang) ? lang : 'ta', mediaOk: mediaOkFor(lang) });
      blocks = r.blocks;
      problems.push(...r.problems);
    } catch (e) { throw bad(e.message); }
    if (!blocks.length) problems.push('Add at least one block');
    const complete = problems.length === 0;
    return {
      problems, warnings,
      value: {
        lang, title: title.slice(0, 160), level: levelOk ? level : null, category_id: categoryId, topic_id: topicId, blocks,
        rule: ruleText(blocks).slice(0, 3000), nuances: '', variations: [], examples: exampleItems(blocks), comparison: comparisonRows(blocks),
        content_hash: complete ? sha256(`${lang}|${normalizeText(title)}|${normalizeText(blockPlainText(blocks))}`) : `draft:${randomUUID()}`,
        slug: slugify(input.slug || title),
      },
    };
  }

  /** A complete note must not duplicate another one. Drafts are not checked. */
  function checkDuplicates(value, exceptId = -1) {
    if (db.get('SELECT id FROM grammar_lessons WHERE content_hash = ? AND id != ?', value.content_hash, exceptId)) throw conflict('This grammar lesson already exists', { duplicate: true });
    if (db.get('SELECT id FROM grammar_lessons WHERE lang = ? AND lower(title) = lower(?) AND id != ?', value.lang, value.title, exceptId)) throw conflict('A lesson with this title already exists for this language', { duplicate: true });
  }

  /** A posted draft takes its real slug from the title. */
  function slugFor(value, id, currentSlug) {
    if (!currentSlug.startsWith('draft-')) return currentSlug;
    let slug = value.slug;
    if (db.get('SELECT id FROM grammar_lessons WHERE lang = ? AND slug = ? AND id != ?', value.lang, slug, id)) slug = `${slug}-${value.content_hash.slice(0, 6)}`;
    return slug;
  }

  const asInput = (cur) => ({ lang: cur.lang, title: cur.title, level: cur.level, category_id: cur.categoryId, topic_id: cur.topicId, blocks: cur.blocks });

  function create(input, { status = 'pending', source = 'editor', reviewStatus = 'editor', idempotencyKey = null, extraValidation = {} } = {}) {
    if (!STATUSES.includes(status)) throw bad('Invalid status');
    const { value, problems, warnings } = validate(input);
    const draft = status === 'draft';
    if (problems.length && !draft) throw bad('Grammar lesson is invalid', { problems, warnings });
    if (!draft) checkDuplicates(value);
    const hash = draft ? `draft:${randomUUID()}` : value.content_hash;
    let slug = draft && !value.title ? `draft-${randomUUID().slice(0, 8)}` : value.slug;
    if (db.get('SELECT id FROM grammar_lessons WHERE lang = ? AND slug = ?', value.lang, slug)) slug = `${slug}-${draft ? randomUUID().slice(0, 6) : hash.slice(0, 6)}`;
    const ts = now();
    const r = db.run(`INSERT INTO grammar_lessons(lang, category_id, topic_id, slug, title, level, rule, nuances, variations, examples, comparison, blocks, status, source, review_status, validation, content_hash, idempotency_key, created_at, updated_at, published_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, value.lang, value.category_id, value.topic_id, slug, value.title, value.level, value.rule, value.nuances, j(value.variations), j(value.examples), j(value.comparison),
      j(value.blocks), status, source, reviewStatus, j({ problems, warnings, ...extraValidation }), hash, idempotencyKey, ts, ts, status === 'published' ? ts : null);
    return Number(r.lastInsertRowid);
  }

  function update(id, input) {
    const cur = get(id, { any: true });
    const row = db.get('SELECT slug, blocks FROM grammar_lessons WHERE id = ?', id);
    const target = input.status ?? cur.status;
    if (!STATUSES.includes(target)) throw bad('Invalid status');
    const merged = { lang: cur.lang, title: cur.title, level: cur.level, category_id: input.category !== undefined ? undefined : cur.categoryId, topic_id: cur.topicId, blocks: cur.blocks, ...input };
    const { value, problems, warnings } = validate(merged);
    const draft = target === 'draft';
    if (problems.length && !draft) throw bad('Grammar lesson is invalid', { problems, warnings });
    if (!draft) checkDuplicates(value, id);
    const hash = draft ? `draft:${randomUUID()}` : value.content_hash;
    const slug = draft ? row.slug : slugFor(value, id, row.slug);
    const publishedAt = target === 'published' ? (cur.publishedAt || now()) : cur.publishedAt;
    db.run(`UPDATE grammar_lessons SET slug=?, category_id=?, topic_id=?, title=?, level=?, rule=?, nuances=?, variations=?, examples=?, comparison=?, blocks=?, status=?, content_hash=?, validation=?, updated_at=?, published_at=? WHERE id=?`,
      slug, value.category_id, value.topic_id, value.title, value.level, value.rule, value.nuances, j(value.variations), j(value.examples), j(value.comparison),
      j(value.blocks), target, hash, j({ problems, warnings }), now(), publishedAt, id);
    releaseMedia(row.blocks, value.blocks, value.lang);
  }

  /** Moves a lesson between statuses. Pending and published lessons must pass the full check first. */
  function setStatus(id, status, reviewStatus) {
    if (!STATUSES.includes(status)) throw bad('Invalid status');
    const cur = get(id, { any: true });
    const row = db.get('SELECT slug FROM grammar_lessons WHERE id = ?', id);
    let hash = null; let slug = row.slug;
    if (status === 'pending' || status === 'published') {
      const { value, problems } = validate(asInput(cur));
      if (problems.length) throw bad('Grammar lesson is incomplete', { problems });
      checkDuplicates(value, id);
      hash = value.content_hash;
      slug = slugFor(value, id, row.slug);
    }
    const publishedAt = status === 'published' ? (cur.publishedAt || now()) : cur.publishedAt;
    db.run('UPDATE grammar_lessons SET status = ?, review_status = COALESCE(?, review_status), published_at = ?, content_hash = COALESCE(?, content_hash), slug = ?, updated_at = ? WHERE id = ?',
      status, reviewStatus || null, publishedAt, hash, slug, now(), id);
  }

  function statusCounts(lang) {
    const out = { draft: 0, pending: 0, published: 0, rejected: 0 };
    for (const r of db.all('SELECT status, COUNT(*) AS n FROM grammar_lessons WHERE lang = ? GROUP BY status', lang)) out[r.status] = r.n;
    return out;
  }

  function remove(id) {
    const row = db.get('SELECT blocks, lang FROM grammar_lessons WHERE id = ?', id);
    if (!row) throw notFound('Grammar lesson not found');
    db.run('DELETE FROM grammar_lessons WHERE id = ?', id);
    releaseMedia(row.blocks, [], row.lang);
  }

  /** Deletes pictures and audio that a saved note no longer uses. */
  function releaseMedia(oldJson, newBlocks, lang) {
    const after = collectMediaIds(newBlocks);
    for (const mid of collectMediaIds(parseJSON(oldJson, []))) if (!after.has(mid)) db.run('DELETE FROM grammar_media WHERE id = ? AND lang = ?', mid, lang);
  }

  // ---------------- pictures and audio
  function mediaOkFor(lang) {
    return (id, kind) => { const m = db.get('SELECT kind FROM grammar_media WHERE id = ? AND lang = ?', id, lang); return !!m && m.kind === kind; };
  }

  /** Stores an uploaded picture or audio clip (as a data URL) and returns its ID. */
  function saveMedia(lang, dataUrl) {
    if (!isLang(lang)) throw bad('Unknown language');
    const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m || !MEDIA_KINDS[m[1]]) throw bad('Use a JPEG, PNG or WebP picture, or an MP3, OGG, WAV or MP4 audio file');
    const bytes = Buffer.from(m[2], 'base64');
    if (!bytes.length) throw bad('The file is empty');
    if (bytes.length > MAX_MEDIA_BYTES) throw bad('This file is larger than 450 KB. Make it smaller and try again.');
    const kind = MEDIA_KINDS[m[1]];
    const r = db.run('INSERT INTO grammar_media(lang, kind, mime, bytes, created_at) VALUES (?,?,?,?,?)', lang, kind, m[1], bytes, now());
    return { id: Number(r.lastInsertRowid), kind };
  }

  function getMedia(id) {
    const r = db.get('SELECT mime, bytes FROM grammar_media WHERE id = ?', id);
    if (!r) throw notFound('File not found');
    return r;
  }

  // ---------------- templates (reusable windows)
  function listTemplates(lang) {
    return db.all('SELECT id, name, type, data FROM grammar_templates WHERE lang = ? ORDER BY name, id', lang)
      .map((r) => ({ id: r.id, name: r.name, type: r.type, block: parseJSON(r.data, null) }));
  }

  function saveTemplate(lang, { name, block } = {}) {
    if (!isLang(lang)) throw bad('Unknown language');
    const label = String(name || '').trim().slice(0, 80);
    if (!label) throw bad('Give the template a name');
    if (collectMediaIds([block]).size) throw bad('Templates cannot include pictures or audio. Save the text part only.');
    let cleaned;
    try { cleaned = normalizeBlocks([block], { lang, mediaOk: () => false }).blocks[0]; } catch (e) { throw bad(e.message); }
    const r = db.run('INSERT INTO grammar_templates(lang, name, type, data, created_at) VALUES (?,?,?,?,?)', lang, label, cleaned.type, j(cleaned), now());
    return { id: Number(r.lastInsertRowid) };
  }

  function deleteTemplate(lang, id) {
    if (!db.run('DELETE FROM grammar_templates WHERE id = ? AND lang = ?', id, lang).changes) throw notFound('Template not found');
  }

  /** Older lessons (fixed sections) become blocks once, when the server starts. */
  function convertLegacyLessons() {
    for (const r of db.all("SELECT id, lang, rule, nuances, variations, examples, comparison FROM grammar_lessons WHERE blocks = '[]'")) {
      try {
        const blocks = normalizeBlocks(legacyToBlocks({
          rule: r.rule, nuances: r.nuances, variations: parseJSON(r.variations, []), examples: parseJSON(r.examples, []), comparison: parseJSON(r.comparison, []),
        }), { lang: r.lang }).blocks;
        if (blocks.length) db.run('UPDATE grammar_lessons SET blocks = ? WHERE id = ?', j(blocks), r.id);
      } catch { /* leave a lesson that cannot be converted as it is */ }
    }
  }
  convertLegacyLessons();

  const leafCategories = (lang) => { ensureCategories(lang); return db.all('SELECT c.id, c.slug, c.name, p.name AS parent FROM grammar_categories c LEFT JOIN grammar_categories p ON p.id = c.parent_id WHERE c.lang = ? ORDER BY c.sort_order', lang); };
  const titles = (lang) => db.all('SELECT title FROM grammar_lessons WHERE lang = ?', lang).map((r) => r.title);

  return {
    ensureCategories, categories, list, get, setProgress, validate, create, update, setStatus, statusCounts, remove,
    saveMedia, getMedia, listTemplates, saveTemplate, deleteTemplate, leafCategories, titles, languageName: (l) => LANGUAGES[l]?.name,
  };
}
