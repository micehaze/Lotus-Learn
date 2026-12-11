-- Grammar notes get a draft status, Tags (topic_id), an updated_at timestamp, and an optional level,
-- so an unfinished note can be saved before it has a level or content. The table is rebuilt the same way
-- as in migrations 007, 008, 011 (foreign keys are off during migrations; child tables reference
-- grammar_lessons by name, so they keep working after the rename).

CREATE TABLE grammar_lessons_new (
  id INTEGER PRIMARY KEY,
  lang TEXT NOT NULL REFERENCES languages(code),
  category_id INTEGER REFERENCES grammar_categories(id) ON DELETE SET NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  slug TEXT NOT NULL, title TEXT NOT NULL,
  level TEXT REFERENCES levels(code) ON UPDATE CASCADE,
  rule TEXT NOT NULL, nuances TEXT NOT NULL DEFAULT '',
  variations TEXT NOT NULL DEFAULT '[]',
  examples TEXT NOT NULL DEFAULT '[]',
  comparison TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('draft','published','pending','rejected')),
  source TEXT NOT NULL DEFAULT 'editor', review_status TEXT NOT NULL DEFAULT 'editor',
  validation TEXT NOT NULL DEFAULT '{}', content_hash TEXT NOT NULL UNIQUE, idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '', published_at TEXT,
  UNIQUE (lang, slug)
);
INSERT INTO grammar_lessons_new (id, lang, category_id, topic_id, slug, title, level, rule, nuances, variations, examples, comparison,
  status, source, review_status, validation, content_hash, idempotency_key, created_at, updated_at, published_at)
SELECT id, lang, category_id, NULL, slug, title, level, rule, nuances, variations, examples, comparison,
  status, source, review_status, validation, content_hash, idempotency_key, created_at, created_at, published_at
FROM grammar_lessons;
DROP TABLE grammar_lessons;
ALTER TABLE grammar_lessons_new RENAME TO grammar_lessons;
CREATE INDEX idx_grammar_lang ON grammar_lessons(lang, status, level);
