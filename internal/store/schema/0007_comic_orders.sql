-- Reading orders: a named list of comics read one after another, across
-- series (Fantastic Four vol 1 and 2, then Avengers vol 1 and 2, then Secret
-- Wars). Deleting a comic drops it from the orders it was in.
CREATE TABLE comic_orders (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
CREATE TABLE comic_order_items (
	order_id INTEGER NOT NULL REFERENCES comic_orders (id) ON DELETE CASCADE,
	comic_id INTEGER NOT NULL REFERENCES comics (id) ON DELETE CASCADE,
	position INTEGER NOT NULL,
	PRIMARY KEY (order_id, comic_id)
);
CREATE INDEX ix_comic_order_items_order ON comic_order_items (order_id, position);
