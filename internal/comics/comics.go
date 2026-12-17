// Package comics reads comic book archives: CBZ (zip) and CBR (RAR) files
// holding one image per page, plus an optional ComicInfo.xml.
package comics

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"io"
	"os"
	"path"
	"sort"
	"strings"

	_ "image/gif" // page dimensions for every common format
	_ "image/jpeg"
	_ "image/png"

	"github.com/nwaples/rardecode/v2"
	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/webp"
)

// Format is how the archive is packed, from its first bytes (a .cbr is
// sometimes a zip and the other way round).
type Format string

const (
	Zip Format = "cbz"
	Rar Format = "cbr"
)

// ErrNotComic means the file is neither a zip nor a RAR archive.
var ErrNotComic = errors.New("not a CBZ or CBR archive")

// ErrNoPages means the archive holds no images.
var ErrNoPages = errors.New("the archive holds no page images")

// maxPageSize caps one page read into memory (a scan can be big; a bomb can
// be bigger).
const maxPageSize = 64 << 20

// Page is one page image. W and H are 0 when the format can't be measured
// here (AVIF, JPEG XL); the reader measures those itself.
type Page struct {
	Name string `json:"name"`
	W    int    `json:"w"`
	H    int    `json:"h"`
}

// ComicInfo is the part of ComicInfo.xml (the ComicRack format) used here.
type ComicInfo struct {
	Title   string `xml:"Title"`
	Series  string `xml:"Series"`
	Number  string `xml:"Number"`
	Volume  string `xml:"Volume"`
	Summary string `xml:"Summary"`
	Writer  string `xml:"Writer"`
	Year    string `xml:"Year"`
	Manga   string `xml:"Manga"`
}

// RightToLeft reports whether ComicInfo marks the book as manga read right
// to left.
func (c *ComicInfo) RightToLeft() bool {
	return c != nil && strings.EqualFold(strings.TrimSpace(c.Manga), "YesAndRightToLeft")
}

// Info is what Inspect learns about an archive.
type Info struct {
	Format    Format
	Pages     []Page
	ComicInfo *ComicInfo
	// Cover is the first page's bytes.
	Cover []byte
}

// Detect reads the archive's format from its first bytes.
func Detect(file string) (Format, error) {
	f, err := os.Open(file)
	if err != nil {
		return "", err
	}
	defer f.Close()
	head := make([]byte, 8)
	n, _ := io.ReadFull(f, head)
	head = head[:n]
	switch {
	case bytes.HasPrefix(head, []byte("PK\x03\x04")), bytes.HasPrefix(head, []byte("PK\x05\x06")):
		return Zip, nil
	case bytes.HasPrefix(head, []byte("Rar!\x1a\x07")):
		return Rar, nil
	}
	return "", ErrNotComic
}

// IsPageName reports whether an archive entry is a page image: an image
// file, not macOS metadata or a hidden file.
func IsPageName(name string) bool {
	name = strings.ReplaceAll(name, "\\", "/")
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") || part == "__MACOSX" {
			return false
		}
	}
	switch strings.ToLower(path.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".jxl":
		return true
	}
	return false
}

func isComicInfo(name string) bool {
	return strings.EqualFold(path.Base(strings.ReplaceAll(name, "\\", "/")), "ComicInfo.xml")
}

// SortPages puts page names in reading order: natural order ("2" before
// "10"), ignoring case.
func SortPages(names []string) {
	sort.SliceStable(names, func(i, j int) bool { return NaturalLess(names[i], names[j]) })
}

// NaturalLess compares strings with runs of digits compared as numbers.
func NaturalLess(a, b string) bool {
	a, b = strings.ToLower(a), strings.ToLower(b)
	for a != "" && b != "" {
		da, db := isDigit(a[0]), isDigit(b[0])
		if da && db {
			na, ra := digitRun(a)
			nb, rb := digitRun(b)
			ta, tb := strings.TrimLeft(na, "0"), strings.TrimLeft(nb, "0")
			if len(ta) != len(tb) {
				return len(ta) < len(tb)
			}
			if ta != tb {
				return ta < tb
			}
			if len(na) != len(nb) {
				return len(na) > len(nb)
			}
			a, b = ra, rb
			continue
		}
		if a[0] != b[0] {
			return a[0] < b[0]
		}
		a, b = a[1:], b[1:]
	}
	return len(a) < len(b)
}

