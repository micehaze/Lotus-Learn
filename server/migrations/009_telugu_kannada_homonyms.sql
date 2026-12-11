-- Card fields: Telugu and Kannada translations, and "Homonyms and Homophones" (free text).
ALTER TABLE vocabulary ADD COLUMN telugu TEXT NOT NULL DEFAULT '';
ALTER TABLE vocabulary ADD COLUMN kannada TEXT NOT NULL DEFAULT '';
ALTER TABLE vocabulary ADD COLUMN homonyms TEXT NOT NULL DEFAULT '';
