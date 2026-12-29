package server

import (
	"context"
	"net/http"
	"time"

	"github.com/audemed44/shelfloom/internal/logging"
	"github.com/audemed44/shelfloom/internal/store"
)

// maxSessionSeconds is the longest session that can be entered by hand.
const maxSessionSeconds = 24 * 60 * 60

// sessionEdit is what a correction can change; nil fields stay as they are.
type sessionEdit struct {
	start    store.Time
	duration *int64
	pages    *int64
	bookID   *string
}

func readSessionEdit(r *http.Request) (sessionEdit, error) {
	var e sessionEdit
	b, err := readBody(r, false)
	if err != nil {
		return e, err
	}
	if b.Has("start_time") {
		if t, _, good := b.Datetime("start_time", true); good {
			e.start = store.T(t)
			if t.After(time.Now().Add(time.Minute)) {
				b.fail("start_time", "value_error", "A session can't start in the future")
			}
		}
	}
	if b.Has("duration") {
		e.duration = b.Int("duration", true, false)
		if e.duration != nil && (*e.duration < 1 || *e.duration > maxSessionSeconds) {
			b.fail("duration", "value_error", "A session lasts from 1 second to 24 hours")
		}
	}
	if b.Has("pages_read") {
		e.pages = b.Int("pages_read", true, false)
		if e.pages != nil && *e.pages < 0 {
			b.fail("pages_read", "greater_than_equal", "Input should be greater than or equal to 0")
		}
	}
	if b.Has("book_id") {
		e.bookID = b.Str("book_id", true, false)
	}
	return e, b.err()
}

// editSessionHandler corrects a book session: its start, length, pages or
// the book it belongs to.
func (s *Server) editSessionHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "session_id")
	if err != nil {
		return err
	}
	e, err := readSessionEdit(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	if e.bookID != nil {
		if _, err := mustGetBook(ctx, s.DB, *e.bookID); err != nil {
			return err
		}
	}
	res, err := s.DB.ExecContext(ctx, `UPDATE reading_sessions SET
			original_start = coalesce(original_start, start_time),
			original_book_id = coalesce(original_book_id, book_id),
			start_time = coalesce(?, start_time),
			duration = coalesce(?, duration),
			pages_read = coalesce(?, pages_read),
			book_id = coalesce(?, book_id),
			edited_at = ?
		WHERE id = ? AND dismissed = 0`, e.start, e.duration, e.pages, e.bookID, store.Now(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return notFound("Session not found")
	}
	logging.Audit(ctx, "session.edit", "session", id)
	out, err := scanSession(s.DB.QueryRowContext(ctx, "SELECT "+sessionColumns+" FROM reading_sessions WHERE id = ?", id))
	if err != nil {
		return err
	}
	return ok(w, out)
}

func (s *Server) editComicSessionHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "session_id")
	if err != nil {
		return err
	}
	e, err := readSessionEdit(r)
	if err != nil {
		return err
	}
	if e.bookID != nil {
		return unprocessable("A comic session can't be moved to a book")
	}
	ctx := r.Context()
	res, err := s.DB.ExecContext(ctx, `UPDATE comic_sessions SET start_time = coalesce(?, start_time),
			duration = coalesce(?, duration), pages_read = coalesce(?, pages_read), edited_at = ?
		WHERE id = ? AND deleted = 0`, e.start, e.duration, e.pages, store.Now(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return notFound("Session not found")
	}
	logging.Audit(ctx, "comic_session.edit", "session", id)
	return ok(w, map[string]string{"status": "ok"})
}

// setSessionDeleted deletes a session or brings it back. The row stays, so
// the next import knows the session and doesn't add it again.
func (s *Server) setSessionDeleted(comic, deleted bool) handlerFunc {
	table, set, name := "reading_sessions", "deleted = ?1, dismissed = ?1", "session"
	if comic {
		table, set, name = "comic_sessions", "deleted = ?1", "comic_session"
	}
	action := name + ".restore"
	if deleted {
		action = name + ".delete"
	}
	return func(w http.ResponseWriter, r *http.Request) error {
		id, err := pathInt(r, "session_id")
		if err != nil {
			return err
		}
		ctx := r.Context()
		// Only a session deleted by hand is restored here, not a duplicate.
		res, err := s.DB.ExecContext(ctx, "UPDATE "+table+" SET "+set+" WHERE id = ?2 AND deleted != ?1", deleted, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return notFound("Session not found")
		}
		logging.Audit(ctx, action, "session", id)
		return noContent(w)
	}
}

// pairedSession is a session as dedupSessions compares it.
type pairedSession struct {
	id              int64
	start           store.Time // as imported, before any correction
	source          string
	edited, deleted bool
}

// duplicateOf says which of a .sdr session and a statistics-database session
// for the same reading to set aside: the .sdr one, unless the reader
// corrected or deleted that one. 0 when neither is left to set aside.
func duplicateOf(sdr, stats pairedSession) int64 {
	switch {
	case sdr.deleted && stats.deleted:
		return 0
	case sdr.deleted, sdr.edited && !stats.edited && !stats.deleted:
		return stats.id
	}
	return sdr.id
}

func sessionsToPair(ctx context.Context, q querier, bookID string) (stats, sdr []pairedSession, err error) {
	rows, err := q.QueryContext(ctx, "SELECT id, coalesce(original_start, start_time), source, edited_at IS NOT NULL, deleted FROM reading_sessions WHERE coalesce(original_book_id, book_id) = ? AND (dismissed = 0 OR deleted = 1)", bookID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var x pairedSession
		if err := rows.Scan(&x.id, &x.start, &x.source, &x.edited, &x.deleted); err != nil {
			return nil, nil, err
		}
		if !x.start.Valid {
			continue
		}
		switch x.source {
		case "stats_db":
			stats = append(stats, x)
		case "sdr":
			sdr = append(sdr, x)
		}
	}
	return stats, sdr, rows.Err()
}
