package comics

import (
	"archive/zip"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/nwaples/rardecode/v2"
)

// ErrNoPage means the page number is out of range.
var ErrNoPage = errors.New("no such page")

// Pages reads page images out of archives. Zip pages are read straight
// from the archive. RAR archives can't be read a page at a time (solid
// archives decode from the start), so the first page asked for unpacks the
// whole book into CacheDir; the least recently read books are dropped to
// keep at most Keep books there.
type Pages struct {
	CacheDir string
	Keep     int

	mu    sync.Mutex
	locks map[string]*sync.Mutex
}

// Page returns page index of the archive at file (counting from 0), with
// its name inside the archive.
func (p *Pages) Page(file string, index int) ([]byte, string, error) {
	if index < 0 {
		return nil, "", ErrNoPage
	}
	format, err := Detect(file)
	if err != nil {
		return nil, "", err
	}
	if format == Zip {
		return zipPage(file, index)
	}
	return p.rarPage(file, index)
}

func zipPage(file string, index int) ([]byte, string, error) {
	zr, err := zip.OpenReader(file)
	if err != nil {
		return nil, "", err
	}
	defer zr.Close()
	pages := zipPages(&zr.Reader)
	if index >= len(pages) {
		return nil, "", ErrNoPage
	}
	f := pages[index]
	rc, err := f.Open()
	if err != nil {
		return nil, "", err
	}
	defer rc.Close()
	data, err := readLimited(rc)
	return data, f.Name, err
}

// cacheKey names a book's cache folder after its path, size and mtime, so
// a changed file is unpacked again.
func cacheKey(file string) (string, error) {
	st, err := os.Stat(file)
	if err != nil {
		return "", err
	}
	sum := sha1.Sum([]byte(fmt.Sprintf("%s\x00%d\x00%d", file, st.Size(), st.ModTime().UnixNano())))
	return hex.EncodeToString(sum[:10]), nil
}

func (p *Pages) lock(key string) *sync.Mutex {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.locks == nil {
		p.locks = map[string]*sync.Mutex{}
	}
	l, ok := p.locks[key]
	if !ok {
		l = &sync.Mutex{}
		p.locks[key] = l
	}
	return l
}

// index is the list of unpacked pages, one "file\tname" line per page in
// reading order; it is written last, so its presence means the book is done.
const indexFile = "pages.txt"

func (p *Pages) rarPage(file string, index int) ([]byte, string, error) {
	key, err := cacheKey(file)
	if err != nil {
		return nil, "", err
	}
	dir := filepath.Join(p.CacheDir, key)
	l := p.lock(key)
	l.Lock()
	entries, err := readIndex(dir)
	unpacked := false
	if err != nil {
		entries, err = p.unpack(file, dir)
		unpacked = err == nil
	}
	l.Unlock()
	if err != nil {
		return nil, "", err
	}
	if unpacked {
		p.prune(key)
	}
	if index >= len(entries) {
		return nil, "", ErrNoPage
	}
	now := time.Now()
	os.Chtimes(dir, now, now) // most recently read: pruned last
	data, err := os.ReadFile(filepath.Join(dir, entries[index][0]))
	return data, entries[index][1], err
}

func readIndex(dir string) ([][2]string, error) {
	data, err := os.ReadFile(filepath.Join(dir, indexFile))
	if err != nil {
		return nil, err
	}
	var out [][2]string
	for _, line := range strings.Split(strings.TrimRight(string(data), "\n"), "\n") {
		file, name, ok := strings.Cut(line, "\t")
		if !ok {
			return nil, errors.New("bad page index")
		}
		out = append(out, [2]string{file, name})
	}
	return out, nil
}

func (p *Pages) unpack(file, dir string) ([][2]string, error) {
	os.RemoveAll(dir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	type entry struct{ file, name string }
	var entries []entry
	err := eachRarEntry(file, func(h *rardecode.FileHeader, r io.Reader) error {
		if !IsPageName(h.Name) {
			return nil
		}
		name := fmt.Sprintf("%05d%s", len(entries), strings.ToLower(path.Ext(h.Name)))
		out, err := os.Create(filepath.Join(dir, name))
		if err != nil {
			return err
		}
		n, err := io.Copy(out, io.LimitReader(r, maxPageSize+1))
		if cerr := out.Close(); err == nil {
			err = cerr
		}
		if err == nil && n > maxPageSize {
			err = fmt.Errorf("page larger than %d MiB", maxPageSize>>20)
		}
		if err != nil {
			return err
		}
		entries = append(entries, entry{name, strings.ReplaceAll(h.Name, "\t", " ")})
		return nil
	})
	if err != nil {
		os.RemoveAll(dir)
		return nil, err
	}
	sort.SliceStable(entries, func(i, j int) bool { return NaturalLess(entries[i].name, entries[j].name) })
	var b strings.Builder
	out := make([][2]string, len(entries))
	for i, e := range entries {
		fmt.Fprintf(&b, "%s\t%s\n", e.file, e.name)
		out[i] = [2]string{e.file, e.name}
	}
	if err := os.WriteFile(filepath.Join(dir, indexFile), []byte(b.String()), 0o644); err != nil {
		os.RemoveAll(dir)
		return nil, err
	}
	return out, nil
}

// prune drops the least recently read unpacked books beyond Keep, never
// the one just unpacked.
func (p *Pages) prune(keep string) {
	limit := p.Keep
	if limit < 1 {
		limit = 1
	}
	des, err := os.ReadDir(p.CacheDir)
	if err != nil {
		return
	}
	type dirAge struct {
		name string
		mod  time.Time
	}
	var dirs []dirAge
	for _, de := range des {
		if !de.IsDir() || de.Name() == keep {
			continue
		}
		if _, err := os.Stat(filepath.Join(p.CacheDir, de.Name(), indexFile)); err != nil {
			continue // still being unpacked
		}
		if info, err := de.Info(); err == nil {
			dirs = append(dirs, dirAge{de.Name(), info.ModTime()})
		}
	}
	if len(dirs) < limit {
		return
	}
	sort.Slice(dirs, func(i, j int) bool { return dirs[i].mod.After(dirs[j].mod) })
	for _, d := range dirs[limit-1:] {
		l := p.lock(d.name)
		l.Lock()
		os.RemoveAll(filepath.Join(p.CacheDir, d.name))
		l.Unlock()
	}
}

// Forget removes a book's unpacked pages (after it is deleted).
func (p *Pages) Forget(file string) {
	if key, err := cacheKey(file); err == nil {
		os.RemoveAll(filepath.Join(p.CacheDir, key))
	}
}
