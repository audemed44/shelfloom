package server

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
)

// readingActivity stands in for reading_sessions in the stats that measure
// time: book sessions plus comic sessions, under the same name so the
// existing columns and filters apply. Comic pages count as 0 here, so pages
// read and pages per hour stay about books.
const readingActivity = "(SELECT id, start_time, duration, pages_read, dismissed FROM reading_sessions " +
	"UNION ALL SELECT -id, start_time, duration, 0, 0 FROM comic_sessions WHERE deleted = 0) AS reading_sessions"

// comicSessionHandler records time read in a comic, like a book's web
// session: the reader sends the same sitting again as it grows.
func (s *Server) comicSessionHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	b, err := readBody(r, false)
	if err != nil {
		return err
	}
	start, _, _ := b.Datetime("start_time", true)
	duration := b.Int("duration", true, false)
	pages := b.Int("pages_read", false, true)
	if duration != nil && *duration < 0 {
		b.errs = append(b.errs, validationIssue{Type: "greater_than_equal", Loc: []any{"body", "duration"}, Msg: "Input should be greater than or equal to 0", Input: *duration})
	}
	if pages != nil && *pages < 0 {
		b.errs = append(b.errs, validationIssue{Type: "greater_than_equal", Loc: []any{"body", "pages_read"}, Msg: "Input should be greater than or equal to 0", Input: *pages})
	}
	if err := b.err(); err != nil {
		return err
	}
	var n int64
	if pages != nil {
		n = *pages
	}
	wall := wallTime(start, b, "start_time")
	key := fmt.Sprintf("comic:%d:%d", c.ID, wall.Time.Unix())
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		var id int64
		err := tx.QueryRowContext(ctx, "SELECT id FROM comic_sessions WHERE source_key = ?", key).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			_, err = tx.ExecContext(ctx, "INSERT INTO comic_sessions (comic_id, start_time, duration, pages_read, source_key) VALUES (?, ?, ?, ?, ?)",
				c.ID, wall, *duration, n, key)
			return err
		}
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "UPDATE comic_sessions SET duration = ?, pages_read = ? WHERE id = ? AND edited_at IS NULL", *duration, n, id)
		return err
	})
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"start_time": wall, "duration": *duration, "pages_read": n})
}

// comicStatsHandler sums comic reading in the stats range (from/to, like
// the other stats).
func (s *Server) comicStatsHandler(w http.ResponseWriter, r *http.Request) error {
	from, to, err := s.statsRange(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	where, args := "deleted = 0", []any{}
	if from.Valid {
		where += " AND start_time >= ?"
		args = append(args, from)
	}
	if to.Valid {
		where += " AND start_time <= ?"
		args = append(args, to)
	}
	var out struct {
		Seconds  int64 `json:"total_reading_time_seconds"`
		Pages    int64 `json:"pages_read"`
		Sessions int64 `json:"sessions"`
		Days     int64 `json:"reading_days"`
		Comics   int64 `json:"comics_read"`
		Finished int64 `json:"comics_finished"`
	}
	if err := s.DB.QueryRowContext(ctx, "SELECT coalesce(sum(duration), 0), coalesce(sum(pages_read), 0), count(*), "+
		"count(DISTINCT CASE WHEN duration > 0 THEN date(start_time, 'localtime') END), count(DISTINCT comic_id) FROM comic_sessions WHERE "+where, args...).
		Scan(&out.Seconds, &out.Pages, &out.Sessions, &out.Days, &out.Comics); err != nil {
		return err
	}
	fwhere, fargs := "finished_at IS NOT NULL", []any{}
	if from.Valid {
		fwhere += " AND finished_at >= ?"
		fargs = append(fargs, from)
	}
	if to.Valid {
		fwhere += " AND finished_at <= ?"
		fargs = append(fargs, to)
	}
	if err := s.DB.QueryRowContext(ctx, "SELECT count(*) FROM comics WHERE "+fwhere, fargs...).Scan(&out.Finished); err != nil {
		return err
	}
	return ok(w, out)
}
