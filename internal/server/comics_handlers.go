package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/audemed44/shelfloom/internal/comics"
	"github.com/audemed44/shelfloom/internal/imaging"
	"github.com/audemed44/shelfloom/internal/logging"
	"github.com/audemed44/shelfloom/internal/store"
)

// comicRow is a row of the comics table, without the page sizes.
type comicRow struct {
	ID          int64      `json:"id"`
	SeriesID    int64      `json:"series_id"`
	FilePath    string     `json:"-"`
	FileSize    int64      `json:"file_size"`
	FileMtime   int64      `json:"-"`
	Format      string     `json:"format"`
	Title       string     `json:"title"`
	Number      *float64   `json:"number"`
	RightToLeft bool       `json:"right_to_left"`
	Tall        bool       `json:"tall"`
	PageCount   int64      `json:"page_count"`
	CoverPath   *string    `json:"-"`
	CurrentPage int64      `json:"current_page"`
	LastReadAt  store.Time `json:"last_read_at"`
	FinishedAt  store.Time `json:"finished_at"`
	DateAdded   store.Time `json:"date_added"`
	// Version changes when the file does; it keeps page URLs cacheable.
	Version    string `json:"version"`
	SeriesName string `json:"series_name"`
}

const comicColumns = `comics.id, comics.series_id, comics.file_path, comics.file_size, comics.file_mtime, comics.format,
	comics.title, comics.number, comics.right_to_left, comics.tall, comics.page_count, comics.cover_path,
	comics.current_page, comics.last_read_at, comics.finished_at, comics.date_added, comic_series.name`

func scanComicRow(sc interface{ Scan(...any) error }) (*comicRow, error) {
	c := &comicRow{}
	err := sc.Scan(&c.ID, &c.SeriesID, &c.FilePath, &c.FileSize, &c.FileMtime, &c.Format, &c.Title, &c.Number,
		&c.RightToLeft, &c.Tall, &c.PageCount, &c.CoverPath, &c.CurrentPage, &c.LastReadAt, &c.FinishedAt,
		&c.DateAdded, &c.SeriesName)
	if err != nil {
		return nil, err
	}
	c.Version = strconv.FormatInt(c.FileMtime/1e9, 36) + strconv.FormatInt(c.FileSize%1e6, 36)
	return c, nil
}

