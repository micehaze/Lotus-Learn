import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../server/db.js';
import { createMetaService } from '../../server/services/meta.js';
import { createGrammarService } from '../../server/services/grammar.js';

function setup() {
  const db = openDatabase(':memory:');
  const clock = { now: () => new Date('2026-12-12T00:00:00Z') };
  const meta = createMetaService({ db });
  const grammar = createGrammarService({ db, clock, meta });
  db.run("INSERT INTO topics(slug, name) VALUES ('family', 'Family')");
  return { db, grammar, topicId: db.get("SELECT id FROM topics WHERE slug = 'family'").id };
}

test('a draft can be saved with only a title; learners never see it', () => {
  const { grammar } = setup();
  const id = grammar.create({ lang: 'ta', title: 'Dative case idea' }, { status: 'draft', source: 'admin' });
  const row = grammar.get(id, { any: true });
  assert.equal(row.status, 'draft');
  assert.equal(row.level, null);
  assert.equal(grammar.list('ta', {}).items.length, 0, 'published-only list hides drafts');
  assert.throws(() => grammar.get(id), /not found/i, 'learner lookup hides drafts');
  assert.equal(grammar.statusCounts('ta').draft, 1);
});

test('drafts without a title or content do not collide with each other', () => {
  const { grammar } = setup();
  const a = grammar.create({ lang: 'ta' }, { status: 'draft' });
  const b = grammar.create({ lang: 'ta' }, { status: 'draft' });
  assert.notEqual(a, b);
  assert.equal(grammar.statusCounts('ta').draft, 2);
});

test('an incomplete note cannot be posted or published', () => {
  const { grammar } = setup();
  const id = grammar.create({ lang: 'ta', title: 'Half done' }, { status: 'draft' });
  assert.throws(() => grammar.setStatus(id, 'published'), (e) => e.status === 400 && e.details?.problems?.length > 0);
  assert.throws(() => grammar.update(id, { status: 'pending' }), (e) => e.status === 400);
  assert.equal(grammar.get(id, { any: true }).status, 'draft', 'status stays draft after a failed post');
});

test('a note can be given a tag, and the tag filter finds it', () => {
  const { grammar, topicId, db } = setup();
  const id = grammar.create({ lang: 'ta', title: 'Tagged draft', topic_id: topicId }, { status: 'draft' });
  assert.equal(grammar.get(id, { any: true }).topic, 'family');
  assert.equal(grammar.list('ta', { topic: 'family', status: 'draft' }).items.length, 1);
  assert.equal(grammar.list('ta', { topic: 'other', status: 'draft' }).items.length, 0);
  db.run('DELETE FROM topics WHERE id = ?', topicId);
  assert.equal(grammar.get(id, { any: true }).topic, null, 'deleting a tag clears it on the note');
});

test('a draft with an unknown tag is still saved, without the tag', () => {
  const { grammar } = setup();
  const id = grammar.create({ lang: 'ta', title: 'x', topic_id: 999 }, { status: 'draft' });
  assert.equal(grammar.get(id, { any: true }).topic, null);
});

test('deleting a draft removes it', () => {
  const { grammar } = setup();
  const id = grammar.create({ lang: 'ta', title: 'Throwaway' }, { status: 'draft' });
  grammar.remove(id);
  assert.equal(grammar.statusCounts('ta').draft, 0);
});
