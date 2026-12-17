-- Time spent reading comics in the browser. Kept apart from
-- reading_sessions (which belong to books and KOReader), but counted in the
-- streak and reading-time stats. comic_id isn't a foreign key: the time read
-- stays in the stats after a comic is deleted.
CREATE TABLE comic_sessions (
	id INTEGER PRIMARY KEY,
	comic_id INTEGER NOT NULL,
	start_time DATETIME NOT NULL,
	duration INTEGER NOT NULL,
	pages_read INTEGER NOT NULL DEFAULT 0,
	source_key VARCHAR NOT NULL UNIQUE
);
CREATE INDEX ix_comic_sessions_start_time ON comic_sessions (start_time);
