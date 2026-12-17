package server

import (
	"context"
	"database/sql"
	"net/http"
	"strings"

	"github.com/audemed44/shelfloom/internal/logging"
)

// Reading orders are named lists of comics read one after another, across
// series.

type comicOrderResponse struct {
	ID            int64  `json:"id"`
	Name          string `json:"name"`
	ComicCount    int    `json:"comic_count"`
	FinishedCount int    `json:"finished_count"`
	PagesRead     int64  `json:"pages_read"`
	PageTotal     int64  `json:"page_total"`
	// Covers are the first few comics, for the card.
	Covers []*comicRow `json:"covers"`
	// Next is the first comic not finished yet, in order.
	Next *comicRow `json:"next"`
}

func newComicOrderResponse(id int64, name string, list []*comicRow) comicOrderResponse {
	r := comicOrderResponse{ID: id, Name: name, ComicCount: len(list), Covers: []*comicRow{}}
	for i, c := range list {
		if i < 3 {
			r.Covers = append(r.Covers, c)
		}
		if c.FinishedAt.Valid {
			r.FinishedCount++
			r.PagesRead += c.PageCount
		} else {
			if c.LastReadAt.Valid {
				r.PagesRead += c.CurrentPage + 1
			}
			if r.Next == nil {
				r.Next = c
			}
		}
		r.PageTotal += c.PageCount
	}
	return r
}

// comicOrderItems lists an order's comics in order.
func comicOrderItems(ctx context.Context, q querier, orderID int64) ([]*comicRow, error) {
	list, err := queryComics(ctx, q, "JOIN comic_order_items ON comic_order_items.comic_id = comics.id WHERE comic_order_items.order_id = ? ORDER BY comic_order_items.position", orderID)
	if list == nil {
		list = []*comicRow{}
	}
	return list, err
}

func (s *Server) comicOrderRow(ctx context.Context, id int64) (name string, err error) {
	err = s.DB.QueryRowContext(ctx, "SELECT name FROM comic_orders WHERE id = ?", id).Scan(&name)
	if err == sql.ErrNoRows {
		return "", notFound("Reading order not found")
	}
	return name, err
}

func (s *Server) comicOrderDetail(ctx context.Context, id int64) (map[string]any, error) {
	name, err := s.comicOrderRow(ctx, id)
	if err != nil {
		return nil, err
	}
	list, err := comicOrderItems(ctx, s.DB, id)
	if err != nil {
		return nil, err
	}
	return map[string]any{"order": newComicOrderResponse(id, name, list), "comics": list}, nil
}

func (s *Server) listComicOrdersHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	rows, err := s.DB.QueryContext(ctx, "SELECT id, name FROM comic_orders ORDER BY lower(name), id")
	if err != nil {
		return err
	}
	type named struct {
		id   int64
		name string
	}
	var orders []named
	for rows.Next() {
		var o named
		if err := rows.Scan(&o.id, &o.name); err != nil {
			rows.Close()
			return err
		}
		orders = append(orders, o)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	out := []comicOrderResponse{}
	for _, o := range orders {
		list, err := comicOrderItems(ctx, s.DB, o.id)
		if err != nil {
			return err
		}
		out = append(out, newComicOrderResponse(o.id, o.name, list))
	}
	return ok(w, out)
}

// orderBody reads {"name", "comic_ids"}; both optional on update.
func orderBody(r *http.Request, creating bool) (name *string, ids []int64, hasIDs bool, err error) {
	b, err := readBody(r, false)
	if err != nil {
		return nil, nil, false, err
	}
	name = b.Str("name", creating, false)
	hasIDs = b.Has("comic_ids")
	if hasIDs || creating {
		ids = b.IntList("comic_ids", false)
	}
	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if trimmed == "" {
			b.fail("name", "string_too_short", "String should have at least 1 character")
		}
		name = &trimmed
	}
	if err := b.err(); err != nil {
		return nil, nil, false, err
	}
	return name, ids, hasIDs, nil
}

// setOrderComics replaces an order's comics with ids, in that order. Unknown
// ids and repeats are skipped.
func setOrderComics(ctx context.Context, tx *sql.Tx, orderID int64, ids []int64) error {
	if _, err := tx.ExecContext(ctx, "DELETE FROM comic_order_items WHERE order_id = ?", orderID); err != nil {
		return err
	}
	pos := 0
	for _, id := range ids {
		res, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO comic_order_items (order_id, comic_id, position) SELECT ?, id, ? FROM comics WHERE id = ?", orderID, pos, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			pos++
		}
	}
	return nil
}

func (s *Server) createComicOrderHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	name, ids, _, err := orderBody(r, true)
	if err != nil {
		return err
	}
	var id int64
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, "INSERT INTO comic_orders (name) VALUES (?)", *name)
		if err != nil {
			return err
		}
		if id, err = res.LastInsertId(); err != nil {
			return err
		}
		return setOrderComics(ctx, tx, id, ids)
	})
	if err != nil {
		return err
	}
	logging.Audit(ctx, "comic_order.create", "order_id", id)
	d, err := s.comicOrderDetail(ctx, id)
	if err != nil {
		return err
	}
	return created(w, d)
}

func (s *Server) getComicOrderHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "order_id")
	if err != nil {
		return err
	}
	d, err := s.comicOrderDetail(r.Context(), id)
	if err != nil {
		return err
	}
	return ok(w, d)
}

func (s *Server) updateComicOrderHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id, err := pathInt(r, "order_id")
	if err != nil {
		return err
	}
	name, ids, hasIDs, err := orderBody(r, false)
	if err != nil {
		return err
	}
	if _, err := s.comicOrderRow(ctx, id); err != nil {
		return err
	}
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		if name != nil {
			if _, err := tx.ExecContext(ctx, "UPDATE comic_orders SET name = ? WHERE id = ?", *name, id); err != nil {
				return err
			}
		}
		if hasIDs {
			return setOrderComics(ctx, tx, id, ids)
		}
		return nil
	})
	if err != nil {
		return err
	}
	logging.Audit(ctx, "comic_order.update", "order_id", id)
	d, err := s.comicOrderDetail(ctx, id)
	if err != nil {
		return err
	}
	return ok(w, d)
}

func (s *Server) deleteComicOrderHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id, err := pathInt(r, "order_id")
	if err != nil {
		return err
	}
	if _, err := s.comicOrderRow(ctx, id); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(ctx, "DELETE FROM comic_orders WHERE id = ?", id); err != nil {
		return err
	}
	logging.Audit(ctx, "comic_order.delete", "order_id", id)
	return noContent(w)
}

// orderNeighbours finds the comics before and after comicID in an order, and
// the order's name; ok is false when the comic isn't in the order.
func (s *Server) orderNeighbours(ctx context.Context, orderID, comicID int64) (name string, prev, next *comicRow, found bool, err error) {
	name, err = s.comicOrderRow(ctx, orderID)
	if err != nil {
		return "", nil, nil, false, nil // an unknown order just isn't followed
	}
	list, err := comicOrderItems(ctx, s.DB, orderID)
	if err != nil {
		return "", nil, nil, false, err
	}
	for i, c := range list {
		if c.ID != comicID {
			continue
		}
		if i > 0 {
			prev = list[i-1]
		}
		if i+1 < len(list) {
			next = list[i+1]
		}
		return name, prev, next, true, nil
	}
	return "", nil, nil, false, nil
}
