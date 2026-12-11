-- Draft words: entries that are not yet ready to publish (for example lexicon words without an
-- English meaning, or a card the admin left with Back instead of Save). Drafts are visible only in the
-- admin's dictionary. The vocabulary table is rebuilt the same way as in migrations 007 and 008
-- (foreign keys are off during migrations; child tables reference vocabulary by name).

CREATE TABLE vocabulary_new (
  id INTEGER PRIMARY KEY,
  tamil TEXT NOT NULL,
  transliteration TEXT NOT NULL,
  pronunciation TEXT NOT NULL DEFAULT '',
  english TEXT NOT NULL,
  alt_english TEXT NOT NULL DEFAULT '[]',
  hindi TEXT NOT NULL DEFAULT '',
  malayalam TEXT NOT NULL DEFAULT '',
  part_of_speech TEXT REFERENCES parts_of_speech(code) ON UPDATE CASCADE,
  level TEXT REFERENCES levels(code) ON UPDATE CASCADE,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  register TEXT NOT NULL DEFAULT 'common' CHECK (register IN ('common','spoken','formal','literary','colloquial')),
  dialect TEXT NOT NULL DEFAULT '',
  examples TEXT NOT NULL DEFAULT '[]',
  collocations TEXT NOT NULL DEFAULT '[]',
  synonyms TEXT NOT NULL DEFAULT '[]',
  antonyms TEXT NOT NULL DEFAULT '[]',
  related TEXT NOT NULL DEFAULT '[]',
  forms TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','pending','rejected','draft')),
  source TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('seed','admin','ai','import')),
  review_status TEXT NOT NULL DEFAULT 'editor' CHECK (review_status IN ('native-reviewed','editor','ai-unreviewed')),
  validation TEXT NOT NULL DEFAULT '{}',
  norm_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'ta' CHECK (lang IN ('ta','ml','kn','te')),
  concept_key TEXT,
  definition TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  telugu TEXT NOT NULL DEFAULT '',
  kannada TEXT NOT NULL DEFAULT '',
  homonyms TEXT NOT NULL DEFAULT '',
  tamil_tr TEXT NOT NULL DEFAULT ''
);

INSERT INTO vocabulary_new (id, tamil, transliteration, pronunciation, english, alt_english, hindi, malayalam,
  part_of_speech, level, topic_id, register, dialect, examples, collocations, synonyms, antonyms, related, forms,
  status, source, review_status, validation, norm_key, created_at, updated_at, lang, concept_key, definition, origin,
  telugu, kannada, homonyms, tamil_tr)
SELECT id, tamil, transliteration, pronunciation, english, alt_english, hindi, malayalam,
  part_of_speech, level, topic_id, register, dialect, examples, collocations, synonyms, antonyms, related, forms,
  status, source, review_status, validation, norm_key, created_at, updated_at, lang, concept_key, definition, origin,
  telugu, kannada, homonyms, tamil_tr
FROM vocabulary;

DROP TABLE vocabulary;
ALTER TABLE vocabulary_new RENAME TO vocabulary;

CREATE INDEX idx_vocab_level ON vocabulary(level, status);
CREATE INDEX idx_vocab_topic ON vocabulary(topic_id, status);
CREATE INDEX idx_vocab_pos ON vocabulary(part_of_speech, status);
CREATE INDEX idx_vocab_tamil ON vocabulary(tamil);
CREATE INDEX idx_vocab_lang ON vocabulary(lang, status, level);
CREATE INDEX idx_vocab_concept ON vocabulary(concept_key);
CREATE INDEX dictionary_import_lookup ON vocabulary(lang, status, origin, tamil);
