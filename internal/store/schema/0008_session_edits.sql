-- Sessions corrected or deleted by hand. edited_at keeps an import from
-- overwriting a correction; deleted (always with dismissed) tells a session
-- the reader removed from a duplicate the importer set aside. The original
-- start and book still identify the session when the same reading turns up
-- from KOReader's other source.
ALTER TABLE reading_sessions ADD COLUMN edited_at DATETIME;
ALTER TABLE reading_sessions ADD COLUMN deleted BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE reading_sessions ADD COLUMN original_start DATETIME;
ALTER TABLE reading_sessions ADD COLUMN original_book_id TEXT;
ALTER TABLE comic_sessions ADD COLUMN edited_at DATETIME;
ALTER TABLE comic_sessions ADD COLUMN deleted BOOLEAN NOT NULL DEFAULT 0;
