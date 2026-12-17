package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/audemed44/shelfloom/internal/comics"
	"github.com/audemed44/shelfloom/internal/imaging"
	"github.com/audemed44/shelfloom/internal/logging"
	"github.com/audemed44/shelfloom/internal/store"
)

// Comics are kept apart from books: they live in their own folder
// (Config.ComicsPath), have their own series and progress, and are read in
// the browser only (never sent to KOReader).

// comicState is the comics scan's status plus what serves pages.
type comicState struct {
	// mu serialises writes to the comics tables from scans and uploads.
	mu sync.Mutex

	scanMu   sync.Mutex
	running  bool
	lastScan store.UTCTime
	result   *comicScanResult

	pagesOnce sync.Once
	pages     *comics.Pages
	// thumbs limits page thumbnails made at once (each decodes a full page).
	thumbs chan struct{}
}

type comicScanResult struct {
	Added   int      `json:"added"`
	Updated int      `json:"updated"`
	Removed int      `json:"removed"`
	Errors  []string `json:"errors"`
}

func (s *Server) comicCacheDir() string {
	return filepath.Join(filepath.Dir(s.Config.CoversDir), "comic-cache")
}

func (s *Server) comicPages() *comics.Pages {
	s.comics.pagesOnce.Do(func() {
		s.comics.pages = &comics.Pages{CacheDir: filepath.Join(s.comicCacheDir(), "pages"), Keep: 6}
		s.comics.thumbs = make(chan struct{}, 2)
	})
	return s.comics.pages
}

// comicsEnabled reports whether the comics folder exists.
func (s *Server) comicsEnabled() bool {
	return s.Config.ComicsPath != "" && isDirPath(s.Config.ComicsPath)
}

func isDirPath(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func isComicFile(name string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".cbz", ".cbr":
		return true
	}
	return false
}

// comicFiles lists the comic files under the comics folder, relative to it.
func (s *Server) comicFiles() ([]string, error) {
	root := s.Config.ComicsPath
	var out []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == root {
				return err
			}
			return nil // an unreadable folder is skipped
		}
		if strings.HasPrefix(d.Name(), ".") && p != root {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.IsDir() && isComicFile(d.Name()) {
			if rel, err := filepath.Rel(root, p); err == nil {
				out = append(out, filepath.ToSlash(rel))
			}
		}
		return nil
	})
	return out, err
}

// comicSeriesFor names the series a file belongs to: its folder, or for a
// file at the top of the comics folder, ComicInfo's series or one read from
// the file name.
func comicSeriesFor(rel string, ci *comics.ComicInfo) (key, name string) {
	if dir := filepath.ToSlash(filepath.Dir(rel)); dir != "." {
		name = comics.CleanName(filepath.Base(dir))
		if name == "" {
			name = filepath.Base(dir)
		}
		return "dir:" + dir, name
	}
	if ci != nil && strings.TrimSpace(ci.Series) != "" {
		name = strings.TrimSpace(ci.Series)
	} else {
		stem := strings.TrimSuffix(filepath.Base(rel), filepath.Ext(rel))
		name, _ = comics.ParseName(stem)
	}
	return "name:" + strings.ToLower(name), name
}

// comicNumber is the issue or volume number: ComicInfo's, else one read from
// the file name.
func comicNumber(rel string, ci *comics.ComicInfo) *float64 {
	if ci != nil {
		if n := comics.ParseNumber(ci.Number); n != nil {
			return n
		}
		if n := comics.ParseNumber(ci.Volume); n != nil {
			return n
		}
	}
	stem := strings.TrimSuffix(filepath.Base(rel), filepath.Ext(rel))
	_, n := comics.ParseName(stem)
	return n
}

// isTall reports whether most pages are at least twice as tall as they are
// wide, as webtoon strips are.
func isTall(pages []comics.Page) bool {
	tall, measured := 0, 0
	for _, p := range pages {
		if p.W > 0 && p.H > 0 {
			measured++
			if float64(p.H) >= 2*float64(p.W) {
				tall++
			}
		}
	}
	return measured > 0 && tall*2 > measured
}

