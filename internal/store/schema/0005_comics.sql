-- Comics live apart from books: their own folder, series and progress.
-- A series is a folder in the comics folder, or for files at its top level a
-- name read from ComicInfo.xml or the file name; folder_key says which.
CREATE TABLE comic_series (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	folder_key TEXT NOT NULL UNIQUE,
	-- ltr, rtl or vertical; NULL picks one from the books (manga, webtoon).
	reading_mode TEXT,
	created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
CREATE TABLE comics (
	id INTEGER PRIMARY KEY,
	series_id INTEGER NOT NULL REFERENCES comic_series (id) ON DELETE CASCADE,
	-- relative to the comics folder
	file_path TEXT NOT NULL UNIQUE,
	file_size INTEGER NOT NULL,
	file_mtime INTEGER NOT NULL,
	format TEXT NOT NULL,
	title TEXT NOT NULL,
	number FLOAT,
	summary TEXT,
	writer TEXT,
	year INTEGER,
	right_to_left BOOLEAN NOT NULL DEFAULT 0,
	-- pages much taller than wide: a webtoon strip
	tall BOOLEAN NOT NULL DEFAULT 0,
	page_count INTEGER NOT NULL,
	-- JSON [[width, height], …] per page in reading order (0 when unknown)
	pages TEXT NOT NULL,
	cover_path TEXT,
	current_page INTEGER NOT NULL DEFAULT 0,
	last_read_at DATETIME,
	finished_at DATETIME,
	date_added DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
CREATE INDEX ix_comics_series_id ON comics (series_id);
CREATE INDEX ix_comics_last_read_at ON comics (last_read_at);