func queryComics(ctx context.Context, q querier, where string, args ...any) ([]*comicRow, error) {
	rows, err := q.QueryContext(ctx, "SELECT "+comicColumns+" FROM comics JOIN comic_series ON comic_series.id = comics.series_id "+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*comicRow
	for rows.Next() {
		c, err := scanComicRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Server) mustGetComic(ctx context.Context, r *http.Request) (*comicRow, error) {
	id, err := pathInt(r, "comic_id")
	if err != nil {
		return nil, err
	}
	list, err := queryComics(ctx, s.DB, "WHERE comics.id = ?", id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, notFound("Comic not found")
	}
	return list[0], nil
}

func (s *Server) comicFullPath(c *comicRow) string {
	return filepath.Join(s.Config.ComicsPath, filepath.FromSlash(c.FilePath))
}

// ── series ───────────────────────────────────────────────────────────────

type comicSeriesRow struct {
	ID          int64   `json:"id"`
	Name        string  `json:"name"`
	FolderKey   string  `json:"-"`
	ReadingMode *string `json:"reading_mode"`
}

// comicSeriesResponse is a series with what the library shows of it.
type comicSeriesResponse struct {
	ID          int64   `json:"id"`
	Name        string  `json:"name"`
	ReadingMode *string `json:"reading_mode"`
	// Mode is the mode in effect: reading_mode, or one picked from the
	// books (right to left for manga, vertical for webtoons).
	Mode string `json:"mode"`
	// Folder is the series' folder in the comics folder ("" for loose files).
	Folder        string     `json:"folder"`
	ComicCount    int        `json:"comic_count"`
	FinishedCount int        `json:"finished_count"`
	PagesRead     int64      `json:"pages_read"`
	PageTotal     int64      `json:"page_total"`
	CoverComicID  int64      `json:"cover_comic_id"`
	CoverVersion  string     `json:"cover_version"`
	LastReadAt    store.Time `json:"last_read_at"`
	LastAddedAt   store.Time `json:"last_added_at"`
	// Next is the comic to read next: the one in progress, else the first
	// unfinished one after the last finished.
	Next *comicRow `json:"next"`
}

var comicModes = map[string]bool{"ltr": true, "rtl": true, "vertical": true}

func autoComicMode(list []*comicRow) string {
	tall := 0
	for _, c := range list {
		if c.RightToLeft {
			return "rtl"
		}
		if c.Tall {
			tall++
		}
	}
	if tall*2 > len(list) {
		return "vertical"
	}
	return "ltr"
}

// nextComic picks the comic to carry on with in a sorted series.
func nextComic(list []*comicRow) *comicRow {
	var recent *comicRow
	for _, c := range list {
		if c.LastReadAt.Valid && (recent == nil || c.LastReadAt.After(recent.LastReadAt.Time)) {
			recent = c
		}
	}
	if recent != nil && !recent.FinishedAt.Valid {
		return recent
	}
	start := 0
	if recent != nil {
		for i, c := range list {
			if c == recent {
				start = i + 1
			}
		}
	}
	for _, c := range list[start:] {
		if !c.FinishedAt.Valid {
			return c
		}
	}
	if recent == nil && len(list) > 0 {
		for _, c := range list {
			if !c.FinishedAt.Valid {
				return c
			}
		}
	}
	return nil
}

func newComicSeriesResponse(sr *comicSeriesRow, list []*comicRow) comicSeriesResponse {
	r := comicSeriesResponse{ID: sr.ID, Name: sr.Name, ReadingMode: sr.ReadingMode, ComicCount: len(list)}
	if dir, ok := strings.CutPrefix(sr.FolderKey, "dir:"); ok {
		r.Folder = dir
	}
	r.Mode = autoComicMode(list)
	if sr.ReadingMode != nil && comicModes[*sr.ReadingMode] {
		r.Mode = *sr.ReadingMode
	}
	for i, c := range list {
		if i == 0 {
			r.CoverComicID, r.CoverVersion = c.ID, c.Version
		}
		if c.FinishedAt.Valid {
			r.FinishedCount++
			r.PagesRead += c.PageCount
		} else if c.LastReadAt.Valid {
			r.PagesRead += c.CurrentPage + 1
		}
		r.PageTotal += c.PageCount
		if c.LastReadAt.Valid && (!r.LastReadAt.Valid || c.LastReadAt.After(r.LastReadAt.Time)) {
			r.LastReadAt = c.LastReadAt
		}
		if !r.LastAddedAt.Valid || c.DateAdded.After(r.LastAddedAt.Time) {
			r.LastAddedAt = c.DateAdded
		}
	}
	r.Next = nextComic(list)
	return r
}

// comicLibrary loads every series with its comics in reading order.
func (s *Server) comicLibrary(ctx context.Context, seriesID *int64) ([]*comicSeriesRow, map[int64][]*comicRow, error) {
	query := "SELECT id, name, folder_key, reading_mode FROM comic_series"
	var args []any
	where := ""
	if seriesID != nil {
		query += " WHERE id = ?"
		where = "WHERE comics.series_id = ?"
		args = append(args, *seriesID)
	}
	rows, err := s.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, nil, err
	}
	var series []*comicSeriesRow
	for rows.Next() {
		sr := &comicSeriesRow{}
		if err := rows.Scan(&sr.ID, &sr.Name, &sr.FolderKey, &sr.ReadingMode); err != nil {
			rows.Close()
			return nil, nil, err
		}
		series = append(series, sr)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	list, err := queryComics(ctx, s.DB, where, args...)
	if err != nil {
		return nil, nil, err
	}
	bySeries := map[int64][]*comicRow{}
	for _, c := range list {
		bySeries[c.SeriesID] = append(bySeries[c.SeriesID], c)
	}
	for _, l := range bySeries {
		sortComics(l)
	}
	return series, bySeries, nil
}

func (s *Server) comicLibraryHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	series, bySeries, err := s.comicLibrary(ctx, nil)
	if err != nil {
		return err
	}
	out := []comicSeriesResponse{}
	type carryOn struct {
		comic *comicRow
		at    store.Time
	}
	var carry []carryOn
	for _, sr := range series {
		list := bySeries[sr.ID]
		if len(list) == 0 {
			continue
		}
		resp := newComicSeriesResponse(sr, list)
		out = append(out, resp)
		if resp.Next != nil && resp.LastReadAt.Valid {
			carry = append(carry, carryOn{resp.Next, resp.LastReadAt})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return comics.NaturalLess(out[i].Name, out[j].Name) })
	sort.SliceStable(carry, func(i, j int) bool { return carry[i].at.After(carry[j].at.Time) })
	cont := []*comicRow{}
	for i, c := range carry {
		if i == 24 {
			break
		}
		cont = append(cont, c.comic)
	}
	return ok(w, map[string]any{
		"enabled":  s.comicsEnabled(),
		"path":     s.Config.ComicsPath,
		"series":   out,
		"continue": cont,
	})
}

func (s *Server) getComicSeriesHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "series_id")
	if err != nil {
		return err
	}
	series, bySeries, err := s.comicLibrary(r.Context(), &id)
	if err != nil {
		return err
	}
	if len(series) == 0 {
		return notFound("Series not found")
	}
	list := bySeries[id]
	if list == nil {
		list = []*comicRow{}
	}
	return ok(w, map[string]any{"series": newComicSeriesResponse(series[0], list), "comics": list})
}

