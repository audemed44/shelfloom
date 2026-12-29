package server

import (
	"testing"
	"time"

	"github.com/audemed44/shelfloom/internal/store"
)

type timelineOut struct {
	Days []struct {
		Date     string `json:"date"`
		Seconds  int64  `json:"seconds"`
		Sittings []struct {
			Title    string `json:"title"`
			Seconds  int64  `json:"seconds"`
			Pages    int64  `json:"pages_read"`
			Brief    bool   `json:"brief"`
			Started  bool   `json:"started"`
			Sessions []struct {
				ID int64 `json:"id"`
			} `json:"sessions"`
		} `json:"sittings"`
		Finished []struct {
			Title string `json:"title"`
		} `json:"finished"`
	} `json:"days"`
	Next *string `json:"next_until"`
}

func TestTimeline(t *testing.T) {
	s := newTestServer(t)
	a, b := s.manualBook("Alpha"), s.manualBook("Beta 100%")
	noon := time.Date(2026, 3, 10, 12, 0, 0, 0, time.Local)
	s.session(a, noon, 600, 10, "stats_db", "k1")
	s.session(a, noon.Add(15*time.Minute), 300, 5, "stats_db", "k2") // 5 minutes later: same sitting
	s.session(a, noon.Add(3*time.Hour), 900, 9, "stats_db", "k3")
	s.session(b, noon.Add(4*time.Hour), 20, 1, "stats_db", "k4")
	s.session(b, noon.AddDate(0, 0, -3), 1200, 20, "stats_db", "k5")
	s.exec("INSERT INTO reading_progress (book_id, device, progress) VALUES (?, 'manual', 100)", a)
	s.exec("INSERT INTO comic_sessions (comic_id, start_time, duration, pages_read, source_key) VALUES (77, ?, 120, 4, 'c')", store.T(noon.Add(-time.Hour)))

	var tl timelineOut
	expect(t, "timeline", s.do("GET", "/api/stats/timeline", nil, &tl), 200)
	if len(tl.Days) != 2 || tl.Days[0].Date != "2026-03-10" || tl.Days[1].Date != "2026-03-07" || tl.Next != nil {
		t.Fatalf("days %+v", tl)
	}
	d := tl.Days[0]
	if d.Seconds != 600+300+900+20+120 || len(d.Sittings) != 4 || len(d.Finished) != 1 || d.Finished[0].Title != "Alpha" {
		t.Fatalf("day %+v", d)
	}
	if x := d.Sittings[0]; x.Title != "Beta 100%" || !x.Brief {
		t.Fatalf("newest first, brief: %+v", x)
	}
	if x := d.Sittings[2]; x.Seconds != 900 || x.Pages != 15 || len(x.Sessions) != 2 || !x.Started {
		t.Fatalf("merged sitting %+v", x)
	}
	if x := d.Sittings[3]; x.Title != "Deleted comic" {
		t.Fatalf("comic %+v", x)
	}

	expect(t, "page 1", s.do("GET", "/api/stats/timeline?limit=1", nil, &tl), 200)
	if len(tl.Days) != 1 || tl.Next == nil || *tl.Next != "2026-03-09" {
		t.Fatalf("page 1 %+v", tl)
	}
	expect(t, "page 2", s.do("GET", "/api/stats/timeline?limit=1&until="+*tl.Next, nil, &tl), 200)
	if len(tl.Days) != 1 || tl.Days[0].Date != "2026-03-07" || tl.Next != nil {
		t.Fatalf("page 2 %+v", tl)
	}
	// "%" is text, not a wildcard.
	expect(t, "search", s.do("GET", "/api/stats/timeline?q=100%25", nil, &tl), 200)
	if len(tl.Days) != 2 || len(tl.Days[0].Sittings) != 1 || len(tl.Days[0].Finished) != 0 {
		t.Fatalf("search %+v", tl)
	}
	expect(t, "bad date", s.do("GET", "/api/stats/timeline?until=nope", nil, nil), 422)
}
