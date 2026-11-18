-- A maker may choose the language that arriving notes get translated into; the column stays empty until the maker chooses one.
ALTER TABLE makers ADD COLUMN language TEXT;

-- A note's translation for its maker: the words, the language they are in, and the language the note was read in.
-- The three columns are empty together, and erasing a note empties them with its text.
ALTER TABLE notes ADD COLUMN translation TEXT;
ALTER TABLE notes ADD COLUMN translation_language TEXT;
ALTER TABLE notes ADD COLUMN translation_source TEXT;