func isDigit(c byte) bool { return c >= '0' && c <= '9' }

func digitRun(s string) (string, string) {
	i := 0
	for i < len(s) && isDigit(s[i]) {
		i++
	}
	return s[:i], s[i:]
}

func measure(data []byte) (int, int) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}

func parseComicInfo(data []byte) *ComicInfo {
	var ci ComicInfo
	if err := xml.Unmarshal(data, &ci); err != nil {
		return nil
	}
	return &ci
}

// Inspect lists an archive's pages with their sizes, reads ComicInfo.xml and
// returns the cover.
func Inspect(file string) (*Info, error) {
	format, err := Detect(file)
	if err != nil {
		return nil, err
	}
	var info *Info
	if format == Zip {
		info, err = inspectZip(file)
	} else {
		info, err = inspectRar(file)
	}
	if err != nil {
		return nil, err
	}
	if len(info.Pages) == 0 {
		return nil, ErrNoPages
	}
	info.Format = format
	return info, nil
}

func readLimited(r io.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, maxPageSize+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxPageSize {
		return nil, fmt.Errorf("page larger than %d MiB", maxPageSize>>20)
	}
	return data, nil
}

// zipPages lists a zip's page entries in reading order.
func zipPages(zr *zip.Reader) []*zip.File {
	var files []*zip.File
	for _, f := range zr.File {
		if !f.FileInfo().IsDir() && IsPageName(f.Name) {
			files = append(files, f)
		}
	}
	sort.SliceStable(files, func(i, j int) bool { return NaturalLess(files[i].Name, files[j].Name) })
	return files
}

func inspectZip(file string) (*Info, error) {
	zr, err := zip.OpenReader(file)
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	info := &Info{}
	for _, f := range zr.File {
		if isComicInfo(f.Name) && f.UncompressedSize64 < 1<<20 {
			if rc, err := f.Open(); err == nil {
				data, _ := io.ReadAll(rc)
				rc.Close()
				info.ComicInfo = parseComicInfo(data)
			}
		}
	}
	for i, f := range zipPages(&zr.Reader) {
		p := Page{Name: f.Name}
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		if i == 0 {
			data, err := readLimited(rc)
			rc.Close()
			if err != nil {
				return nil, err
			}
			info.Cover = data
			p.W, p.H = measure(data)
		} else {
			// Only the header is needed for the size.
			if cfg, _, err := image.DecodeConfig(rc); err == nil {
				p.W, p.H = cfg.Width, cfg.Height
			}
			rc.Close()
		}
		info.Pages = append(info.Pages, p)
	}
	return info, nil
}

func openRar(file string) (*rardecode.ReadCloser, error) {
	// A 256 MiB dictionary is more than comic archives use and keeps a
	// hostile file from asking for gigabytes.
	return rardecode.OpenReader(file, rardecode.MaxDictionarySize(256<<20))
}

// eachRarEntry calls fn for every file entry of a RAR archive, in archive
// order, with a reader for its contents.
func eachRarEntry(file string, fn func(h *rardecode.FileHeader, r io.Reader) error) error {
	rc, err := openRar(file)
	if err != nil {
		return err
	}
	defer rc.Close()
	for {
		h, err := rc.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		if h.IsDir {
			continue
		}
		if h.Encrypted {
			return errors.New("encrypted archives are not supported")
		}
		if err := fn(h, rc); err != nil {
			return err
		}
	}
}

func inspectRar(file string) (*Info, error) {
	info := &Info{}
	var coverName string
	err := eachRarEntry(file, func(h *rardecode.FileHeader, r io.Reader) error {
		switch {
		case isComicInfo(h.Name):
			data, err := io.ReadAll(io.LimitReader(r, 1<<20))
			if err != nil {
				return err
			}
			info.ComicInfo = parseComicInfo(data)
		case IsPageName(h.Name):
			// RAR has no random access: every page is decoded anyway.
			data, err := readLimited(r)
			if err != nil {
				return err
			}
			p := Page{Name: h.Name}
			p.W, p.H = measure(data)
			info.Pages = append(info.Pages, p)
			if coverName == "" || NaturalLess(h.Name, coverName) {
				coverName, info.Cover = h.Name, data
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.SliceStable(info.Pages, func(i, j int) bool { return NaturalLess(info.Pages[i].Name, info.Pages[j].Name) })
	return info, nil
}
