package server

import (
	"context"
	"database/sql"
	"math"
	"net/http"
	"sort"
	"time"

	"github.com/audemed44/shelfloom/internal/store"
)

// Time left in books. Two page scales are in use: a book opened in KOReader
// has the page count of that device, any other book an estimate from the
// length of its file. Each needs its own reading speed.

const (
	// wordsPerEstimatedPage is roughly what an estimated page holds, measured
	// on web serial volumes, whose word counts are known.
	wordsPerEstimatedPage = 290
	// A book's own speed is used once this much of it has been read.
	ownPaceSeconds = 15 * 60
	ownPacePages   = 20
	// defaultKOPagesPerHour is used until there is an hour of KOReader reading.
	defaultKOPagesPerHour = 90.0
	// paceDays is how far back "how much do I read a day" looks.
	paceDays = 14
	// shortBookSeconds limits the unread books offered as a quick read.
	shortBookSeconds = 2 * 60 * 60
)

type timeLeftBook struct {
	BookID      string  `json:"book_id"`
	Title       string  `json:"title"`
	Author      *string `json:"author"`
	CoverPath   *string `json:"cover_path"`
	Readable    bool    `json:"readable"` // opens in the web reader
	Progress    float64 `json:"progress"`
	SecondsLeft int64   `json:"seconds_left"`
	LastRead    *string `json:"last_read"`
	pages       int64   // whole book
	seconds     int64   // read so far
	pagesRead   int64   // read so far
	koPages     bool    // the page count is KOReader's
}

// readingPace is how fast books are read when a book has no pace of its own.
type readingPace struct {
	koPagesPerHour float64
	wordsPerMinute int64
	dailySeconds   int64 // average over the last paceDays, 0 when not reading
}

func loadPace(ctx context.Context, q querier) (readingPace, error) {
	p := readingPace{koPagesPerHour: defaultKOPagesPerHour}
	var err error
	if p.wordsPerMinute, err = readingWordsPerMinute(ctx, q); err != nil {
		return p, err
	}
	var pages, secs int64
	if err := q.QueryRowContext(ctx, "SELECT coalesce(sum(pages_read), 0), coalesce(sum(duration), 0) FROM reading_sessions WHERE dismissed = 0 AND source = 'stats_db' AND pages_read > 0 AND duration > 0 AND start_time >= ?",
		store.T(time.Now().AddDate(-1, 0, 0))).Scan(&pages, &secs); err != nil {
		return p, err
	}
	if secs >= 3600 {
		p.koPagesPerHour = float64(pages) / float64(secs) * 3600
	}
	from, _ := localDayBounds(today().addDays(1-paceDays), today())
	err = q.QueryRowContext(ctx, "SELECT coalesce(sum(duration), 0) / ? FROM reading_sessions WHERE dismissed = 0 AND start_time >= ?", paceDays, from).Scan(&p.dailySeconds)
	return p, err
}

// secondsLeft estimates the time to finish a book, 0 when there is nothing
// to go by.
func (b *timeLeftBook) secondsLeft(p readingPace) int64 {
	if b.pages <= 0 {
		return 0
	}
	left := float64(b.pages) * (1 - b.Progress/100)
	var perSecond float64
	switch {
	case b.seconds >= ownPaceSeconds && b.pagesRead >= ownPacePages:
		perSecond = float64(b.pagesRead) / float64(b.seconds)
	case b.koPages:
		perSecond = p.koPagesPerHour / 3600
	default:
		perSecond = float64(p.wordsPerMinute) / 60 / wordsPerEstimatedPage
	}
	return int64(math.Ceil(left / perSecond))
}

func loadTimeLeftBooks(ctx context.Context, q querier, where string, args ...any) ([]*timeLeftBook, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT id, title, author, cover_path, format = 'epub' AND file_path NOT LIKE 'manual://%', coalesce(page_count, 0),
			coalesce(progress, 0), ko, secs, pages, last
		FROM (
			SELECT b.*,
				(SELECT max(p.progress) FROM reading_progress p WHERE p.book_id = b.id) AS progress,
				EXISTS (SELECT 1 FROM reading_progress p WHERE p.book_id = b.id AND p.device = 'stats_db') AS ko,
				(SELECT coalesce(sum(s.duration), 0) FROM reading_sessions s WHERE s.book_id = b.id AND s.dismissed = 0 AND s.pages_read > 0) AS secs,
				(SELECT coalesce(sum(s.pages_read), 0) FROM reading_sessions s WHERE s.book_id = b.id AND s.dismissed = 0 AND s.duration > 0) AS pages,
				(SELECT max(s.start_time) FROM reading_sessions s WHERE s.book_id = b.id AND s.dismissed = 0) AS last
			FROM books b WHERE coalesce(b.reading_state, '') != 'dnf'
		) x WHERE `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*timeLeftBook
	for rows.Next() {
		var b timeLeftBook
		var last store.Time
		var readable sql.NullBool
		if err := rows.Scan(&b.BookID, &b.Title, &b.Author, &b.CoverPath, &readable, &b.pages, &b.Progress, &b.koPages, &b.seconds, &b.pagesRead, &last); err != nil {
			return nil, err
		}
		b.Readable = readable.Bool
		if last.Valid {
			b.LastRead = ptr(last.ISO())
		}
		out = append(out, &b)
	}
	return out, rows.Err()
}

// timeLeftHandler lists the books in progress with the time left in each,
// and short unread books that fit in a sitting. An unread book of a series
// is only offered when the ones before it have been read.
func (s *Server) timeLeftHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	pace, err := loadPace(ctx, s.DB)
	if err != nil {
		return err
	}
	reading, err := loadTimeLeftBooks(ctx, s.DB, "progress > 0 AND progress < ? ORDER BY last DESC NULLS LAST, id", finishedProgress)
	if err != nil {
		return err
	}
	current := []*timeLeftBook{}
	for _, b := range reading {
		if b.SecondsLeft = b.secondsLeft(pace); b.SecondsLeft > 0 {
			current = append(current, b)
		}
	}
	unread, err := loadTimeLeftBooks(ctx, s.DB, `coalesce(progress, 0) = 0 AND secs = 0 AND NOT EXISTS (
		SELECT 1 FROM book_series mine
		JOIN book_series before ON before.series_id = mine.series_id AND before.sequence < mine.sequence
		WHERE mine.book_id = x.id
			AND coalesce((SELECT max(p.progress) FROM reading_progress p WHERE p.book_id = before.book_id), 0) < ?)`, finishedProgress)
	if err != nil {
		return err
	}
	short := []*timeLeftBook{}
	for _, b := range unread {
		b.SecondsLeft = b.secondsLeft(pace)
		if b.SecondsLeft == 0 || b.SecondsLeft > shortBookSeconds {
			continue
		}
		short = append(short, b)
	}
	sort.Slice(short, func(i, j int) bool {
		if short[i].SecondsLeft != short[j].SecondsLeft {
			return short[i].SecondsLeft > short[j].SecondsLeft
		}
		return short[i].BookID < short[j].BookID
	})
	return ok(w, map[string]any{"daily_seconds": pace.dailySeconds, "reading": current, "short": short})
}
