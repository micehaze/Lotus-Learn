// Copies every lexicon entry of the four languages into the library (table vocabulary).
//   Dry run (default):  node server/scripts/import-lexicon.js
//   Apply (after a backup is written):  node server/scripts/import-lexicon.js --apply
// Entries with an English meaning are published. Entries without one are kept as Draft.
// Words written in another language's script are skipped. Words already in the library are skipped.
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadEnvFile, buildConfig } from '../config.js';
import { hasForeignScript, normKey } from '../services/vocabulary.js';
import { migrate } from '../db.js';

export const LANGS = ['ta', 'ml', 'kn', 'te'];
export const LEXICON_FILES = ['lexicon.db', 'alar.db', 'olam.db', 'native-wiktionary.db'];
const POS = { noun: 'noun', verb: 'verb', adjective: 'adjective', adverb: 'adverb', pronoun: 'pronoun', postposition: 'postposition', preposition: 'postposition', conjunction: 'conjunction', interjection: 'interjection', particle: 'particle', phrase: 'idiom', proverb: 'idiom', idiom: 'idiom' };

/** Reads the lexicon entries of one file for the given languages, with their English meanings. */
export function readLexicon(lex, langs = LANGS) {
  const out = [];
  const entries = lex.prepare('SELECT id, lang, word, pos, roman, source FROM entries WHERE lang = ? ORDER BY id');
  const senses = lex.prepare('SELECT gloss FROM senses WHERE entry_id = ? AND gloss IS NOT NULL AND gloss != \'\' ORDER BY idx LIMIT 6');
  const back = lex.prepare('SELECT DISTINCT en_word FROM translations WHERE lang = ? AND word = ? AND en_word != \'\' LIMIT 6');
  for (const lang of langs) {
    for (const e of entries.all(lang)) {
      let glosses = [...new Set(senses.all(e.id).map((s) => String(s.gloss).trim()))].filter(Boolean);
      if (!glosses.length) glosses = [...new Set(back.all(lang, e.word).map((t) => String(t.en_word).trim()))].filter(Boolean);
      out.push({ lang, word: String(e.word || '').normalize('NFC').trim(), english: glosses[0] || '', alt: glosses.slice(1, 5), roman: String(e.roman || '').trim(), pos: POS[String(e.pos || '').toLowerCase()] || null, origin: String(e.source || 'lexicon') });
    }
  }
  return out;
}

/** Writes rows into the library. Returns counts. Without apply, nothing is written. */
export function importRows(vocab, rows, { apply = false } = {}) {
  const stats = { total: 0, published: 0, draft: 0, foreignScript: 0, empty: 0, existing: 0 };
  const now = new Date().toISOString();
  const seen = new Set();
  const exists = vocab.prepare('SELECT id FROM vocabulary WHERE norm_key = ?');
  const insert = vocab.prepare(`INSERT OR IGNORE INTO vocabulary (lang, tamil, transliteration, english, alt_english, part_of_speech, status, source, review_status, norm_key, origin, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'import', 'ai-unreviewed', ?, ?, ?, ?)`);
  if (apply) vocab.exec('BEGIN');
  try {
    for (const r of rows) {
      stats.total++;
      if (!r.word) { stats.empty++; continue; }
      if (hasForeignScript(r.word, r.lang)) { stats.foreignScript++; continue; }
      const key = normKey(r.word, r.english, r.lang);
      if (seen.has(key) || exists.get(key)) { stats.existing++; continue; }
      seen.add(key);
      const status = r.english ? 'published' : 'draft';
      stats[status]++;
      if (apply) insert.run(r.lang, r.word, r.roman, r.english, JSON.stringify(r.alt), r.pos, status, key, r.origin, now, now);
    }
    if (apply) vocab.exec('COMMIT');
  } catch (e) { if (apply) vocab.exec('ROLLBACK'); throw e; }
  return stats;
}

function main() {
  loadEnvFile();
  const cfg = buildConfig();
  const apply = process.argv.includes('--apply');
  const home = process.env.LOTUS_DICT_HOME || path.join(cfg.root, 'local-dictionary', 'data');
  const files = LEXICON_FILES.map((f) => path.join(home, f)).filter((f) => fs.existsSync(f));
  if (!files.length) { console.log(`No lexicon files found in ${home}`); return; }
  const rows = [];
  for (const f of files) {
    const lex = new DatabaseSync(f, { readOnly: true });
    const part = readLexicon(lex);
    lex.close();
    console.log(`${path.basename(f)}: ${part.length} entries`);
    rows.push(...part);
  }
  const vocab = new DatabaseSync(cfg.databaseFile);
  migrate(vocab, cfg.databaseFile); // brings the database to the current schema (adds the draft status)
  if (apply) {
    const dir = path.join(cfg.root, 'data', 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `before-lexicon-import-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
    vocab.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    console.log(`Backup written to ${target}`);
  }
  const stats = importRows(vocab, rows, { apply });
  console.log(apply ? 'Imported:' : 'Dry run, nothing written. Would import:', stats);
  if (!apply) console.log('Run with --apply to write. Restart the server afterwards.');
  vocab.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
