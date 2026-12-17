package comics

import (
	"archive/zip"
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func pngBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.White)
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func writeZip(t *testing.T, file string, entries map[string][]byte) {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range entries {
		w, _ := zw.Create(name)
		w.Write(data)
	}
	zw.Close()
	if err := os.WriteFile(file, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestInspectZip(t *testing.T) {
	file := filepath.Join(t.TempDir(), "book.cbr") // a zip with the wrong extension
	writeZip(t, file, map[string][]byte{
		"pages/10.png":           pngBytes(t, 20, 10),
		"pages/2.png":            pngBytes(t, 10, 15),
		"pages/1.png":            pngBytes(t, 10, 16),
		"__MACOSX/pages/._1.png": []byte("junk"),
		"pages/.hidden.png":      []byte("junk"),
		"notes.txt":              []byte("hello"),
		"ComicInfo.xml":          []byte(`<ComicInfo><Series>Saga</Series><Number>3</Number><Manga>YesAndRightToLeft</Manga></ComicInfo>`),
	})
	info, err := Inspect(file)
	if err != nil {
		t.Fatal(err)
	}
	if info.Format != Zip || len(info.Pages) != 3 {
		t.Fatalf("%+v", info)
	}
	want := []Page{{"pages/1.png", 10, 16}, {"pages/2.png", 10, 15}, {"pages/10.png", 20, 10}}
	for i, p := range want {
		if info.Pages[i] != p {
			t.Fatalf("page %d: %+v, want %+v", i, info.Pages[i], p)
		}
	}
	if info.ComicInfo == nil || info.ComicInfo.Series != "Saga" || !info.ComicInfo.RightToLeft() {
		t.Fatalf("%+v", info.ComicInfo)
	}
	if w, h := measure(info.Cover); w != 10 || h != 16 {
		t.Fatalf("cover %dx%d", w, h)
	}
	p := &Pages{CacheDir: t.TempDir()}
	data, name, err := p.Page(file, 2)
	if err != nil || name != "pages/10.png" {
		t.Fatal(name, err)
	}
	if w, _ := measure(data); w != 20 {
		t.Fatal("wrong page")
	}
	if _, _, err := p.Page(file, 3); err != ErrNoPage {
		t.Fatal(err)
	}
}

func TestInspectRejects(t *testing.T) {
	dir := t.TempDir()
	junk := filepath.Join(dir, "junk.cbz")
	os.WriteFile(junk, []byte("not an archive"), 0o644)
	if _, err := Inspect(junk); err != ErrNotComic {
		t.Fatal(err)
	}
	empty := filepath.Join(dir, "empty.cbz")
	writeZip(t, empty, map[string][]byte{"readme.txt": []byte("x")})
	if _, err := Inspect(empty); err != ErrNoPages {
		t.Fatal(err)
	}
}

func TestNaturalLess(t *testing.T) {
	cases := []struct {
		a, b string
		less bool
	}{
		{"2.jpg", "10.jpg", true},
		{"10.jpg", "2.jpg", false},
		{"Page 9", "page 10", true},
		{"a01", "a1", true},
		{"cover.jpg", "p001.jpg", true},
		{"abc", "abcd", true},
	}
	for _, c := range cases {
		if got := NaturalLess(c.a, c.b); got != c.less {
			t.Errorf("NaturalLess(%q, %q) = %v", c.a, c.b, got)
		}
	}
}

func TestParseName(t *testing.T) {
	f := func(n float64) *float64 { return &n }
	cases := []struct {
		in     string
		series string
		num    *float64
	}{
		{"Saga 001 (2012) (Digital) (Scanner)", "Saga", f(1)},
		{"One_Piece_v03", "One Piece", f(3)},
		{"Batman #12", "Batman", f(12)},
		{"Saga - Volume 3", "Saga", f(3)},
		{"Chainsaw Man Vol. 01 Ch. 003", "Chainsaw Man", f(1)},
		{"Solo Leveling - Chapter 110.5", "Solo Leveling", f(110.5)},
		{"Watchmen", "Watchmen", nil},
		{"[Group] Berserk v41", "Berserk", f(41)},
		{"X-Men 1 of 4", "X-Men", f(1)},
		{"2000 AD", "2000 AD", nil},
	}
	for _, c := range cases {
		series, num := ParseName(c.in)
		if series != c.series || (num == nil) != (c.num == nil) || (num != nil && *num != *c.num) {
			t.Errorf("ParseName(%q) = %q, %v; want %q, %v", c.in, series, deref(num), c.series, deref(c.num))
		}
	}
	if n := ParseNumber("12a"); n == nil || *n != 12 {
		t.Fatal(n)
	}
	if ParseNumber("abc") != nil {
		t.Fatal("abc")
	}
}

func deref(f *float64) any {
	if f == nil {
		return nil
	}
	return *f
}
