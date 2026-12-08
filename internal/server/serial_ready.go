package server

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/audemed44/shelfloom/internal/logging"
	"github.com/audemed44/shelfloom/internal/store"
)

// "Ready to read": serials whose latest volume has been read to the end and
// that have new chapters past it, so the next volume is worth building.

const (
	// defaultWordsPerMinute is the reading speed used until there are
	// finished volumes to measure it from.
	defaultWordsPerMinute = 250
	nextBuildRetention    = 10 * time.Minute
)

// nextVolumeBuild is a running or finished "make next volume" job.
type nextVolumeBuild struct {
	SerialID     int64     `json:"serial_id"`
	Title        *string   `json:"title"`
	CoverPath    *string   `json:"cover_path"`
	State        string    `json:"state"` // running | done | error
	Error        *string   `json:"error"`
	VolumeID     *int64    `json:"volume_id"`
	VolumeNumber *int64    `json:"volume_number"`
	BookID       *string   `json:"book_id"`
	ChapterStart int64     `json:"chapter_start"`
	ChapterEnd   int64     `json:"chapter_end"`
	finishedAt   time.Time // zero while running
}

type nextVolumeBuilds struct {
	mu   sync.Mutex
	jobs map[int64]*nextVolumeBuild
}

// list returns the builds still worth showing, dropping old finished ones.
func (n *nextVolumeBuilds) list() []nextVolumeBuild {
	n.mu.Lock()
	defer n.mu.Unlock()
	out := []nextVolumeBuild{}
	for id, j := range n.jobs {
		if !j.finishedAt.IsZero() && time.Since(j.finishedAt) > nextBuildRetention {
			delete(n.jobs, id)
			continue
		}
		out = append(out, *j)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].SerialID < out[j].SerialID })
	return out
}

type readyVolume struct {
	ID           int64      `json:"id"`
	VolumeNumber int64      `json:"volume_number"`
	Name         *string    `json:"name"`
	BookID       string     `json:"book_id"`
	ChapterEnd   int64      `json:"chapter_end"`
	Progress     *float64   `json:"progress"`
	LastReadAt   store.Time `json:"last_read_at"`
	shelfID      int64
	readingState *string
}

type readyEntry struct {
	SerialID          int64       `json:"serial_id"`
	Title             *string     `json:"title"`
	Author            *string     `json:"author"`
	CoverPath         *string     `json:"cover_path"`
	Status            string      `json:"status"`
	LastVolume        readyVolume `json:"last_volume"`
	Finished          bool        `json:"finished"`
	WaitingChapters   int64       `json:"waiting_chapters"`
	FetchedChapters   int64       `json:"fetched_chapters"`
	WaitingWords      int64       `json:"waiting_words"`
	EstimatedMinutes  int64       `json:"estimated_minutes"`
	NextStart         int64       `json:"next_start"`
	NextEnd           int64       `json:"next_end"`
	LatestChapterDate store.Time  `json:"latest_chapter_date"`
	// PlannedVolumeID is a configured volume, not built yet, that starts
	// right after the last one; it's built instead of adding a new one.
	PlannedVolumeID *int64 `json:"planned_volume_id"`
}