func ensureComicSeries(ctx context.Context, q querier, key, name string) (int64, error) {
	var id int64
	err := q.QueryRowContext(ctx, "SELECT id FROM comic_series WHERE folder_key = ?", key).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	res, err := q.ExecContext(ctx, "INSERT INTO comic_series (name, folder_key) VALUES (?, ?)", name, key)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// importComic reads a comic file and adds it, or refreshes its row when the
// file changed (keeping the reader's place). fromPath moves an existing row
// (a file that was moved) instead. It returns the comic's id.
func (s *Server) importComic(ctx context.Context, rel string, fromPath string) (int64, error) {
	full := filepath.Join(s.Config.ComicsPath, filepath.FromSlash(rel))
	st, err := os.Stat(full)
	if err != nil {
		return 0, err
	}
	info, err := comics.Inspect(full)
	if err != nil {
		return 0, err
	}
	key, seriesName := comicSeriesFor(rel, info.ComicInfo)
	number := comicNumber(rel, info.ComicInfo)
	title := comics.CleanName(strings.TrimSuffix(filepath.Base(rel), filepath.Ext(rel)))
	dims := make([][2]int, len(info.Pages))
	for i, p := range info.Pages {
		dims[i] = [2]int{p.W, p.H}
	}
	pagesJSON, _ := json.Marshal(dims)
	var summary, writer *string
	var year *int64
	if ci := info.ComicInfo; ci != nil {
		if v := strings.TrimSpace(ci.Summary); v != "" {
			summary = &v
		}
		if v := strings.TrimSpace(ci.Writer); v != "" {
			writer = &v
		}
		if y, err := strconv.ParseInt(strings.TrimSpace(ci.Year), 10, 64); err == nil && y > 0 {
			year = &y
		}
	}

	s.comics.mu.Lock()
	defer s.comics.mu.Unlock()
	var id int64
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		seriesID, err := ensureComicSeries(ctx, tx, key, seriesName)
		if err != nil {
			return err
		}
		lookup := rel
		if fromPath != "" {
			lookup = fromPath
		}
		err = tx.QueryRowContext(ctx, "SELECT id FROM comics WHERE file_path = ?", lookup).Scan(&id)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			res, err := tx.ExecContext(ctx, `INSERT INTO comics (series_id, file_path, file_size, file_mtime, format, title, number,
				summary, writer, year, right_to_left, tall, page_count, pages) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
				seriesID, rel, st.Size(), st.ModTime().UnixNano(), string(info.Format), title, number,
				summary, writer, year, info.ComicInfo.RightToLeft(), isTall(info.Pages), len(info.Pages), string(pagesJSON))
			if err != nil {
				return err
			}
			id, err = res.LastInsertId()
			return err
		case err != nil:
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE comics SET series_id = ?, file_path = ?, file_size = ?, file_mtime = ?, format = ?,
			title = ?, number = ?, summary = ?, writer = ?, year = ?, right_to_left = ?, tall = ?, page_count = ?, pages = ?,
			current_page = min(current_page, ?) WHERE id = ?`,
			seriesID, rel, st.Size(), st.ModTime().UnixNano(), string(info.Format), title, number,
			summary, writer, year, info.ComicInfo.RightToLeft(), isTall(info.Pages), len(info.Pages), string(pagesJSON),
			len(info.Pages)-1, id)
		return err
	})
	if err != nil {
		return 0, err
	}
	cover := filepath.Join(s.Config.CoversDir, "comics", strconv.FormatInt(id, 10)+".jpg")
	if err := imaging.SaveJPEG(info.Cover, cover, 600); err != nil {
		slog.WarnContext(ctx, "could not make a comic cover", "comic_id", id, "err", err)
		cover = ""
	}
	var coverPath *string
	if cover != "" {
		coverPath = &cover
	}
	if _, err := s.DB.ExecContext(ctx, "UPDATE comics SET cover_path = ? WHERE id = ?", coverPath, id); err != nil {
		return 0, err
	}
	s.dropEmptyComicSeries(ctx)
	return id, nil
}

func (s *Server) dropEmptyComicSeries(ctx context.Context) {
	if _, err := s.DB.ExecContext(ctx, "DELETE FROM comic_series WHERE id NOT IN (SELECT DISTINCT series_id FROM comics)"); err != nil {
		slog.WarnContext(ctx, "could not drop empty comic series", "err", err)
	}
}

