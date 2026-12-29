# Shelfloom

Self-hosted book library manager with deep KOReader integration and rich reading statistics. Only meant for my own personal use and it is perpetually in development.

## Screenshots

<table>
  <tr>
    <td colspan="3"><img src="docs/screenshots/home-desktop.png" alt="Home dashboard on desktop" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/book-desktop.png" alt="Book detail page with the series shelf" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/library-desktop.png" alt="Library grid on desktop" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/search-desktop.png" alt="Quick search matching books by genre" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/stats-desktop.png" alt="Reading stats" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/home-serials-desktop.png" alt="Web serials row on the home dashboard with new-chapter badges and fetch buttons" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/serials-desktop.png" alt="Web serials list" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/serial-chapters-desktop.png" alt="Serial chapter list loading more chapters as you scroll" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/reader-desktop.png" alt="EPUB web reader" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/reader-sync-koreader-to-web.png" alt="A page read in KOReader and the web reader continuing from it" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/serial-ebook-volumes.png" alt="Published ebooks linked to a serial as its first volumes, ahead of generated volumes" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/volume-suggestions-desktop.png" alt="Book-length volume suggestions of 500 to 600 pages for a web serial" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/series-merge-banner.png" alt="Serial page offering to merge the ebooks' existing series into the serial's series" /></td>
  </tr>
  <tr>
    <td colspan="3"><img src="docs/screenshots/settings-desktop.png" alt="Settings" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/home-mobile.png" alt="Home dashboard on mobile" /></td>
    <td><img src="docs/screenshots/book-mobile.png" alt="Book detail page on mobile" /></td>
    <td><img src="docs/screenshots/library-mobile.png" alt="Library on mobile" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/search-mobile.png" alt="Quick search on mobile" /></td>
    <td><img src="docs/screenshots/stats-mobile.png" alt="Reading stats on mobile" /></td>
    <td><img src="docs/screenshots/serial-mobile.png" alt="Web serial detail on mobile" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/reader-mobile.png" alt="Web reader on mobile" /></td>
  </tr>
</table>

Shelfloom can also be installed to your phone's home screen (Add to Home Screen) and opened full screen like an app. Press <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd> or <kbd>/</kbd> anywhere to search.

## Quick Start (Docker)

### Using the pre-built image (recommended)

Images are published automatically to GHCR on every push to `main` and on version tags (`v*`).

Copy the example compose file and edit it for your machine:

```bash
cp docker-compose.example.yml docker-compose.yml
```

The tracked example file is `docker-compose.example.yml`. Your local
`docker-compose.yml` is ignored so machine-specific paths do not keep showing up
as unstaged changes.

Example:

```yaml
services:
  shelfloom:
    image: ghcr.io/audemed44/shelfloom:latest
    ports:
      - "8000:8000"
    volumes:
      - ./.data:/data
      - ./.data/books:/books
      - ./.data/comics:/comics
    restart: unless-stopped
```

Then:

```bash
mkdir -p .data/books .data/covers .data/comics
docker compose up -d
```

To pin to a specific release, use a version tag instead of `latest`:

```yaml
image: ghcr.io/audemed44/shelfloom:v1.0.0
```

### Building from source

```bash
git clone https://github.com/audemed44/shelfloom.git
cd shelfloom

mkdir -p .data/books .data/covers .data/comics

# Start the container (builds the image locally)
docker compose up -d --build
```

Open **http://localhost:8000** — the setup wizard will guide you through creating your first shelf.

### Volumes

The default `docker-compose.example.yml` uses a `.data/` directory in the repo root:

| Host path       | Container path | Purpose                   |
| --------------- | -------------- | ------------------------- |
| `./.data`       | `/data`        | Database and cover images |
| `./.data/books` | `/books`       | Book files (your shelf)   |
| `./.data/comics` | `/comics`     | Comics (CBZ and CBR files) |

### Link back to Foyer