// serialReadiness works out, for each serial that isn't paused and has a
// built volume, what is waiting past its last volume. It returns every such
// serial with chapters waiting, finished or not; callers filter.
func serialReadiness(ctx context.Context, q querier, serialID *int64) ([]*readyEntry, error) {
	filter, args := "", []any{}
	if serialID != nil {
		filter, args = " AND w.id = ?", []any{*serialID}
	} else {
		filter = " AND w.status != 'paused'"
	}
	entries := map[int64]*readyEntry{}
	rows, err := q.QueryContext(ctx, `
		SELECT w.id, w.title, w.author, w.cover_path, w.status,
			v.id, v.volume_number, v.name, v.book_id, v.chapter_end, b.shelf_id, b.reading_state,
			(SELECT max(p.progress) FROM reading_progress p WHERE p.book_id = b.id),
			(SELECT max(s.start_time) FROM reading_sessions s WHERE s.book_id = b.id AND s.dismissed = 0)
		FROM web_serials w
		JOIN serial_volumes v ON v.serial_id = w.id
		JOIN books b ON b.id = v.book_id
		WHERE v.chapter_end IS NOT NULL`+filter+`
		ORDER BY w.id, v.chapter_end, v.volume_number`, args...)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var e readyEntry
		var v readyVolume
		if err := rows.Scan(&e.SerialID, &e.Title, &e.Author, &e.CoverPath, &e.Status,
			&v.ID, &v.VolumeNumber, &v.Name, &v.BookID, &v.ChapterEnd, &v.shelfID, &v.readingState,
			&v.Progress, &v.LastReadAt); err != nil {
			rows.Close()
			return nil, err
		}
		// Rows come in chapter order, so the last one per serial wins.
		e.LastVolume = v
		entries[e.SerialID] = &e
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := []*readyEntry{}
	for _, e := range entries {
		st := computeStatus(e.LastVolume.Progress, e.LastVolume.readingState)
		if st == "dnf" {
			continue
		}
		e.Finished = st == "completed"
		e.NextStart = e.LastVolume.ChapterEnd + 1
		var avg sql.NullFloat64
		var knownWords, unknown sql.NullInt64
		var maxNum sql.NullInt64
		err := q.QueryRowContext(ctx, `
			SELECT count(*), coalesce(sum(content IS NOT NULL), 0), sum(word_count), sum(word_count IS NULL), max(chapter_number), max(publish_date),
				(SELECT avg(word_count) FROM serial_chapters WHERE serial_id = ? AND word_count IS NOT NULL)
			FROM serial_chapters WHERE serial_id = ? AND chapter_number > ? AND is_stubbed = 0`,
			e.SerialID, e.SerialID, e.LastVolume.ChapterEnd).Scan(&e.WaitingChapters, &e.FetchedChapters, &knownWords, &unknown, &maxNum, &e.LatestChapterDate, &avg)
		if err != nil {
			return nil, err
		}
		if e.WaitingChapters == 0 {
			continue
		}
		e.NextEnd = maxNum.Int64
		e.WaitingWords = knownWords.Int64 + int64(float64(unknown.Int64)*avg.Float64)
		var planned int64
		err = q.QueryRowContext(ctx, "SELECT id FROM serial_volumes WHERE serial_id = ? AND book_id IS NULL AND kind = 'generated' AND chapter_start = ? ORDER BY volume_number LIMIT 1", e.SerialID, e.NextStart).Scan(&planned)
		if err == nil {
			e.PlannedVolumeID = &planned
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		out = append(out, e)
	}
	return out, nil
}

// readingWordsPerMinute measures how fast generated volumes get read: the
// words in finished volumes over the time spent in them.
func readingWordsPerMinute(ctx context.Context, q querier) (int64, error) {
	var words, secs sql.NullInt64
	err := q.QueryRowContext(ctx, `
		SELECT sum(words), sum(secs) FROM (
			SELECT
				(SELECT sum(c.word_count) FROM serial_chapters c WHERE c.serial_id = v.serial_id AND c.chapter_number BETWEEN v.chapter_start AND v.chapter_end) AS words,
				(SELECT sum(s.duration) FROM reading_sessions s WHERE s.book_id = v.book_id AND s.dismissed = 0) AS secs
			FROM serial_volumes v
			WHERE v.book_id IS NOT NULL AND v.chapter_start IS NOT NULL AND v.chapter_end IS NOT NULL
				AND (SELECT max(p.progress) FROM reading_progress p WHERE p.book_id = v.book_id) >= ?
		) WHERE secs >= 600 AND words > 0`, finishedProgress).Scan(&words, &secs)
	if err != nil {
		return 0, err
	}
	if secs.Int64 < 3600 {
		return defaultWordsPerMinute, nil
	}
	wpm := words.Int64 * 60 / secs.Int64
	return min(max(wpm, 100), 2000), nil
}

func (s *Server) serialsReadyHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	all, err := serialReadiness(ctx, s.DB, nil)
	if err != nil {
		return err
	}
	wpm, err := readingWordsPerMinute(ctx, s.DB)
	if err != nil {
		return err
	}
	items := []*readyEntry{}
	for _, e := range all {
		if !e.Finished {
			continue
		}
		e.EstimatedMinutes = (e.WaitingWords + wpm - 1) / wpm
		items = append(items, e)
	}
	// Most to read first; then the one finished longest ago.
	sort.Slice(items, func(i, j int) bool {
		if items[i].WaitingWords != items[j].WaitingWords {
			return items[i].WaitingWords > items[j].WaitingWords
		}
		return items[i].SerialID < items[j].SerialID
	})
	return ok(w, map[string]any{
		"items":            items,
		"builds":           s.nextVols.list(),
		"words_per_minute": wpm,
	})
}

