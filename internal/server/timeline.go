package server

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/audemed44/shelfloom/internal/store"
)

const (
	// Sessions with the same book this close together are one sitting.
	sittingGap = 10 * time.Minute
	// Sittings shorter than this are a book opened and closed again.
	briefSeconds = 60
)

type timelineSession struct {
	ID        int64      `json:"id"`
	StartTime store.Time `json:"start_time"`
	Duration  int64      `json:"duration"`
	PagesRead *int64     `json:"pages_read"`
	Source    string     `json:"source"`
	Edited    bool       `json:"edited"`
}

// timelineSitting is one stretch with one book or comic.
type timelineSitting struct {
	BookID        *string           `json:"book_id"`
	ComicID       *int64            `json:"comic_id"`
	ComicSeriesID *int64            `json:"comic_series_id"`
	Title         string            `json:"title"`
	Author        *string           `json:"author"`
	CoverPath     *string           `json:"cover_path"`
	StartTime     store.Time        `json:"start_time"`
	Seconds       int64             `json:"seconds"`
	PagesRead     int64             `json:"pages_read"`
	Brief         bool              `json:"brief"`
	Started       bool              `json:"started"` // the first time this book was read
	Sessions      []timelineSession `json:"sessions"`
	end           time.Time
}

type timelineFinished struct {
	BookID    string  `json:"book_id"`
	Title     string  `json:"title"`
	Author    *string `json:"author"`
	CoverPath *string `json:"cover_path"`
}

type timelineDay struct {
	Date     string             `json:"date"`
	Seconds  int64              `json:"seconds"`
	Sittings []*timelineSitting `json:"sittings"`
	Finished []timelineFinished `json:"finished"`
}

// likeText is a LIKE pattern matching text anywhere, with its wildcards
// taken literally (ESCAPE '\').
func likeText(text string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(text) + "%"
}

// timelineSource lists book and comic sessions alike. The comic of a session
// may be gone; its time still counts.
const timelineSource = `(
	SELECT s.id AS id, s.book_id AS book_id, NULL AS comic_id, NULL AS series_id, b.title AS title, b.author AS author, b.cover_path AS cover_path,
		s.start_time AS start_time, s.duration AS duration, s.pages_read AS pages_read, s.source AS source, s.edited_at IS NOT NULL AS edited
	FROM reading_sessions s JOIN books b ON b.id = s.book_id
	WHERE s.dismissed = 0 AND s.start_time IS NOT NULL AND s.duration > 0
	UNION ALL
	SELECT s.id, NULL, s.comic_id, c.series_id, coalesce(c.title, 'Deleted comic'), cs.name, NULL,
		s.start_time, s.duration, s.pages_read, 'comic', s.edited_at IS NOT NULL
	FROM comic_sessions s LEFT JOIN comics c ON c.id = s.comic_id LEFT JOIN comic_series cs ON cs.id = c.series_id
	WHERE s.deleted = 0 AND s.duration > 0
) AS t`

// timelineHandler lists the days with reading, newest first: "until" is the
// last day wanted, "limit" how many days, "q" part of a title or author.
// next_until is where the following page starts, or null.
func (s *Server) timelineHandler(w http.ResponseWriter, r *http.Request) error {
	q := newQuery(r)
	limit := int(q.IntRange("limit", 14, 1, 60))
	until := today().addDays(1) // a clock slightly ahead still shows
	if v := q.Str("until"); v != nil {
		d, good := parseDate(*v)
		if !good {
			q.fail("until", "date_from_datetime_parsing", "Input should be a valid date", *v)
		}
		until = d
	}
	search := strings.TrimSpace(deref(q.Str("q")))
	if err := q.err(); err != nil {
		return err
	}
	ctx := r.Context()

	finished, err := finishedByDay(ctx, s.DB, search)
	if err != nil {
		return err
	}
	where, args := "1 = 1", []any{}
	if search != "" {
		where = `(t.title LIKE ? ESCAPE '\' OR t.author LIKE ? ESCAPE '\')`
		args = append(args, likeText(search), likeText(search))
	}
	days, more, err := s.timelineDays(ctx, where, args, finished, until, limit)
	if err != nil {
		return err
	}
	out := make([]*timelineDay, len(days))
	byDate := map[string]*timelineDay{}
	for i, d := range days {
		out[i] = &timelineDay{Date: d, Sittings: []*timelineSitting{}, Finished: finished[d]}
		if out[i].Finished == nil {
			out[i].Finished = []timelineFinished{}
		}
		byDate[d] = out[i]
	}
	var next *string
	if len(days) > 0 {
		first, _ := parseDate(days[len(days)-1])
		last, _ := parseDate(days[0])
		if more {
			next = ptr(first.addDays(-1).iso())
		}
		if err := s.fillTimeline(ctx, byDate, where, args, first, last); err != nil {
			return err
		}
	}
	return ok(w, map[string]any{"days": out, "next_until": next})
}

