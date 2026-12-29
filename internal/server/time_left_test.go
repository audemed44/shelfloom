package server

import (
	"testing"
	"time"
)

func TestTimeLeft(t *testing.T) {
	s := newTestServer(t)
	own, fresh, first, second := s.manualBook("Own pace"), s.manualBook("Barely begun"), s.manualBook("First"), s.manualBook("Second")
	s.exec("UPDATE books SET page_count = 100")
	s.exec("UPDATE books SET page_count = 20 WHERE id IN (?, ?)", first, second)
	now := time.Now()
	// 40 of 100 pages in an hour: 90 minutes for the other 60.
	s.session(own, now.Add(-2*time.Hour), 3600, 40, "stats_db", "k1")
	s.exec("INSERT INTO reading_progress (book_id, device, progress) VALUES (?, 'stats_db', 40), (?, 'web', 50)", own, fresh)
	s.exec("INSERT INTO series (id, name, sort_order) VALUES (1, 'S', 0)")
	s.exec("INSERT INTO book_series (book_id, series_id, sequence) VALUES (?, 1, 1), (?, 1, 2)", first, second)

	var out struct {
		Daily   int64 `json:"daily_seconds"`
		Reading []struct {
			Title string `json:"title"`
			Left  int64  `json:"seconds_left"`
		} `json:"reading"`
		Short []struct {
			Title string `json:"title"`
		} `json:"short"`
	}
	expect(t, "time left", s.do("GET", "/api/stats/time-left", nil, &out), 200)
	if out.Daily != 3600/14 || len(out.Reading) != 2 || out.Reading[0].Title != "Own pace" || out.Reading[0].Left != 5400 {
		t.Fatalf("reading %+v", out)
	}
	// 50 estimated pages of 290 words at 250 words a minute.
	if out.Reading[1].Left != 3480 {
		t.Fatalf("estimate %+v", out.Reading[1])
	}
	if len(out.Short) != 1 || out.Short[0].Title != "First" {
		t.Fatalf("short %+v", out.Short)
	}
}