// nextVolumeHandler builds the next volume of a serial in the background:
// every chapter past the last built volume, or the planned volume that
// starts there. The new book goes on the same shelf as the last volume.
func (s *Server) nextVolumeHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "serial_id")
	if err != nil {
		return err
	}
	ctx := r.Context()
	if err := requireSerial(ctx, s.DB, id); err != nil {
		return err
	}
	if err := s.ensureNoRunningFetch(id); err != nil {
		return err
	}
	found, err := serialReadiness(ctx, s.DB, &id)
	if err != nil {
		return err
	}
	if len(found) == 0 {
		var built int64
		s.DB.QueryRowContext(ctx, "SELECT count(*) FROM serial_volumes WHERE serial_id = ? AND book_id IS NOT NULL AND chapter_end IS NOT NULL", id).Scan(&built)
		if built == 0 {
			return unprocessable("This serial has no volume yet; set up its first one on the serial's page")
		}
		return unprocessable("No new chapters past the last volume")
	}
	e := found[0]

	s.nextVols.mu.Lock()
	if s.nextVols.jobs == nil {
		s.nextVols.jobs = map[int64]*nextVolumeBuild{}
	}
	if j := s.nextVols.jobs[id]; j != nil && j.State == "running" {
		s.nextVols.mu.Unlock()
		return conflict("The next volume of serial %d is already being made", id)
	}
	job := &nextVolumeBuild{SerialID: id, Title: e.Title, CoverPath: e.CoverPath, State: "running", ChapterStart: e.NextStart, ChapterEnd: e.NextEnd}
	s.nextVols.jobs[id] = job
	s.nextVols.mu.Unlock()
	logging.Audit(ctx, "serial.next_volume", "serial", id)

	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		jctx, run := logging.Job(s.bgCtx, "serial.next_volume", "serial", id)
		v, err := s.buildNextVolume(jctx, e)
		run.End(err)
		s.nextVols.mu.Lock()
		defer s.nextVols.mu.Unlock()
		job.finishedAt = time.Now()
		if v != nil {
			job.VolumeID, job.VolumeNumber, job.BookID = &v.ID, &v.VolumeNumber, v.BookID
			if v.ChapterStart != nil && v.ChapterEnd != nil {
				job.ChapterStart, job.ChapterEnd = *v.ChapterStart, *v.ChapterEnd
			}
		}
		if err != nil {
			msg := err.Error()
			var he *httpError
			if errors.As(err, &he) {
				if d, isText := he.detail.(string); isText {
					msg = d
				}
			}
			job.State, job.Error = "error", &msg
			return
		}
		job.State = "done"
	}()
	writeJSON(w, http.StatusAccepted, job)
	return nil
}

func (s *Server) buildNextVolume(ctx context.Context, e *readyEntry) (*Volume, error) {
	vid := int64(0)
	if e.PlannedVolumeID != nil {
		vid = *e.PlannedVolumeID
	} else {
		var maxNum int64
		if err := s.DB.QueryRowContext(ctx, "SELECT coalesce(max(volume_number), 0) FROM serial_volumes WHERE serial_id = ?", e.SerialID).Scan(&maxNum); err != nil {
			return nil, err
		}
		res, err := s.DB.ExecContext(ctx, "INSERT INTO serial_volumes (serial_id, volume_number, chapter_start, chapter_end, kind, is_stale) VALUES (?, ?, ?, ?, 'generated', 0)", e.SerialID, maxNum+1, e.NextStart, e.NextEnd)
		if err != nil {
			return nil, err
		}
		vid, _ = res.LastInsertId()
	}
	shelf := e.LastVolume.shelfID
	v, err := s.generateVolume(ctx, e.SerialID, vid, &shelf, nil)
	if err != nil {
		slog.ErrorContext(ctx, "next volume failed", "serial", e.SerialID, "volume", vid, "err", err)
		if got, gerr := getVolume(ctx, s.DB, e.SerialID, vid); gerr == nil {
			return got, err
		}
		return nil, err
	}
	return v, nil
}
