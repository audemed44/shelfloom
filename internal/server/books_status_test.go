package server

import (
	"context"
	"testing"
)

// A volume left at 99.x% counts as finished everywhere: not in "reading",
// in "completed".
func TestNearlyFinishedBookIsCompleted(t *testing.T) {
	ts := newTestServer(t)
	ctx := context.Background()
	db := ts.app.DB
	var shelf Shelf
	expect(t, "create shelf", ts.do("POST", "/api/shelves", map[string]any{"name": "Books", "path": ts.shelf}, &shelf), 201)
	for _, b := range []struct {
		id       string
		progress float64
	}{{"a", 99.76}, {"b", 40}} {
		if _, err := db.ExecContext(ctx, "INSERT INTO books (id, title, format, file_path, shelf_id) VALUES (?, ?, 'epub', ?, ?)", b.id, "Book "+b.id, b.id+".epub", shelf.ID); err != nil {
			t.Fatal(err)
		}
		if _, err := db.ExecContext(ctx, "INSERT INTO reading_progress (book_id, device, progress) VALUES (?, 'sdr', ?)", b.id, b.progress); err != nil {
			t.Fatal(err)
		}
	}
	var list struct {
		Items []struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"items"`
	}
	expect(t, "reading", ts.do("GET", "/api/books?status=reading", nil, &list), 200)
	if len(list.Items) != 1 || list.Items[0].ID != "b" {
		t.Fatalf("reading %+v, want only b", list.Items)
	}
	expect(t, "completed", ts.do("GET", "/api/books?status=completed", nil, &list), 200)
	if len(list.Items) != 1 || list.Items[0].ID != "a" || list.Items[0].Status != "completed" {
		t.Fatalf("completed %+v, want a", list.Items)
	}
}