// removeComicRow deletes a comic's row, cover and thumbnails (not its file).
func (s *Server) removeComicRow(ctx context.Context, id int64, cover *string) error {
	if _, err := s.DB.ExecContext(ctx, "DELETE FROM comics WHERE id = ?", id); err != nil {
		return err
	}
	if cover != nil {
		os.Remove(*cover)
	}
	os.RemoveAll(s.comicThumbDir(id))
	return nil
}

type knownComic struct {
	id    int64
	size  int64
	mtime int64
	cover *string
}

// scanComics brings the comics tables in line with the comics folder.
func (s *Server) scanComics(ctx context.Context) (*comicScanResult, error) {
	res := &comicScanResult{Errors: []string{}}
	if !s.comicsEnabled() {
		return res, nil
	}
	files, err := s.comicFiles()
	if err != nil {
		return nil, err
	}
	known := map[string]knownComic{}
	rows, err := s.DB.QueryContext(ctx, "SELECT id, file_path, file_size, file_mtime, cover_path FROM comics")
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var k knownComic
		var p string
		if err := rows.Scan(&k.id, &p, &k.size, &k.mtime, &k.cover); err != nil {
			rows.Close()
			return nil, err
		}
		known[p] = k
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	onDisk := map[string]bool{}
	for _, f := range files {
		onDisk[f] = true
	}
	// Rows whose file is gone, by name and size, to spot moved files.
	gone := map[string]string{}
	for p, k := range known {
		if !onDisk[p] {
			gone[fmt.Sprintf("%s\x00%d", strings.ToLower(filepath.Base(p)), k.size)] = p
		}
	}

	for _, rel := range files {
		if ctx.Err() != nil {
			return res, ctx.Err()
		}
		st, err := os.Stat(filepath.Join(s.Config.ComicsPath, filepath.FromSlash(rel)))
		if err != nil {
			continue
		}
		k, isKnown := known[rel]
		if isKnown && k.size == st.Size() && k.mtime == st.ModTime().UnixNano() {
			continue
		}
		from := ""
		if !isKnown {
			gk := fmt.Sprintf("%s\x00%d", strings.ToLower(filepath.Base(rel)), st.Size())
			if p, ok := gone[gk]; ok {
				from = p
				delete(gone, gk)
				delete(known, p)
			}
		}
		if _, err := s.importComic(ctx, rel, from); err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", rel, err))
			slog.WarnContext(ctx, "could not import a comic", "file", filepath.Base(rel), "err", err)
			continue
		}
		if isKnown || from != "" {
			res.Updated++
		} else {
			res.Added++
		}
	}
	for p, k := range known {
		if onDisk[p] {
			continue
		}
		s.comics.mu.Lock()
		err := s.removeComicRow(ctx, k.id, k.cover)
		s.comics.mu.Unlock()
		if err != nil {
			return res, err
		}
		res.Removed++
	}
	if res.Removed > 0 {
		s.dropEmptyComicSeries(ctx)
	}
	return res, nil
}

// runComicScan scans the comics folder once, unless a scan is running.
func (s *Server) runComicScan(ctx context.Context) {
	s.comics.scanMu.Lock()
	if s.comics.running {
		s.comics.scanMu.Unlock()
		return
	}
	s.comics.running = true
	s.comics.scanMu.Unlock()

	ctx, run := logging.QuietJob(ctx, "comics.scan")
	res, err := s.scanComics(ctx)
	if res != nil {
		run.End(err, "added", res.Added, "updated", res.Updated, "removed", res.Removed, "errors", len(res.Errors))
		if res.Added+res.Updated+res.Removed > 0 || len(res.Errors) > 0 {
			slog.InfoContext(ctx, "comics scan found changes", "added", res.Added, "updated", res.Updated,
				"removed", res.Removed, "errors", len(res.Errors))
		}
	} else {
		run.End(err)
	}

	s.comics.scanMu.Lock()
	defer s.comics.scanMu.Unlock()
	s.comics.running = false
	if res != nil {
		s.comics.result = res
		s.comics.lastScan = store.UTCNow()
	}
}

// sortComics puts a series' comics in reading order: by number, then file
// name.
func sortComics(list []*comicRow) {
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i], list[j]
		if (a.Number == nil) != (b.Number == nil) {
			return a.Number != nil
		}
		if a.Number != nil && *a.Number != *b.Number {
			return *a.Number < *b.Number
		}
		return comics.NaturalLess(a.FilePath, b.FilePath)
	})
}