func (s *Server) updateComicSeriesHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "series_id")
	if err != nil {
		return err
	}
	b, err := readBody(r, false)
	if err != nil {
		return err
	}
	name := b.Str("name", false, false)
	mode := b.Str("reading_mode", false, true)
	if err := b.err(); err != nil {
		return err
	}
	ctx := r.Context()
	var exists int
	if err := s.DB.QueryRowContext(ctx, "SELECT count(*) FROM comic_series WHERE id = ?", id).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return notFound("Series not found")
	}
	if name != nil {
		n := strings.TrimSpace(*name)
		if n == "" {
			return unprocessable("Name can't be empty")
		}
		if _, err := s.DB.ExecContext(ctx, "UPDATE comic_series SET name = ? WHERE id = ?", n, id); err != nil {
			return err
		}
	}
	if b.Has("reading_mode") {
		var v *string
		if mode != nil && *mode != "auto" {
			if !comicModes[*mode] {
				return unprocessable("reading_mode must be auto, ltr, rtl or vertical")
			}
			v = mode
		}
		if _, err := s.DB.ExecContext(ctx, "UPDATE comic_series SET reading_mode = ? WHERE id = ?", v, id); err != nil {
			return err
		}
	}
	return s.getComicSeriesHandler(w, r)
}

// markComicSeriesHandler marks every comic of a series read (POST) or
// unread (DELETE).
func (s *Server) markComicSeriesHandler(w http.ResponseWriter, r *http.Request) error {
	id, err := pathInt(r, "series_id")
	if err != nil {
		return err
	}
	ctx := r.Context()
	if r.Method == http.MethodDelete {
		_, err = s.DB.ExecContext(ctx, "UPDATE comics SET finished_at = NULL, current_page = 0, last_read_at = NULL WHERE series_id = ?", id)
	} else {
		_, err = s.DB.ExecContext(ctx, "UPDATE comics SET finished_at = coalesce(finished_at, ?), current_page = page_count - 1 WHERE series_id = ?", store.Now(), id)
	}
	if err != nil {
		return err
	}
	return s.getComicSeriesHandler(w, r)
}

