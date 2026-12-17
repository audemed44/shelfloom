package comics

import (
	"regexp"
	"strconv"
	"strings"
)

var (
	bracketed  = regexp.MustCompile(`\([^)]*\)|\[[^\]]*\]|\{[^}]*\}`)
	spaces     = regexp.MustCompile(`\s+`)
	numberMark = []*regexp.Regexp{
		regexp.MustCompile(`(?i)(?:^|[\s\-_.,])(?:vol(?:ume)?\.?|v|tome|t\.)\s*(\d+(?:\.\d+)?)\b`),
		regexp.MustCompile(`#\s*(\d+(?:\.\d+)?)\b`),
		regexp.MustCompile(`(?i)(?:^|[\s\-_.,])(?:ch(?:apter)?\.?|c|issue|no\.?|episode|ep\.?)\s*(\d+(?:\.\d+)?)\b`),
		regexp.MustCompile(`(?:^|\s)(\d+(?:\.\d+)?)(?:\s+of\s+\d+)?\s*$`),
	}
)

// CleanName turns a file name (without extension) into a readable title:
// underscores become spaces and bracketed tags like "(2012)" or
// "[Scanlator]" go.
func CleanName(stem string) string {
	s := strings.ReplaceAll(stem, "_", " ")
	if c := strings.TrimSpace(bracketed.ReplaceAllString(s, " ")); c != "" {
		s = c
	}
	return strings.TrimSpace(spaces.ReplaceAllString(s, " "))
}

// ParseName reads a series name and issue or volume number from a file
// name: "Saga 001 (2012)" is Saga #1, "One Piece v03" is One Piece 3,
// "Batman #12" is Batman 12. Number is nil when none is found; then series
// is the whole cleaned name.
func ParseName(stem string) (series string, number *float64) {
	clean := CleanName(stem)
	best := -1
	var num *float64
	for _, re := range numberMark {
		m := re.FindStringSubmatchIndex(clean)
		if m == nil {
			continue
		}
		if best == -1 || m[0] < best {
			if n, err := strconv.ParseFloat(clean[m[2]:m[3]], 64); err == nil {
				best = m[0]
				num = &n
			}
		}
	}
	if best == -1 {
		return clean, nil
	}
	series = strings.TrimRight(strings.TrimSpace(clean[:best]), " -_.,:")
	if series == "" {
		series = clean
	}
	return series, num
}

// ParseNumber reads a ComicInfo number like "12", "3.5" or "12a".
func ParseNumber(s string) *float64 {
	s = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "#"))
	end := 0
	for end < len(s) && (s[end] == '.' || isDigit(s[end])) {
		end++
	}
	if end == 0 {
		return nil
	}
	n, err := strconv.ParseFloat(strings.TrimRight(s[:end], "."), 64)
	if err != nil {
		return nil
	}
	return &n
}