// timelineDays picks the latest days up to until that have reading or a
// finished book, and says whether there are older ones.
func (s *Server) timelineDays(ctx context.Context, where string, args []any, finished map[string][]timelineFinished, until date, limit int) ([]string, bool, error) {
	_, end := localDayBounds(until, until)
	rows, err := s.DB.QueryContext(ctx, "SELECT DISTINCT date(t.start_time, 'localtime') AS day FROM "+timelineSource+" WHERE "+where+" AND t.start_time <= ? ORDER BY day DESC LIMIT ?",
		append(append([]any{}, args...), end, limit+1)...)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	set := map[string]bool{}
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			return nil, false, err
		}
		set[d] = true
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	for d := range finished {
		if d <= until.iso() {
			set[d] = true
		}
	}
	days := make([]string, 0, len(set))
	for d := range set {
		days = append(days, d)
	}
	sort.Sort(sort.Reverse(sort.StringSlice(days)))
	if len(days) > limit {
		return days[:limit], true, nil
	}
	return days, false, nil
}

// finishedByDay groups the finished books by the local day they were done.
func finishedByDay(ctx context.Context, q querier, search string) (map[string][]timelineFinished, error) {
	completed, err := booksCompleted(ctx, q, store.Time{}, store.Time{})
	if err != nil {
		return nil, err
	}
	search = strings.ToLower(search)
	out := map[string][]timelineFinished{}
	for _, c := range completed {
		if !c.CompletedAt.Valid {
			continue
		}
		if search != "" && !strings.Contains(strings.ToLower(c.Title), search) && !strings.Contains(strings.ToLower(deref(c.Author)), search) {
			continue
		}
		d := dateOf(c.CompletedAt).iso()
		out[d] = append(out[d], timelineFinished{BookID: c.BookID, Title: c.Title, Author: c.Author, CoverPath: c.CoverPath})
	}
	return out, nil
}

// fillTimeline adds the sittings to their days, newest first.
func (s *Server) fillTimeline(ctx context.Context, days map[string]*timelineDay, where string, args []any, first, last date) error {
	lo, hi := localDayBounds(first, last)
	rows, err := s.DB.QueryContext(ctx, "SELECT t.id, t.book_id, t.comic_id, t.series_id, t.title, t.author, t.cover_path, t.start_time, t.duration, t.pages_read, t.source, t.edited, "+
		"(SELECT min(f.start_time) FROM reading_sessions f WHERE f.book_id = t.book_id AND f.dismissed = 0 AND f.duration >= ?) "+
		"FROM "+timelineSource+" WHERE "+where+" AND t.start_time >= ? AND t.start_time <= ? ORDER BY t.start_time, t.id",
		append(append([]any{briefSeconds}, args...), lo, hi)...)
	if err != nil {
		return err
	}
	defer rows.Close()
	open := map[string]*timelineSitting{} // the latest sitting per day and item
	for rows.Next() {
		var x timelineSession
		var t timelineSitting
		var firstRead store.Time
		if err := rows.Scan(&x.ID, &t.BookID, &t.ComicID, &t.ComicSeriesID, &t.Title, &t.Author, &t.CoverPath,
			&x.StartTime, &x.Duration, &x.PagesRead, &x.Source, &x.Edited, &firstRead); err != nil {
			return err
		}
		day := days[dateOf(x.StartTime.Local()).iso()]
		if day == nil {
			continue
		}
		key := day.Date + "|" + deref(t.BookID)
		if t.ComicID != nil {
			key = day.Date + "|comic|" + strconv.FormatInt(*t.ComicID, 10)
		}
		end := x.StartTime.Add(time.Duration(x.Duration) * time.Second)
		started := firstRead.Valid && firstRead.Equal(x.StartTime.Time)
		sit := open[key]
		if sit == nil || x.StartTime.Sub(sit.end) >= sittingGap {
			sit = &t
			sit.StartTime = x.StartTime
			sit.end = end
			open[key] = sit
			day.Sittings = append(day.Sittings, sit)
		}
		sit.Sessions = append(sit.Sessions, x)
		sit.Seconds += x.Duration
		sit.PagesRead += deref(x.PagesRead)
		sit.Started = sit.Started || started
		if end.After(sit.end) {
			sit.end = end
		}
		day.Seconds += x.Duration
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, d := range days {
		for _, sit := range d.Sittings {
			sit.Brief = sit.Seconds < briefSeconds
		}
		sort.SliceStable(d.Sittings, func(i, j int) bool {
			return d.Sittings[i].StartTime.After(d.Sittings[j].StartTime.Time)
		})
	}
	return nil
}
