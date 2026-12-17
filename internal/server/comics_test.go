package server

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func comicPNG(w, h int) []byte {
	var buf bytes.Buffer
	png.Encode(&buf, image.NewGray(image.Rect(0, 0, w, h)))
	return buf.Bytes()
}

// makeCBZ writes a CBZ with n pages of w×h (and ComicInfo.xml when given).
func makeCBZ(t *testing.T, file string, n, w, h int, comicInfo string) {
	t.Helper()
	os.MkdirAll(filepath.Dir(file), 0o755)
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for i := n; i >= 1; i-- {
		f, _ := zw.Create(fmt.Sprintf("p%d.png", i))
		f.Write(comicPNG(w, h))
	}
	if comicInfo != "" {
		f, _ := zw.Create("ComicInfo.xml")
		f.Write([]byte(comicInfo))
	}
	zw.Close()
	if err := os.WriteFile(file, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}

type comicLib struct {
	Enabled bool `json:"enabled"`
	Series  []struct {
		ID            int64  `json:"id"`
		Name          string `json:"name"`
		Mode          string `json:"mode"`
		Folder        string `json:"folder"`
		ComicCount    int    `json:"comic_count"`
		FinishedCount int    `json:"finished_count"`
		Next          *struct {
			ID int64 `json:"id"`
		} `json:"next"`
	} `json:"series"`
	Continue []struct {
		ID    int64  `json:"id"`
		Title string `json:"title"`
	} `json:"continue"`
}

type comicJSON struct {
	ID          int64    `json:"id"`
	SeriesID    int64    `json:"series_id"`
	Title       string   `json:"title"`
	Number      *float64 `json:"number"`
	PageCount   int64    `json:"page_count"`
	CurrentPage int64    `json:"current_page"`
	FinishedAt  *string  `json:"finished_at"`
	Version     string   `json:"version"`
}

func (s *testServer) comicsDir() string {
	dir := filepath.Join(s.t.TempDir(), "comics")
	os.MkdirAll(dir, 0o755)
	s.app.Config.ComicsPath = dir
	return dir
}

func (s *testServer) scanComics() {
	s.t.Helper()
	if _, err := s.app.scanComics(context.Background()); err != nil {
		s.t.Fatal(err)
	}
}

func TestComicsLibrary(t *testing.T) {
	s := newTestServer(t)
	var lib comicLib
	s.app.Config.ComicsPath = filepath.Join(t.TempDir(), "missing")
	expect(t, "library off", s.do("GET", "/api/comics", nil, &lib), 200)
	if lib.Enabled || len(lib.Series) != 0 {
		t.Fatalf("%+v", lib)
	}

	dir := s.comicsDir()
	makeCBZ(t, filepath.Join(dir, "Saga", "Saga 002 (2012).cbz"), 3, 10, 15, "")
	makeCBZ(t, filepath.Join(dir, "Saga", "Saga 001 (2012).cbz"), 4, 10, 15, "")
	makeCBZ(t, filepath.Join(dir, "Berserk v02.cbz"), 2, 10, 15, "<ComicInfo><Manga>YesAndRightToLeft</Manga></ComicInfo>")
	makeCBZ(t, filepath.Join(dir, "Berserk v01.cbz"), 2, 10, 15, "")
	makeCBZ(t, filepath.Join(dir, "Webtoon", "Ep 1.cbz"), 2, 10, 40, "")
	os.WriteFile(filepath.Join(dir, "broken.cbz"), []byte("nope"), 0o644)
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("x"), 0o644)
	res, err := s.app.scanComics(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != 5 || len(res.Errors) != 1 {
		t.Fatalf("%+v", res)
	}

	expect(t, "library", s.do("GET", "/api/comics", nil, &lib), 200)
	if !lib.Enabled || len(lib.Series) != 3 {
		t.Fatalf("%+v", lib)
	}
	modes := map[string]string{}
	var saga int64
	for _, sr := range lib.Series {
		modes[sr.Name] = sr.Mode
		if sr.Name == "Saga" {
			saga = sr.ID
			if sr.Folder != "Saga" || sr.ComicCount != 2 {
				t.Fatalf("%+v", sr)
			}
		}
	}
	if modes["Saga"] != "ltr" || modes["Berserk"] != "rtl" || modes["Webtoon"] != "vertical" {
		t.Fatalf("%v", modes)
	}

	var detail struct {
		Series struct {
			Mode string `json:"mode"`
			Next *struct {
				ID int64 `json:"id"`
			} `json:"next"`
		} `json:"series"`
		Comics []comicJSON `json:"comics"`
	}
	expect(t, "series", s.do("GET", fmt.Sprintf("/api/comic-series/%d", saga), nil, &detail), 200)
	if len(detail.Comics) != 2 || *detail.Comics[0].Number != 1 || detail.Comics[0].Title != "Saga 001" {
		t.Fatalf("%+v", detail.Comics)
	}
	first, second := detail.Comics[0], detail.Comics[1]
	if detail.Series.Next == nil || detail.Series.Next.ID != first.ID {
		t.Fatalf("next %+v", detail.Series.Next)
	}

	// Pages come out in natural order.
	resp, err := http.Get(fmt.Sprintf("%s/api/comics/%d/pages/1", s.URL, first.ID))
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "image/png" || !bytes.Equal(data, comicPNG(10, 15)) {
		t.Fatalf("page: %d %s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	expect(t, "page out of range", s.do("GET", fmt.Sprintf("/api/comics/%d/pages/4", first.ID), nil, nil), 404)
	expect(t, "thumb", s.do("GET", fmt.Sprintf("/api/comics/%d/thumbs/0", first.ID), nil, nil), 200)
	expect(t, "cover", s.do("GET", fmt.Sprintf("/api/comics/%d/cover", first.ID), nil, nil), 200)

	var one struct {
		Comic  comicJSON  `json:"comic"`
		Pages  [][2]int   `json:"pages"`
		Next   *comicJSON `json:"next"`
		Prev   *comicJSON `json:"prev"`
		Series struct {
			Name string `json:"name"`
		} `json:"series"`
	}
	expect(t, "comic", s.do("GET", fmt.Sprintf("/api/comics/%d", first.ID), nil, &one), 200)
	if len(one.Pages) != 4 || one.Pages[0] != [2]int{10, 15} || one.Next == nil || one.Next.ID != second.ID || one.Prev != nil {
		t.Fatalf("%+v", one)
	}

	// Reading: progress, then the last page finishes it.
	var prog map[string]any
	expect(t, "progress", s.do("PUT", fmt.Sprintf("/api/comics/%d/progress", first.ID), map[string]any{"page": 2}, &prog), 200)
	if prog["current_page"].(float64) != 2 || prog["finished_at"] != nil {
		t.Fatalf("%+v", prog)
	}
	expect(t, "library", s.do("GET", "/api/comics", nil, &lib), 200)
	if len(lib.Continue) != 1 || lib.Continue[0].ID != first.ID {
		t.Fatalf("continue %+v", lib.Continue)
	}
	expect(t, "finish", s.do("PUT", fmt.Sprintf("/api/comics/%d/progress", first.ID), map[string]any{"page": 99}, &prog), 200)
	if prog["current_page"].(float64) != 3 || prog["finished_at"] == nil {
		t.Fatalf("%+v", prog)
	}
	// The next issue is up next.
	expect(t, "library", s.do("GET", "/api/comics", nil, &lib), 200)
	if len(lib.Continue) != 1 || lib.Continue[0].ID != second.ID {
		t.Fatalf("continue %+v", lib.Continue)
	}

	// Marking.
	expect(t, "unread", s.do("DELETE", fmt.Sprintf("/api/comics/%d/read", first.ID), nil, nil), 204)
	expect(t, "read through", s.do("POST", fmt.Sprintf("/api/comics/%d/read?through=1", second.ID), nil, nil), 204)
	expect(t, "series", s.do("GET", fmt.Sprintf("/api/comic-series/%d", saga), nil, &detail), 200)
	if detail.Comics[0].FinishedAt == nil || detail.Comics[1].FinishedAt == nil || detail.Series.Next != nil {
		t.Fatalf("%+v", detail)
	}
	expect(t, "series unread", s.do("DELETE", fmt.Sprintf("/api/comic-series/%d/read", saga), nil, &detail), 200)
	if detail.Comics[0].FinishedAt != nil || detail.Comics[1].CurrentPage != 0 {
		t.Fatalf("%+v", detail.Comics)
	}

	// Series settings.
	expect(t, "mode", s.do("PATCH", fmt.Sprintf("/api/comic-series/%d", saga), map[string]any{"reading_mode": "rtl", "name": "Saga!"}, &detail), 200)
	if detail.Series.Mode != "rtl" {
		t.Fatalf("%+v", detail.Series)
	}
	expect(t, "bad mode", s.do("PATCH", fmt.Sprintf("/api/comic-series/%d", saga), map[string]any{"reading_mode": "up"}, nil), 422)
	expect(t, "auto", s.do("PATCH", fmt.Sprintf("/api/comic-series/%d", saga), map[string]any{"reading_mode": "auto"}, &detail), 200)
	if detail.Series.Mode != "ltr" {
		t.Fatalf("%+v", detail.Series)
	}

	// A moved file keeps its row and progress; a deleted one goes.
	s.do("PUT", fmt.Sprintf("/api/comics/%d/progress", first.ID), map[string]any{"page": 1}, nil)
	os.MkdirAll(filepath.Join(dir, "Archive"), 0o755)
	os.Rename(filepath.Join(dir, "Saga", "Saga 001 (2012).cbz"), filepath.Join(dir, "Archive", "Saga 001 (2012).cbz"))
	os.Remove(filepath.Join(dir, "Webtoon", "Ep 1.cbz"))
	res, err = s.app.scanComics(context.Background())
	if err != nil || res.Updated != 1 || res.Removed != 1 || res.Added != 0 {
		t.Fatalf("%+v %v", res, err)
	}
	expect(t, "moved", s.do("GET", fmt.Sprintf("/api/comics/%d", first.ID), nil, &one), 200)
	if one.Comic.CurrentPage != 1 || one.Series.Name != "Archive" {
		t.Fatalf("%+v", one)
	}
	expect(t, "library", s.do("GET", "/api/comics", nil, &lib), 200)
	if len(lib.Series) != 3 { // Archive, Berserk, Saga!; Webtoon is gone
		t.Fatalf("%+v", lib.Series)
	}

	// Delete removes the file.
	expect(t, "delete", s.do("DELETE", fmt.Sprintf("/api/comics/%d", second.ID), nil, nil), 204)
	if fileExists(filepath.Join(dir, "Saga", "Saga 002 (2012).cbz")) {
		t.Fatal("file kept")
	}
	expect(t, "gone", s.do("GET", fmt.Sprintf("/api/comics/%d", second.ID), nil, nil), 404)
}

func TestComicUpload(t *testing.T) {
	s := newTestServer(t)
	dir := s.comicsDir()
	src := filepath.Join(t.TempDir(), "One Piece v01.cbz")
	makeCBZ(t, src, 2, 10, 15, "")
	data, _ := os.ReadFile(src)

	post := func(folder string, name string, body []byte) (int, []comicJSON) {
		var buf bytes.Buffer
		w := multipart.NewWriter(&buf)
		if folder != "" {
			w.WriteField("folder", folder)
		}
		part, _ := w.CreateFormFile("file", name)
		part.Write(body)
		w.Close()
		resp, err := http.Post(s.URL+"/api/comics", w.FormDataContentType(), &buf)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var out []comicJSON
		if resp.StatusCode == 201 {
			json.NewDecoder(resp.Body).Decode(&out)
		}
		return resp.StatusCode, out
	}
	code, out := post("", "One Piece v01.cbz", data)
	if code != 201 || len(out) != 1 || out[0].PageCount != 2 {
		t.Fatalf("%d %+v", code, out)
	}
	code, out2 := post("../One Piece", "../One Piece v01.cbz", data)
	if code != 201 || len(out2) != 1 {
		t.Fatalf("%d", code)
	}
	if !fileExists(filepath.Join(dir, "One Piece", "One Piece v01.cbz")) || !fileExists(filepath.Join(dir, "One Piece v01.cbz")) {
		t.Fatal("files not where expected")
	}
	if code, _ := post("", "note.txt", []byte("x")); code != 400 {
		t.Fatalf("txt: %d", code)
	}
	if code, _ := post("", "junk.cbz", []byte("x")); code != 422 {
		t.Fatalf("junk: %d", code)
	}
	if fileExists(filepath.Join(dir, "junk.cbz")) {
		t.Fatal("junk kept")
	}
	// A rescan finds nothing new.
	res, err := s.app.scanComics(context.Background())
	if err != nil || res.Added+res.Updated+res.Removed != 0 {
		t.Fatalf("%+v %v", res, err)
	}
}

func TestComicSessionsCountInStats(t *testing.T) {
	s := newTestServer(t)
	makeCBZ(t, filepath.Join(s.comicsDir(), "Saga", "Saga 001.cbz"), 3, 10, 15, "")
	if _, err := s.app.scanComics(context.Background()); err != nil {
		t.Fatal(err)
	}
	var id int64
	if err := s.app.DB.QueryRow("SELECT id FROM comics").Scan(&id); err != nil {
		t.Fatal(err)
	}
	day := today()
	start := func(d date, hour int) string { return fmt.Sprintf("%sT%02d:00:00", d.iso(), hour) }
	path := fmt.Sprintf("/api/comics/%d/session", id)
	// The same sitting sent twice as it grows is one session.
	expect(t, "session", s.do("PUT", path, map[string]any{"start_time": start(day, 12), "duration": 60, "pages_read": 2}, nil), 200)
	expect(t, "session grows", s.do("PUT", path, map[string]any{"start_time": start(day, 12), "duration": 600, "pages_read": 12}, nil), 200)
	expect(t, "yesterday", s.do("PUT", path, map[string]any{"start_time": start(day.addDays(-1), 12), "duration": 300}, nil), 200)
	expect(t, "bad duration", s.do("PUT", path, map[string]any{"start_time": start(day, 12), "duration": -1}, nil), 422)
	expect(t, "missing comic", s.do("PUT", "/api/comics/999/session", map[string]any{"start_time": start(day, 12), "duration": 1}, nil), 404)
	expect(t, "finish", s.do("PUT", fmt.Sprintf("/api/comics/%d/progress", id), map[string]any{"page": 2}, nil), 200)

	var st streaks
	expect(t, "streaks", s.do("GET", "/api/stats/streaks", nil, &st), 200)
	if st.Current != 2 {
		t.Fatalf("streak %+v", st)
	}
	var o overview
	expect(t, "overview", s.do("GET", "/api/stats/overview", nil, &o), 200)
	if o.TotalSeconds != 900 || o.TotalPages != 0 || o.ReadingDays != 2 || o.BooksRead != 0 {
		t.Fatalf("overview %+v", o)
	}
	var pages, times []seriesPoint
	expect(t, "pages", s.do("GET", "/api/stats/pages?granularity=day", nil, &pages), 200)
	expect(t, "time", s.do("GET", "/api/stats/reading-time?granularity=day", nil, &times), 200)
	sum := func(ps []seriesPoint) (n int64) {
		for _, p := range ps {
			n += p.Value
		}
		return
	}
	if sum(pages) != 0 || sum(times) != 900 {
		t.Fatalf("pages %v time %v", pages, times)
	}
	var cs struct {
		Seconds  int64 `json:"total_reading_time_seconds"`
		Pages    int64 `json:"pages_read"`
		Sessions int64 `json:"sessions"`
		Days     int64 `json:"reading_days"`
		Comics   int64 `json:"comics_read"`
		Finished int64 `json:"comics_finished"`
	}
	expect(t, "comic stats", s.do("GET", "/api/stats/comics", nil, &cs), 200)
	if cs.Seconds != 900 || cs.Pages != 12 || cs.Sessions != 2 || cs.Days != 2 || cs.Comics != 1 || cs.Finished != 1 {
		t.Fatalf("comic stats %+v", cs)
	}
	var cal []struct {
		Date  string `json:"date"`
		Books []struct {
			BookID        string `json:"book_id"`
			Duration      int64  `json:"duration"`
			ComicSeriesID *int64 `json:"comic_series_id"`
		} `json:"books"`
	}
	expect(t, "calendar", s.do("GET", fmt.Sprintf("/api/stats/calendar?year=%d&month=%d", day.Year(), int(day.Month())), nil, &cal), 200)
	found := false
	for _, d := range cal {
		if d.Date == day.iso() {
			found = len(d.Books) == 1 && d.Books[0].BookID == fmt.Sprintf("comic-%d", id) && d.Books[0].Duration == 600 && d.Books[0].ComicSeriesID != nil
		}
	}
	if !found {
		t.Fatalf("calendar %+v", cal)
	}
	// Deleting the comic keeps the time read.
	expect(t, "delete", s.do("DELETE", fmt.Sprintf("/api/comics/%d", id), nil, nil), 204)
	expect(t, "streaks after delete", s.do("GET", "/api/stats/streaks", nil, &st), 200)
	if st.Current != 2 {
		t.Fatalf("streak after delete %+v", st)
	}
}
