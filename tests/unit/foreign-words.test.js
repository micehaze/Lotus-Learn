import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../../server/db.js';
import { findForeignWords } from '../../server/scripts/remove-foreign-words.js';

test('finds words written in another language script inside a language dictionary', () => {
  const db = new DatabaseSync(':memory:');
  migrate(db, ':memory:');
  db.prepare("INSERT OR IGNORE INTO levels(code,name,description,sort_order) VALUES ('A1','B','',1)").run();
  const ins = db.prepare("INSERT INTO vocabulary(lang,tamil,transliteration,english,part_of_speech,status,norm_key,created_at,updated_at) VALUES (?,?,'x',?,'noun','published',?,'n','n')");
  ins.run('ml', 'അമ്മ', 'mother', 'a'); ins.run('ml', 'అమ్మ', 'mother', 'b');
  ins.run('ta', 'அம்மா', 'mother', 'c'); ins.run('ta', 'ಅಮ್ಮ', 'mother', 'd');
  ins.run('te', 'అమ్మ', 'mother', 'e');
  assert.deepEqual(findForeignWords(db).map((r) => r.english), ['mother', 'mother']);
  assert.deepEqual(findForeignWords(db).map((r) => r.lang), ['ml', 'ta']);
});