// ── one comic ────────────────────────────────────────────────────────────

func (s *Server) getComicHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	var pagesJSON string
	var summary, writer *string
	var year *int64
	if err := s.DB.QueryRowContext(ctx, "SELECT pages, summary, writer, year FROM comics WHERE id = ?", c.ID).Scan(&pagesJSON, &summary, &writer, &year); err != nil {
		return err
	}
	var pages [][2]int
	json.Unmarshal([]byte(pagesJSON), &pages)
	series, bySeries, err := s.comicLibrary(ctx, &c.SeriesID)
	if err != nil {
		return err
	}
	if len(series) == 0 {
		return notFound("Series not found")
	}
	list := bySeries[c.SeriesID]
	sresp := newComicSeriesResponse(series[0], list)
	sresp.Next = nil
	var prev, next *comicRow
	for i, x := range list {
		if x.ID == c.ID {
			if i > 0 {
				prev = list[i-1]
			}
			if i+1 < len(list) {
				next = list[i+1]
			}
		}
	}
	// Opened from a reading order, "previous" and "next" follow the order.
	var order any
	if oid, err := strconv.ParseInt(r.URL.Query().Get("order"), 10, 64); err == nil {
		name, op, on, found, err := s.orderNeighbours(ctx, oid, c.ID)
		if err != nil {
			return err
		}
		if found {
			prev, next = op, on
			order = map[string]any{"id": oid, "name": name}
		}
	}
	return ok(w, map[string]any{
		"comic":   c,
		"pages":   pages,
		"summary": summary,
		"writer":  writer,
		"year":    year,
		"series":  sresp,
		"prev":    prev,
		"next":    next,
		"order":   order,
	})
}

func pageMediaType(name string, data []byte) string {
	if t := mime.TypeByExtension(strings.ToLower(path.Ext(name))); strings.HasPrefix(t, "image/") {
		return t
	}
	switch strings.ToLower(path.Ext(name)) {
	case ".avif":
		return "image/avif"
	case ".jxl":
		return "image/jxl"
	case ".webp":
		return "image/webp"
	}
	return http.DetectContentType(data)
}

func pageIndex(r *http.Request, c *comicRow) (int, error) {
	n, err := strconv.Atoi(r.PathValue("page"))
	if err != nil || n < 0 || int64(n) >= c.PageCount {
		return 0, notFound("Page not found")
	}
	return n, nil
}

func (s *Server) comicPageHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	n, err := pageIndex(r, c)
	if err != nil {
		return err
	}
	etag := fmt.Sprintf(`"%d-%s-%d"`, c.ID, c.Version, n)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return nil
	}
	data, name, err := s.comicPages().Page(s.comicFullPath(c), n)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return notFound("Comic file not found on disk")
		}
		if errors.Is(err, comics.ErrNoPage) {
			return notFound("Page not found")
		}
		return err
	}
	w.Header().Set("Content-Type", pageMediaType(name, data))
	w.Header().Set("ETag", etag)
	// Page URLs carry the file's version, so a page never changes.
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Write(data)
	return nil
}

func (s *Server) comicThumbDir(id int64) string {
	return filepath.Join(s.comicCacheDir(), "thumbs", strconv.FormatInt(id, 10))
}

// comicThumbHandler answers with a small JPEG of a page, for the page grid.
func (s *Server) comicThumbHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	n, err := pageIndex(r, c)
	if err != nil {
		return err
	}
	s.comicPages()
	thumb := filepath.Join(s.comicThumbDir(c.ID), fmt.Sprintf("%s-%d.jpg", c.Version, n))
	if !fileExists(thumb) {
		select {
		case s.comics.thumbs <- struct{}{}:
		case <-ctx.Done():
			return ctx.Err()
		}
		err := func() error {
			defer func() { <-s.comics.thumbs }()
			if fileExists(thumb) {
				return nil
			}
			data, _, err := s.comicPages().Page(s.comicFullPath(c), n)
			if err != nil {
				return err
			}
			return imaging.SaveJPEG(data, thumb, 360)
		}()
		if err != nil {
			if errors.Is(err, imaging.ErrUnreadable) {
				return notFound("Page can't be shown as a thumbnail")
			}
			return err
		}
	}
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	return serveFile(w, r, thumb, "image/jpeg", "")
}

