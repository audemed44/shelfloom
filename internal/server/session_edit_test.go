package server

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/audemed44/shelfloom/internal/store"
)

func (s *testServer) manualBook(title string) string {
	s.t.Helper()
	var b struct {
		ID string `json:"id"`
	}
	expect(s.t, "add "+title, s.do("POST", "/api/books/manual", map[string]any{"title": title, "author": "A. Writer"}, &b), 201)
	return b.ID
}

func (s *testServer) exec(query string, args ...any) {
	s.t.Helper()
	if _, err := s.app.DB.Exec(query, args...); err != nil {
		s.t.Fatal(err)
	}
}

func (s *testServer) session(book string, start time.Time, seconds, pages int64, source, key string) int64 {
	s.t.Helper()
	res, err := s.app.DB.Exec("INSERT INTO reading_sessions (book_id, start_time, duration, pages_read, source, source_key, dismissed) VALUES (?, ?, ?, ?, ?, ?, 0)",
		book, store.T(start), seconds, pages, source, key)
	if err != nil {
		s.t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	return id
}

// koStats writes a KOReader statistics database with one book, read at start.
func koStats(t *testing.T, title string, start time.Time, seconds int64) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "statistics.sqlite3")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []string{
		"CREATE TABLE book (id INTEGER, title TEXT, authors TEXT, md5 TEXT, series TEXT, language TEXT, total_read_time INTEGER, total_read_pages INTEGER, last_open INTEGER)",
		"CREATE TABLE page_stat_data (id_book INTEGER, page INTEGER, start_time INTEGER, duration INTEGER, total_pages INTEGER)",
		fmt.Sprintf("INSERT INTO book (id, title, authors, md5) VALUES (1, '%s', 'A. Writer', 'abc')", title),
		fmt.Sprintf("INSERT INTO page_stat_data VALUES (1, 5, %d, %d, 100)", start.Unix(), seconds),
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	return path
}

func TestSessionEditsSurviveImport(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	a, b := s.manualBook("Alpha"), s.manualBook("Beta")
	start := time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC)
	path := koStats(t, "Alpha", start, 36000)
	run := func() {
		t.Helper()
		if _, err := importStatsDB(ctx, s.app.DB, path); err != nil {
			t.Fatal(err)
		}
		for _, id := range []string{a, b} {
			if _, err := dedupSessions(ctx, s.app.DB, id); err != nil {
				t.Fatal(err)
			}
		}
	}
	type row struct {
		book, start          string
		duration             int64
		dismissed, isDeleted bool
	}
	get := func(id int64) (r row) {
		t.Helper()
		var st store.Time
		if err := s.app.DB.QueryRow("SELECT book_id, start_time, duration, dismissed, deleted FROM reading_sessions WHERE id = ?", id).Scan(&r.book, &st, &r.duration, &r.dismissed, &r.isDeleted); err != nil {
			t.Fatal(err)
		}
		r.start = st.ISO()
		return r
	}
	run()
	var id int64
	if err := s.app.DB.QueryRow("SELECT id FROM reading_sessions").Scan(&id); err != nil {
		t.Fatal(err)
	}
	p := fmt.Sprintf("/api/sessions/%d", id)

	// Corrected: shorter, an hour later and in another book.
	expect(t, "edit", s.do("PATCH", p, map[string]any{"start_time": "2026-03-10T13:00:00Z", "duration": 1800, "book_id": b}, nil), 200)
	run()
	if r := get(id); r.book != b || r.start != "2026-03-10T13:00:00" || r.duration != 1800 || r.dismissed {
		t.Fatalf("import undid the edit: %+v", r)
	}
	// The same reading from the book's .sdr is still recognised.
	sdr := s.session(a, start.Add(time.Minute), 36000, 1, "sdr", "sdr:1")
	run()
	if !get(sdr).dismissed || get(id).dismissed {
		t.Fatal("the .sdr copy should be set aside, not the corrected one")
	}

	expect(t, "delete", s.do("DELETE", p, nil, nil), 204)
	expect(t, "delete again", s.do("DELETE", p, nil, nil), 404)
	expect(t, "edit deleted", s.do("PATCH", p, map[string]any{"duration": 5}, nil), 404)
	late := s.session(a, start, 36000, 1, "sdr", "sdr:2")
	run()
	if r := get(id); !r.dismissed || !r.isDeleted {
		t.Fatalf("import brought it back: %+v", r)
	}
	if !get(late).dismissed {
		t.Fatal("a late .sdr copy brought the deleted session back")
	}
	var dups []any
	expect(t, "duplicates", s.do("GET", "/api/data-mgmt/duplicate-sessions", nil, &dups), 200)
	if len(dups) != 1 { // only Alpha's .sdr copies
		t.Fatalf("duplicates %v", dups)
	}
	expect(t, "restore a duplicate", s.do("POST", fmt.Sprintf("/api/sessions/%d/restore", late), nil, nil), 404)
	expect(t, "restore", s.do("POST", p+"/restore", nil, nil), 204)
	if r := get(id); r.dismissed || r.isDeleted || r.duration != 1800 {
		t.Fatalf("restored %+v", r)
	}

	for name, body := range map[string]map[string]any{
		"zero":   {"duration": 0},
		"long":   {"duration": 90000},
		"future": {"start_time": time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)},
		"pages":  {"pages_read": -1},
	} {
		expect(t, name, s.do("PATCH", p, body, nil), 422)
	}
	expect(t, "unknown book", s.do("PATCH", p, map[string]any{"book_id": "nope"}, nil), 404)
}

func TestDuplicateOf(t *testing.T) {
	sdr, stats := pairedSession{id: 1}, pairedSession{id: 2}
	edited, deleted := sdr, sdr
	edited.edited, deleted.deleted = true, true
	gone := stats
	gone.deleted = true
	for _, c := range []struct {
		name       string
		sdr, stats pairedSession
		want       int64
	}{
		{"plain", sdr, stats, 1}, {"sdr edited", edited, stats, 2}, {"sdr deleted", deleted, stats, 2},
		{"stats deleted", sdr, gone, 1}, {"both deleted", deleted, gone, 0},
	} {
		if got := duplicateOf(c.sdr, c.stats); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
}

func TestComicSessionEdits(t *testing.T) {
	s := newTestServer(t)
	s.exec("INSERT INTO comic_sessions (id, comic_id, start_time, duration, pages_read, source_key) VALUES (1, 77, '2026-03-10 12:00:00.000000', 600, 4, 'c')")
	seconds := func() int64 {
		var o overview
		expect(t, "overview", s.do("GET", "/api/stats/overview", nil, &o), 200)
		return o.TotalSeconds
	}
	expect(t, "edit", s.do("PATCH", "/api/comic-sessions/1", map[string]any{"duration": 120}, nil), 200)
	if n := seconds(); n != 120 {
		t.Fatalf("after edit %d", n)
	}
	expect(t, "delete", s.do("DELETE", "/api/comic-sessions/1", nil, nil), 204)
	if n := seconds(); n != 0 {
		t.Fatalf("after delete %d", n)
	}
	expect(t, "restore", s.do("POST", "/api/comic-sessions/1/restore", nil, nil), 204)
	if n := seconds(); n != 120 {
		t.Fatalf("after restore %d", n)
	}
}
