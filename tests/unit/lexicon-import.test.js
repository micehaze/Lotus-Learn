import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../../server/db.js';
import { readLexicon, importRows } from '../../server/scripts/import-lexicon.js';

function lexiconDb() {
  const lex = new DatabaseSync(':memory:');
  lex.exec(`
    CREATE TABLE entries (id INTEGER PRIMARY KEY, lang TEXT, word TEXT, norm TEXT, pos TEXT, roman TEXT, ipa TEXT, etymology TEXT, source TEXT);
    CREATE TABLE senses (id INTEGER PRIMARY KEY, entry_id INTEGER, idx INTEGER, gloss TEXT, tags TEXT, item TEXT);
    CREATE TABLE translations (en_word TEXT, en_pos TEXT, lang TEXT, word TEXT, roman TEXT, source TEXT);`);
  lex.prepare("INSERT INTO entries(id,lang,word,pos,roman,source) VALUES (1,'ta','அம்மா','noun','ammā','wiktionary')").run();
  lex.prepare("INSERT INTO entries(id,lang,word,pos,roman,source) VALUES (2,'ta','கண்ணாடி','','kaṇṇāḍi','wiktionary')").run();
  lex.prepare("INSERT INTO entries(id,lang,word,pos,roman,source) VALUES (3,'ml','അമ്മ','noun','amma','olam')").run();
  lex.prepare("INSERT INTO entries(id,lang,word,pos,roman,source) VALUES (4,'ml','అమ్మ','noun','amma','olam')").run();
  lex.prepare("INSERT INTO senses(entry_id,idx,gloss) VALUES (1,0,'mother'),(1,1,'mom')").run();
  lex.prepare("INSERT INTO translations(en_word,lang,word,roman,source) VALUES ('glass','ta','கண்ணாடி','','wiktionary')").run();
  return lex;
}

test('lexicon entries are read with their English meanings, falling back to translations', () => {
  const rows = readLexicon(lexiconDb(), ['ta', 'ml']);
  const mother = rows.find((r) => r.word === 'அம்மா');
  assert.equal(mother.english, 'mother');
  assert.deepEqual(mother.alt, ['mom']);
  assert.equal(mother.pos, 'noun');
  assert.equal(rows.find((r) => r.word === 'கண்ணாடி').english, 'glass');
});

test('import publishes entries with an English meaning, keeps the rest as drafts, skips foreign script', () => {
  const vocab = new DatabaseSync(':memory:');
  migrate(vocab, ':memory:');
  const rows = readLexicon(lexiconDb(), ['ta', 'ml']);
  const preview = importRows(vocab, rows, { apply: false });
  assert.equal(vocab.prepare('SELECT COUNT(*) n FROM vocabulary').get().n, 0, 'dry run writes nothing');
  assert.equal(preview.foreignScript, 1);
  const stats = importRows(vocab, rows, { apply: true });
  assert.equal(stats.published, 2);
  assert.equal(stats.draft, 1, 'the Malayalam word has no meaning, so it is a draft');
  assert.equal(stats.foreignScript, 1);
  const again = importRows(vocab, rows, { apply: true });
  assert.equal(again.existing, 3, 'a second import does not duplicate words');
  assert.equal(vocab.prepare("SELECT COUNT(*) n FROM vocabulary WHERE status = 'published'").get().n, 2);
});

test('an entry without an English meaning is imported as a Draft', () => {
  const vocab = new DatabaseSync(':memory:');
  migrate(vocab, ':memory:');
  const stats = importRows(vocab, [{ lang: 'ta', word: 'புதியசொல்', english: '', alt: [], roman: 'putiya', pos: null, origin: 'wiktionary' }], { apply: true });
  assert.equal(stats.draft, 1);
  assert.equal(vocab.prepare("SELECT status FROM vocabulary WHERE tamil = 'புதியசொல்'").get().status, 'draft');
});

test('draft is an accepted status and is excluded from published words', () => {
  const vocab = new DatabaseSync(':memory:');
  migrate(vocab, ':memory:');
  vocab.prepare("INSERT INTO vocabulary(lang,tamil,transliteration,english,status,norm_key,created_at,updated_at) VALUES ('ta','வார்த்தை','','word','draft','k1','n','n')").run();
  assert.throws(() => vocab.prepare("INSERT INTO vocabulary(lang,tamil,transliteration,english,status,norm_key,created_at,updated_at) VALUES ('ta','x','','x','bogus','k2','n','n')").run());
  assert.equal(vocab.prepare("SELECT COUNT(*) n FROM vocabulary WHERE status = 'published'").get().n, 0);
});
