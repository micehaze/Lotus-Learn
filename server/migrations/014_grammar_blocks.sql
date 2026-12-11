-- Grammar notes become lists of blocks (text, pictures, windows). Old lessons are converted to blocks when the
-- server starts (see services/grammar.js). Pictures and audio are stored in their own table and referenced by
-- ID, so a note stays small and can be saved in one request. Templates are reusable windows for the admin.

ALTER TABLE grammar_lessons ADD COLUMN blocks TEXT NOT NULL DEFAULT '[]';

CREATE TABLE grammar_media (
  id INTEGER PRIMARY KEY,
  lang TEXT NOT NULL REFERENCES languages(code),
  kind TEXT NOT NULL CHECK (kind IN ('image','audio')),
  mime TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE grammar_templates (
  id INTEGER PRIMARY KEY,
  lang TEXT NOT NULL REFERENCES languages(code),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_grammar_templates_lang ON grammar_templates(lang, name);
