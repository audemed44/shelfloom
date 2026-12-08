package server

import (
	"context"
	"testing"
)

// A serial whose last volume was read to the end shows up as ready with the
// chapters past it, and "next volume" builds them onto the same shelf.
func TestSerialReadyAndNextVolume(t *testing.T) {
	ts := newTestServer(t)
	ctx := context.Background()
	db := ts.app.DB
	var library, reader Shelf
	expect(t, "create shelf", ts.do("POST", "/api/shelves", map[string]any{"name": "Books", "path": ts.shelf}, &library), 201)
	expect(t, "create shelf", ts.do("POST", "/api/shelves", map[string]any{"name": "Reader", "path": t.TempDir()}, &reader), 201)
	if _, err := db.ExecContext(ctx, "INSERT INTO web_serials (id, url, source, title, author, status, total_chapters) VALUES (1, 'https://www.royalroad.com/fiction/1/x', 'royalroad', 'Serial', 'Author', 'ongoing', 5)"); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 5; i++ {
		if _, err := db.ExecContext(ctx, "INSERT INTO serial_chapters (serial_id, chapter_number, title, source_url, content, word_count, source_key, is_stubbed) VALUES (1, ?, 'Chapter', ?, '<p>Text</p>', 1000, ?, ?)", i, "https://example.com/"+itoa(int64(i)), itoa(int64(i)), i == 5); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.ExecContext(ctx, "INSERT INTO serial_volumes (id, serial_id, volume_number, chapter_start, chapter_end, is_stale) VALUES (1, 1, 1, 1, 2, 0)"); err != nil {
		t.Fatal(err)
	}
	var v Volume
	expect(t, "generate", ts.do("POST", "/api/serials/1/volumes/1/generate?shelf_id="+itoa(reader.ID), nil, &v), 200)

	type readyOut struct {
		Items []struct {
			SerialID         int64 `json:"serial_id"`
			WaitingChapters  int64 `json:"waiting_chapters"`
			WaitingWords     int64 `json:"waiting_words"`
			EstimatedMinutes int64 `json:"estimated_minutes"`
			NextStart        int64 `json:"next_start"`
			NextEnd          int64 `json:"next_end"`
		} `json:"items"`
		Builds []nextVolumeBuild `json:"builds"`
	}
	var out readyOut

	// Half read: not ready yet.
	if _, err := db.ExecContext(ctx, "INSERT INTO reading_progress (book_id, device, progress) VALUES (?, 'stats_db', 50)", *v.BookID); err != nil {
		t.Fatal(err)
	}
	expect(t, "ready", ts.do("GET", "/api/serials/ready", nil, &out), 200)
	if len(out.Items) != 0 {
		t.Fatalf("half-read serial is ready: %+v", out.Items)
	}

	// Read to 99.5%, as KOReader leaves it on the last page.
	if _, err := db.ExecContext(ctx, "UPDATE reading_progress SET progress = 99.5 WHERE book_id = ?", *v.BookID); err != nil {
		t.Fatal(err)
	}
	expect(t, "ready", ts.do("GET", "/api/serials/ready", nil, &out), 200)
	if len(out.Items) != 1 {
		t.Fatalf("ready items %+v, want one", out.Items)
	}
	it := out.Items[0]
	if it.WaitingChapters != 2 || it.NextStart != 3 || it.NextEnd != 4 || it.WaitingWords != 2000 || it.EstimatedMinutes != 8 {
		t.Fatalf("ready entry %+v, want chapters 3–4 (stubbed 5 left out), 2000 words, 8 min", it)
	}

	expect(t, "next volume", ts.do("POST", "/api/serials/1/volumes/next", nil, nil), 202)
	ts.app.bg.Wait()
	expect(t, "ready", ts.do("GET", "/api/serials/ready", nil, &out), 200)
	if len(out.Items) != 0 {
		t.Fatalf("serial still ready after its next volume: %+v", out.Items)
	}
	if len(out.Builds) != 1 || out.Builds[0].State != "done" || out.Builds[0].BookID == nil {
		t.Fatalf("builds %+v, want one done with a book", out.Builds)
	}
	nv, err := getVolume(ctx, db, 1, *out.Builds[0].VolumeID)
	if err != nil {
		t.Fatal(err)
	}
	if nv.VolumeNumber != 2 || *nv.ChapterStart != 3 || *nv.ChapterEnd != 4 {
		t.Fatalf("next volume %d covers %d–%d, want volume 2 with 3–4", nv.VolumeNumber, *nv.ChapterStart, *nv.ChapterEnd)
	}
	book, err := getBook(ctx, db, *nv.BookID)
	if err != nil || book == nil {
		t.Fatal(err)
	}
	if book.ShelfID != reader.ID {
		t.Fatalf("next volume on shelf %d, want the last volume's shelf %d", book.ShelfID, reader.ID)
	}

	// Nothing left past the new volume.
	expect(t, "next volume again", ts.do("POST", "/api/serials/1/volumes/next", nil, nil), 422)
}
