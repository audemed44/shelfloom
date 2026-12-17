package server

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"
)

type orderJSON struct {
	Order struct {
		ID            int64  `json:"id"`
		Name          string `json:"name"`
		ComicCount    int    `json:"comic_count"`
		FinishedCount int    `json:"finished_count"`
		Next          *struct {
			ID int64 `json:"id"`
		} `json:"next"`
	} `json:"order"`
	Comics []comicJSON `json:"comics"`
}

func TestComicReadingOrders(t *testing.T) {
	s := newTestServer(t)
	dir := s.comicsDir()
	makeCBZ(t, filepath.Join(dir, "Fantastic Four", "Fantastic Four v01.cbz"), 3, 10, 15, "")
	makeCBZ(t, filepath.Join(dir, "Avengers", "Avengers v01.cbz"), 3, 10, 15, "")
	makeCBZ(t, filepath.Join(dir, "Secret Wars", "Secret Wars v01.cbz"), 3, 10, 15, "")
	if _, err := s.app.scanComics(context.Background()); err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for _, name := range []string{"Fantastic Four", "Avengers", "Secret Wars"} {
		var id int64
		if err := s.app.DB.QueryRow("SELECT comics.id FROM comics JOIN comic_series ON comic_series.id = comics.series_id WHERE comic_series.name = ?", name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids[name] = id
	}
	ff, av, sw := ids["Fantastic Four"], ids["Avengers"], ids["Secret Wars"]

	expect(t, "blank name", s.do("POST", "/api/comic-orders", map[string]any{"name": "  "}, nil), 422)
	var o orderJSON
	// Unknown ids and repeats are skipped; the order across series is kept.
	expect(t, "create", s.do("POST", "/api/comic-orders", map[string]any{"name": "Hickman", "comic_ids": []int64{ff, av, 999, ff, sw}}, &o), 201)
	if o.Order.Name != "Hickman" || len(o.Comics) != 3 || o.Comics[0].ID != ff || o.Comics[1].ID != av || o.Comics[2].ID != sw {
		t.Fatalf("%+v", o)
	}
	id := o.Order.ID
	if o.Order.Next == nil || o.Order.Next.ID != ff {
		t.Fatalf("next %+v", o.Order.Next)
	}

	// Reading the first moves "next" along the order.
	expect(t, "finish", s.do("POST", fmt.Sprintf("/api/comics/%d/read", ff), nil, nil), 204)
	expect(t, "get", s.do("GET", fmt.Sprintf("/api/comic-orders/%d", id), nil, &o), 200)
	if o.Order.FinishedCount != 1 || o.Order.Next == nil || o.Order.Next.ID != av {
		t.Fatalf("%+v", o.Order)
	}

	// The reader follows the order when opened from it.
	var d struct {
		Prev *struct {
			ID int64 `json:"id"`
		} `json:"prev"`
		Next *struct {
			ID int64 `json:"id"`
		} `json:"next"`
		Order *struct {
			ID int64 `json:"id"`
		} `json:"order"`
	}
	expect(t, "reader", s.do("GET", fmt.Sprintf("/api/comics/%d?order=%d", av, id), nil, &d), 200)
	if d.Prev == nil || d.Prev.ID != ff || d.Next == nil || d.Next.ID != sw || d.Order == nil || d.Order.ID != id {
		t.Fatalf("%+v", d)
	}
	d.Order = nil
	expect(t, "reader without order", s.do("GET", fmt.Sprintf("/api/comics/%d", av), nil, &d), 200)
	if d.Order != nil || d.Next != nil {
		t.Fatalf("%+v", d)
	}

	// Reorder, rename, and drop a comic by saving the list again.
	expect(t, "update", s.do("PATCH", fmt.Sprintf("/api/comic-orders/%d", id), map[string]any{"name": "Hickman saga", "comic_ids": []int64{sw, ff}}, &o), 200)
	if o.Order.Name != "Hickman saga" || len(o.Comics) != 2 || o.Comics[0].ID != sw {
		t.Fatalf("%+v", o)
	}
	expect(t, "rename only", s.do("PATCH", fmt.Sprintf("/api/comic-orders/%d", id), map[string]any{"name": "Saga"}, &o), 200)
	if len(o.Comics) != 2 {
		t.Fatalf("%+v", o)
	}
	var list []struct {
		ID         int64 `json:"id"`
		ComicCount int   `json:"comic_count"`
	}
	expect(t, "list", s.do("GET", "/api/comic-orders", nil, &list), 200)
	if len(list) != 1 || list[0].ComicCount != 2 {
		t.Fatalf("%+v", list)
	}

	// Deleting a comic drops it from the order.
	expect(t, "delete comic", s.do("DELETE", fmt.Sprintf("/api/comics/%d", sw), nil, nil), 204)
	expect(t, "after delete", s.do("GET", fmt.Sprintf("/api/comic-orders/%d", id), nil, &o), 200)
	if len(o.Comics) != 1 {
		t.Fatalf("%+v", o)
	}

	expect(t, "delete order", s.do("DELETE", fmt.Sprintf("/api/comic-orders/%d", id), nil, nil), 204)
	expect(t, "gone", s.do("GET", fmt.Sprintf("/api/comic-orders/%d", id), nil, nil), 404)
	expect(t, "comic stays", s.do("GET", fmt.Sprintf("/api/comics/%d", ff), nil, nil), 200)
}

func TestRecentSessionsIncludeComics(t *testing.T) {
	s := newTestServer(t)
	makeCBZ(t, filepath.Join(s.comicsDir(), "Saga", "Saga 001.cbz"), 3, 10, 15, "")
	if _, err := s.app.scanComics(context.Background()); err != nil {
		t.Fatal(err)
	}
	var id int64
	s.app.DB.QueryRow("SELECT id FROM comics").Scan(&id)
	path := fmt.Sprintf("/api/comics/%d/session", id)
	day := today()
	expect(t, "short", s.do("PUT", path, map[string]any{"start_time": day.iso() + "T10:00:00", "duration": 30}, nil), 200)
	expect(t, "long", s.do("PUT", path, map[string]any{"start_time": day.iso() + "T12:00:00", "duration": 600, "pages_read": 8}, nil), 200)
	var rec []struct {
		BookID  *string `json:"book_id"`
		ComicID *int64  `json:"comic_id"`
		Title   string  `json:"title"`
		Author  *string `json:"author"`
		Pages   *int64  `json:"pages_read"`
	}
	expect(t, "recent", s.do("GET", "/api/stats/recent-sessions", nil, &rec), 200)
	if len(rec) != 1 || rec[0].BookID != nil || rec[0].ComicID == nil || *rec[0].ComicID != id || rec[0].Author == nil || *rec[0].Author != "Saga" {
		t.Fatalf("%+v", rec)
	}
}
