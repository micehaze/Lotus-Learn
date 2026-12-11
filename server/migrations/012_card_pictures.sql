-- Collection cards can carry a picture on each side: the front (the word or phrase) and the back
-- (the translation). Pictures are stored as small data URLs. Empty string means no picture.
ALTER TABLE collection_words ADD COLUMN front_image TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_words ADD COLUMN back_image TEXT NOT NULL DEFAULT '';