func (s *Server) comicCoverHandler(w http.ResponseWriter, r *http.Request) error {
	c, err := s.mustGetComic(r.Context(), r)
	if err != nil {
		return err
	}
	if c.CoverPath == nil || !fileExists(*c.CoverPath) {
		return notFound("Cover not found")
	}
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	return serveFile(w, r, *c.CoverPath, "image/jpeg", "")
}

// comicProgressHandler saves the reader's place: {"page": n}. Reaching the
// last page marks the comic finished.
func (s *Server) comicProgressHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	b, err := readBody(r, false)
	if err != nil {
		return err
	}
	page := b.Int("page", true, false)
	if err := b.err(); err != nil {
		return err
	}
	p := max(0, min(*page, c.PageCount-1))
	now := store.Now()
	finished := c.FinishedAt
	if p == c.PageCount-1 && !finished.Valid {
		finished = now
	}
	if _, err := s.DB.ExecContext(ctx, "UPDATE comics SET current_page = ?, last_read_at = ?, finished_at = ? WHERE id = ?",
		p, now, finished, c.ID); err != nil {
		return err
	}
	return ok(w, map[string]any{"current_page": p, "last_read_at": now, "finished_at": finished})
}

// markComicHandler marks a comic read (POST) or unread (DELETE). With
// ?through=1, POST also marks every comic before it in the series.
func (s *Server) markComicHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	if r.Method == http.MethodDelete {
		_, err = s.DB.ExecContext(ctx, "UPDATE comics SET finished_at = NULL, current_page = 0, last_read_at = NULL WHERE id = ?", c.ID)
		if err != nil {
			return err
		}
		return noContent(w)
	}
	ids := []int64{c.ID}
	if r.URL.Query().Get("through") != "" {
		_, bySeries, err := s.comicLibrary(ctx, &c.SeriesID)
		if err != nil {
			return err
		}
		ids = ids[:0]
		for _, x := range bySeries[c.SeriesID] {
			ids = append(ids, x.ID)
			if x.ID == c.ID {
				break
			}
		}
	}
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		for _, id := range ids {
			if _, err := tx.ExecContext(ctx, "UPDATE comics SET finished_at = coalesce(finished_at, ?), current_page = page_count - 1 WHERE id = ?", store.Now(), id); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return noContent(w)
}

// deleteComicHandler deletes a comic and its file.
func (s *Server) deleteComicHandler(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.mustGetComic(ctx, r)
	if err != nil {
		return err
	}
	full := s.comicFullPath(c)
	s.comicPages().Forget(full)
	if err := os.Remove(full); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	s.comics.mu.Lock()
	err = s.removeComicRow(ctx, c.ID, c.CoverPath)
	s.comics.mu.Unlock()
	if err != nil {
		return err
	}
	s.dropEmptyComicSeries(ctx)
	logging.Audit(ctx, "comic.delete", "comic_id", c.ID)
	return noContent(w)
}

// ── adding ───────────────────────────────────────────────────────────────

// safeName keeps an uploaded file or folder name to one path element.
func safeName(name string) string {
	name = strings.ReplaceAll(name, "\\", "/")
	name = path.Base(name)
	name = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"|?*`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimSpace(strings.TrimLeft(name, "."))
	if name == "/" {
		return ""
	}
	return name
}