Set `HOMEPAGE_URL` to your [Foyer](https://github.com/audemed44/foyer)
address (e.g. `https://home.example.com`) to get a link back to it at the top
of the sidebar, and in the **More** menu on phones.

### Add books from Z-Library

With a Z-Library account set (`SHELFLOOM_ZLIBRARY_EMAIL` and
`SHELFLOOM_ZLIBRARY_PASSWORD`), the Library page gets a **Z-Library** button:
search by title, author or ISBN, and **Add to library** downloads the EPUB or
PDF into the default shelf. Details the file lacks (author, ISBN, year,
description, cover) are filled in from Z-Library, then the book opens in the
editor to set its series, genres and tags. Each add uses one of the account's
daily downloads; a book whose file is already in the library is not downloaded
again.

Z-Library has no official API: Shelfloom uses the one its apps use, which can
change. Its domain moves too: **Settings → Z-Library** lists its published
domains together with the current list Z-Library's own API gives out, checks
which ones answer from your server, and lets you switch domain or add a new
one. Take new domains only from Z-Library's own
channels: lookalike domains exist to steal account passwords.
`SHELFLOOM_ZLIBRARY_DOMAIN` is only the starting choice (`HTTPS_PROXY` is
honoured if the server needs a proxy).

### AI recommendations

With an [OpenRouter](https://openrouter.ai) API key set (`OPENROUTER_API_KEY`),
**For You** (in the sidebar, or **More** on phones) suggests what to read:

- **Read next** picks from the unread books in your library: the next book of
  each series and unread standalones. The top picks also show on Home.
- **Discover** suggests books and web serials you don't have, optionally
  searching the web (Royal Road, Reddit, Goodreads, Scribble Hub, Novel
  Updates) to find newer and lesser-known ones. Books link to a Z-Library
  search, Royal Road serials to Royal Road.

The model is told what you read, grouped by series and web serial: ratings,
reading time, when you last read it, DNFs, genres and tags, the serials you
follow and your feedback on earlier picks (not for me, read it, doesn't exist,
saved). Reviews and highlights are only sent when allowed in **Settings →
Recommendations**, which is also where the model is picked (any OpenRouter
model; the default is Google's Gemini 3.8 Flash) and weekly refreshes are
turned on. A refresh sends about 10k tokens per list and costs a cent or a few;
each run's tokens, searches and cost are shown under the list.

### KOReader Sync and the web reader

Shelfloom runs a sync server for KOReader's built-in **Progress sync** plugin, and has a web reader for EPUBs (the **Read** button on a book). Both share one reading position per book, so you can read a chapter in the browser and pick up on your e-reader, or the other way round. No KOReader plugin is needed.

1. In KOReader, open a book and go to **Tools → Progress sync → Custom sync server**. Enter `http://<your-host>:8000/api/kosync` (Settings → KOReader Sync shows the exact address).
2. **Register / Login**, with a new account or one created in Settings → KOReader Sync.
3. Turn on **Automatically keep documents in sync**. Under **Sync behavior**, "Sync to a newer state: Silently" and "Sync to an older state: Prompt" work well. Leave **Document matching method** on Binary.

Books are matched by file, so this works however the files reach the device (Syncthing, USB, OPDS). Positions follow a book when its file changes, including when a web serial volume is rebuilt with chapters added. The web reader converts positions to KOReader's own format; `frontend/scripts/koreader-xpointer-check` checks that conversion against KOReader's engine.

### Comics

The **Comics** section reads comics, manga and webtoons in the browser, with its
own series and reading progress (comics stay out of the book library, stats and
KOReader). Mount a folder at `/comics` (or set `SHELFLOOM_COMICS_PATH`) and put
`.cbz` and `.cbr` files in it, one folder per series; files at the top of the
folder are grouped by the series in their `ComicInfo.xml` or their file name
("Saga 001 (2012).cbz" is Saga #1). Files can also be added from the page.
New files are picked up with the library scan, or straight away with **Rescan**.

The reader turns pages with a swipe, a tap on either side, the arrow keys or the
trackpad, and zooms with a pinch or a double tap. Each series reads left to
right, right to left (manga; picked automatically from `ComicInfo.xml`) or as one
vertical strip (webtoons; picked when the pages are long strips), and can be
switched in the reader's settings. On a wide screen two pages sit side by side,
with the cover and double-page spreads on their own. Progress is saved as you
read, and finishing a book offers the next one.

A **reading order** strings books from different series into one run, for
example Fantastic Four vol 1 and 2, then Avengers vol 1 and 2, then Secret Wars.
Make one with *New order* on the Comics page, add books from any series and
reorder them. Opened from an order, the reader's next and previous book follow
it, and the order shows on the home page with the next book to read.

CBR (RAR) books are unpacked into `/data/comic-cache` when opened, keeping the
six most recently read; zip-based CBZ files are read in place.

### KOReader `.sdr` Reading Data

Place `.sdr` folders alongside their book files in your books directory. Shelfloom will automatically import highlights, bookmarks, and reading sessions during shelf scans.

If you have a KOReader `statistics.sqlite3` file, mount it into the container and provide the path when triggering a scan via the API.

## Reading stats

Stats has four tabs: an overview, a timeline, trends, and time per author and tag.

![Timeline of reading sessions, with a calendar](docs/screenshots/timeline-desktop.png)

The timeline lists every day's reading, newest first; the calendar and the year
beside it jump to a day. Open an entry to correct its sessions (time, pages,
start, or the book it belongs to) or delete one. Corrections and deletions stay
when KOReader sends the same sessions again.

Home estimates the time left in each book from your own pace, and *Time to
Read* suggests what fits in the time you have.

## Logs

Shelfloom writes one JSON object per line on stderr, for
[Logbook](https://github.com/audemed44/logbook) to collect: every request
(failures as errors, changes at info, plain reads at debug) and its
background jobs with how long they took: library scans (logged when they
change something or fail), serial checks and recommendation runs. A
message repeated more than 20 times a minute is held back and counted, at
most 600 lines a minute get out, and long values are cut at 4 KB, so a
failing Shelfloom can't flood the disk. Docker's own copy is capped in
compose (`logging:`, 3 × 10 MB).

## Development

Shelfloom is a Go server (`cmd/shelfloom`, `internal/`) that serves the API
and the built React frontend (`frontend/`), with SQLite for storage.
Requirements: Go (see `go.mod`), Node 20+, and `poppler-utils` for PDFs.

```bash
npm install            # root dev tools and the frontend
npm run dev            # Go server on :8000 (data in .data/) and Vite on :5173
```

### Tests

```bash
npm test               # go test + vitest
npm run lint           # gofmt + go vet, eslint
```

### Configuration

| Variable | Default | |
| --- | --- | --- |
| `SHELFLOOM_DB_PATH` | `/data/shelfloom.db` | Database file |
| `SHELFLOOM_COVERS_DIR` | `/data/covers` | Cover images |
| `SHELFLOOM_LISTEN` | `:8000` | Listen address |
| `SHELFLOOM_SCAN_INTERVAL` | `300` | Seconds between library scans |
| `SHELFLOOM_COMICS_PATH` | `/comics` | Comics folder; the Comics section is off while it doesn't exist |
| `SHELFLOOM_SERIAL_CHECK_INTERVAL` | `86400` | Seconds between web serial update checks |
| `SHELFLOOM_FLARESOLVERR_URL` | | [FlareSolverr](https://github.com/FlareSolverr/FlareSolverr) address (e.g. `http://flaresolverr:8191`) for serial sites behind a bot check; Royal Road needs it |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` (`SHELFLOOM_LOG_LEVEL` still works) |
| `LOG_FORMAT` | `json` | `text` for reading in a terminal |
| `HOMEPAGE_URL` | | Foyer address for the sidebar link |
| `SHELFLOOM_ZLIBRARY_EMAIL` | | Z-Library account email |
| `SHELFLOOM_ZLIBRARY_PASSWORD` | | Z-Library account password |
| `SHELFLOOM_ZLIBRARY_DOMAIN` | `z-library.hn` | Z-Library domain until one is picked in Settings |
| `OPENROUTER_API_KEY` | | OpenRouter key for recommendations (`SHELFLOOM_OPENROUTER_API_KEY` wins if both are set) |
| `SHELFLOOM_OPENROUTER_MODEL` | `google/gemini-3.8-flash` | Model until one is picked in Settings |
| `SHELFLOOM_OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | OpenRouter API address (a proxy or test server) |
| `TZ` | | Time zone stats are grouped in |

Royal Road sits behind Cloudflare and Anubis bot checks, which a plain HTTP
client can't pass. With `SHELFLOOM_FLARESOLVERR_URL` set, pages that answer
with a check are fetched through FlareSolverr's browser instead. Shelfloom
keeps one session open while it works and closes it after two idle minutes,
since an open session uses about 1 GB of RAM (an idle FlareSolverr about
50 MB). Without it, those serials show a bot-check error.

Databases from the earlier Python-based releases open as they are, as long as
that release had upgraded them to its last migration (it does so on start).