// uploadComicsHandler takes comic files in a multipart form, streamed to
// disk (they can be hundreds of MB). A "folder" field before the files puts
// them in that folder of the comics folder (a series); without it they go
// at the top and are grouped by name.
func (s *Server) uploadComicsHandler(w http.ResponseWriter, r *http.Request) error {
	if !s.comicsEnabled() {
		return conflict("No comics folder: mount one at %s", s.Config.ComicsPath)
	}
	mr, err := r.MultipartReader()
	if err != nil {
		return badRequest("Expected a multipart form")
	}
	ctx := r.Context()
	folder := ""
	var ids []int64
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return badRequest("Upload failed: %v", err)
		}
		switch part.FormName() {
		case "folder":
			v, _ := io.ReadAll(io.LimitReader(part, 1024))
			folder = ""
			for _, el := range strings.Split(strings.ReplaceAll(string(v), "\\", "/"), "/") {
				if el = safeName(el); el != "" {
					folder = path.Join(folder, el)
				}
			}
		case "file":
			id, err := s.saveComicUpload(ctx, part, folder)
			if err != nil {
				return err
			}
			ids = append(ids, id)
		}
		part.Close()
	}
	if len(ids) == 0 {
		return unprocessable("No comic files in the upload")
	}
	list, err := queryComics(ctx, s.DB, "WHERE comics.id IN ("+placeholders(len(ids))+")", anySlice(ids)...)
	if err != nil {
		return err
	}
	logging.Audit(ctx, "comic.upload", "count", len(list))
	return created(w, list)
}

func (s *Server) saveComicUpload(ctx context.Context, part io.Reader, folder string) (int64, error) {
	p, _ := part.(interface{ FileName() string })
	name := ""
	if p != nil {
		name = safeName(p.FileName())
	}
	if !isComicFile(name) {
		return 0, badRequest("Only .cbz and .cbr files are supported")
	}
	dir := filepath.Join(s.Config.ComicsPath, filepath.FromSlash(folder))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, err
	}
	tmp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return 0, err
	}
	defer os.Remove(tmp.Name())
	if _, err := io.Copy(tmp, part); err != nil {
		tmp.Close()
		return 0, badRequest("Upload failed: %v", err)
	}
	if err := tmp.Close(); err != nil {
		return 0, err
	}
	if _, err := comics.Inspect(tmp.Name()); err != nil {
		return 0, unprocessable("%s: %v", name, err)
	}
	dest := filepath.Join(dir, name)
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	for i := 2; fileExists(dest); i++ {
		dest = filepath.Join(dir, fmt.Sprintf("%s (%d)%s", stem, i, ext))
	}
	if err := os.Rename(tmp.Name(), dest); err != nil {
		return 0, err
	}
	os.Chmod(dest, 0o644)
	rel, err := filepath.Rel(s.Config.ComicsPath, dest)
	if err != nil {
		return 0, err
	}
	id, err := s.importComic(ctx, filepath.ToSlash(rel), "")
	if err != nil {
		os.Remove(dest)
		return 0, unprocessable("%s: %v", name, err)
	}
	return id, nil
}

func (s *Server) triggerComicScanHandler(w http.ResponseWriter, r *http.Request) error {
	s.comics.scanMu.Lock()
	running := s.comics.running
	s.comics.scanMu.Unlock()
	if !running {
		s.bg.Add(1)
		go func() {
			defer s.bg.Done()
			s.runComicScan(s.bgCtx)
		}()
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"running": true})
	return nil
}

func (s *Server) comicScanStatusHandler(w http.ResponseWriter, r *http.Request) error {
	s.comics.scanMu.Lock()
	defer s.comics.scanMu.Unlock()
	var last any
	if !s.comics.lastScan.IsZero() {
		last = s.comics.lastScan
	}
	return ok(w, map[string]any{"running": s.comics.running, "last_scan": last, "result": s.comics.result})
}

func init() {
	// Go's table lacks these on minimal systems.
	for ext, t := range map[string]string{".webp": "image/webp", ".avif": "image/avif", ".jxl": "image/jxl"} {
		if err := mime.AddExtensionType(ext, t); err != nil {
			slog.Debug("mime type", "ext", ext, "err", err)
		}
	}
}
