import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import Home from '../pages/Home'
import { TestMemoryRouter } from '../test-utils/router'

const MOCK_BOOKS_RESPONSE = {
  items: [
    {
      id: 'book-1',
      title: 'The Way of Kings',
      author: 'Brandon Sanderson',
      format: 'epub',
      page_count: 1007,
      shelf_id: 1,
      shelf_name: 'Library',
      file_path: 'way-of-kings.epub',
      shelfloom_id: null,
      publisher: null,
      language: null,
      isbn: null,
      date_published: null,
      description: null,
      created_at: '',
      updated_at: '',
      reading_progress: 42,
      last_read: new Date(Date.now() - 86400_000).toISOString(),
    },
    {
      id: 'book-old',
      title: 'Abandoned Tome',
      author: 'Someone Else',
      format: 'epub',
      page_count: 300,
      shelf_id: 1,
      shelf_name: 'Library',
      file_path: 'abandoned.epub',
      shelfloom_id: null,
      publisher: null,
      language: null,
      isbn: null,
      date_published: null,
      description: null,
      created_at: '',
      updated_at: '',
      reading_progress: 3,
      last_read: '2026-01-02T10:00:00',
    },
  ],
  total: 2,
  page: 1,
  per_page: 5,
  pages: 1,
}

const MOCK_OVERVIEW = {
  books_owned: 25,
  books_read: 8,
  total_reading_time_seconds: 360000,
  total_pages_read: 5000,
  current_streak_days: 7,
}

const MOCK_HEATMAP = Array.from({ length: 365 }, (_, i) => {
  const d = new Date(new Date().getFullYear(), 0, i + 1)
  return {
    date: d.toISOString().slice(0, 10),
    seconds: i % 7 === 0 ? 3600 : 0,
  }
})

const MOCK_TIME_SERIES = [{ date: '2026-03-10', value: 5400 }]
const MOCK_PAGES_SERIES = [{ date: '2026-03-10', value: 120 }]

const MOCK_RECENT_SESSIONS = [
  {
    book_id: 'book-1',
    title: 'The Way of Kings',
    author: 'Brandon Sanderson',
    duration: 3600,
    pages_read: 40,
    start_time: new Date(Date.now() - 3600_000).toISOString(),
  },
  {
    book_id: 'book-2',
    title: 'Mistborn',
    author: 'Brandon Sanderson',
    duration: 1800,
    pages_read: 20,
    start_time: new Date(Date.now() - 86400_000).toISOString(),
  },
]

const MOCK_SERIALS_DASHBOARD = [
  {
    id: 7,
    title: 'The Wandering Inn',
    author: 'pirateaba',
    cover_path: null,
    status: 'ongoing',
    total_chapters: 20,
    live_chapter_count: 20,
    stubbed_chapter_count: 0,
    fetched_count: 12,
    new_chapter_count: 2,
    latest_chapter_title: 'Chapter 20',
    latest_chapter_date: '2026-03-10T00:00:00Z',
    last_checked_at: '2026-03-10T00:00:00Z',
    fetch_state: 'idle',
  },
]

const MOCK_READY = {
  items: [
    {
      serial_id: 7,
      title: 'The Wandering Inn',
      author: 'pirateaba',
      cover_path: null,
      status: 'ongoing',
      last_volume: {
        id: 3,
        volume_number: 2,
        name: null,
        book_id: 'vol-2',
        chapter_end: 54,
        progress: 100,
        last_read_at: '2026-11-11T21:39:23',
      },
      finished: true,
      waiting_chapters: 17,
      fetched_chapters: 17,
      waiting_words: 49451,
      estimated_minutes: 54,
      next_start: 55,
      next_end: 71,
      latest_chapter_date: '2026-11-30T00:00:00',
      planned_volume_id: null,
    },
  ],
  builds: [],
  words_per_minute: 930,
}

const MOCK_BATCH_STATUS = {
  state: 'idle',
  total_serials: 0,
  processed_serials: 0,
  current_serial_id: null,
  started: 0,
  already_running: 0,
  noop: 0,
  failed: 0,
  new_chapters: 0,
  started_at: null,
  finished_at: null,
  error: null,
}

const MOCK_COMIC = {
  id: 5,
  series_id: 2,
  series_name: 'Avengers',
  title: 'Avengers by Hickman v1',
  number: 1,
  page_count: 100,
  current_page: 9,
  last_read_at: '2026-03-10T00:00:00',
  finished_at: null,
  version: 'v1',
}

const MOCK_COMIC_ORDER = {
  id: 3,
  name: 'Hickman saga',
  comic_count: 3,
  finished_count: 1,
  pages_read: 150,
  page_total: 300,
  covers: [],
  next: MOCK_COMIC,
}

const MOCK_GOAL = {
  year: new Date().getFullYear(),
  target: 30,
  completed: 0,
  expected_by_now: 5,
  status: 'behind',
  remaining: 30,
  per_month_needed: 3,
}

let comicsOn = false
let comicSession = false

function mockFetch(url: string, init?: RequestInit): Promise<Response> {
  let data: unknown = null
  const method = init?.method?.toUpperCase() ?? 'GET'

  if (url.includes('/api/comic-orders'))
    data = comicsOn ? [MOCK_COMIC_ORDER] : []
  else if (url.includes('/api/comics'))
    data = {
      enabled: comicsOn,
      path: '/comics',
      series: [],
      continue: comicsOn
        ? [
            MOCK_COMIC,
            { ...MOCK_COMIC, id: 6, series_name: 'Saga', current_page: 9 },
          ]
        : [],
    }

  if (url.includes('/api/books')) data = MOCK_BOOKS_RESPONSE
  else if (url.includes('/api/stats/goal/')) data = MOCK_GOAL
  else if (url.includes('/api/stats/overview')) data = MOCK_OVERVIEW
  else if (url.includes('/api/stats/heatmap')) data = MOCK_HEATMAP
  else if (url.includes('/api/stats/reading-time')) data = MOCK_TIME_SERIES
  else if (url.includes('/api/stats/pages')) data = MOCK_PAGES_SERIES
  else if (url.includes('/api/stats/recent-sessions'))
    data = comicSession
      ? [
          {
            book_id: null,
            comic_id: 5,
            title: 'Avengers by Hickman v1',
            author: 'Avengers',
            duration: 900,
            pages_read: 0,
            start_time: new Date(Date.now() - 60_000).toISOString(),
          },
          ...MOCK_RECENT_SESSIONS,
        ]
      : MOCK_RECENT_SESSIONS
  else if (url.includes('/api/serials/fetch-pending-status'))
    data = MOCK_BATCH_STATUS
  else if (url.includes('/api/serials/dashboard')) data = MOCK_SERIALS_DASHBOARD
  else if (url.includes('/api/serials/ready')) data = MOCK_READY
  else if (url.includes('/volumes/next') && method === 'POST')
    data = { serial_id: 7, state: 'running' }
  else if (url.includes('/api/serials/fetch-pending') && method === 'POST')
    data = { ...MOCK_BATCH_STATUS, state: 'running', total_serials: 1 }
  else if (url.includes('/chapters/fetch-pending') && method === 'POST')
    data = {
      status: 'started',
      new_chapters: 0,
      pending_count: 3,
      job: {
        serial_id: 7,
        state: 'running',
        start: 13,
        end: 15,
        total: 3,
        started_at: '2026-03-10T00:00:00Z',
      },
    }

  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  } as Response)
}

async function renderHome() {
  render(
    <TestMemoryRouter>
      <Home />
    </TestMemoryRouter>
  )

  await screen.findByText('25 books in library')
  await screen.findByText('1h 30m')
  await waitFor(() => {
    expect(
      screen.queryByTestId('currently-reading-card') ??
        screen.queryByText(/nothing in progress/i)
    ).not.toBeNull()
  })
}

describe('Home', () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  let originalFetch: typeof globalThis.fetch

  beforeEach(() => {
    comicsOn = false
    comicSession = false
    originalFetch = globalThis.fetch
    fetchSpy = vi.fn((url: unknown, init?: RequestInit) =>
      mockFetch(String(url), init)
    )
    globalThis.fetch = fetchSpy as unknown as typeof globalThis.fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('renders the dashboard heading', async () => {
    await renderHome()
    expect(
      screen.getByRole('heading', { name: /dashboard/i })
    ).toBeInTheDocument()
  })

  it('shows currently reading card when book is in progress', async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByTestId('currently-reading-card')).toBeInTheDocument()
      expect(screen.getAllByText('The Way of Kings').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Brandon Sanderson').length).toBeGreaterThan(0)
      expect(screen.getByText('42%')).toBeInTheDocument()
    })
  })

  it('tucks books not opened for months under paused', async () => {
    await renderHome()
    expect(screen.getAllByTestId('currently-reading-card')).toHaveLength(1)
    expect(screen.queryByText('Abandoned Tome')).not.toBeInTheDocument()
    const toggle = screen.getByTestId('paused-toggle')
    expect(toggle).toHaveTextContent('1 paused')
    fireEvent.click(toggle)
    expect(screen.getByText('Abandoned Tome')).toBeInTheDocument()
  })

  it('lists serials ready to read and makes the next volume', async () => {
    await renderHome()
    const row = await screen.findByTestId('ready-row')
    expect(row).toHaveTextContent('Finished Volume 2')
    expect(row).toHaveTextContent('17 new chapters')
    expect(row).toHaveTextContent('~54m')
    expect(row).toHaveTextContent('Ch. 55–71')
    fireEvent.click(screen.getByRole('button', { name: /make volume 3/i }))
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/api/serials/7/volumes/next'),
        expect.objectContaining({ method: 'POST' })
      )
    )
  })

  it('continues an EPUB straight into the web reader', async () => {
    await renderHome()
    const action = await screen.findByTestId('hero-book-action')
    expect(action).toHaveTextContent('Read')
    expect(action).toHaveAttribute('href', '/books/book-1/read')
  })

  it('shows empty state when no books in progress', async () => {
    fetchSpy.mockImplementation((url) => {
      if (String(url).includes('/api/books')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              items: [],
              total: 0,
              page: 1,
              per_page: 5,
              pages: 0,
            }),
        } as Response)
      }
      return mockFetch(String(url))
    })

    await renderHome()
    await waitFor(() =>
      expect(screen.getByText(/nothing in progress/i)).toBeInTheDocument()
    )
  })

  it('shows streak from overview', async () => {
    await renderHome()
    await waitFor(() =>
      expect(screen.getByText('7 Day Streak')).toBeInTheDocument()
    )
  })

  it('shows library totals in status row', async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText('25 books in library')).toBeInTheDocument()
      expect(screen.getByText('8 completed')).toBeInTheDocument()
    })
  })

  it('shows recent activity feed', async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getAllByTestId('activity-item').length).toBeGreaterThan(0)
      expect(screen.getByText('Mistborn')).toBeInTheDocument()
    })
  })

  it('shows this week stat cards', async () => {
    await renderHome()
    await waitFor(() =>
      expect(screen.getAllByText('This Week').length).toBeGreaterThan(0)
    )
    // 5400 seconds = 1h 30m
    expect(await screen.findByText('1h 30m')).toBeInTheDocument()
    // 120 pages
    expect(await screen.findByText('120')).toBeInTheDocument()
  })

  it('starts the dashboard pending batch from the header action', async () => {
    await renderHome()
    fireEvent.click(screen.getByRole('button', { name: /fetch all pending/i }))

    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            String(url).includes('/api/serials/fetch-pending') &&
            (init as RequestInit | undefined)?.method === 'POST'
        )
      ).toBe(true)
    )
  })

  it('starts a per-serial pending fetch from the dashboard card', async () => {
    await renderHome()
    fireEvent.click(screen.getByRole('button', { name: /fetch pending/i }))

    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            String(url).includes('/api/serials/7/chapters/fetch-pending') &&
            (init as RequestInit | undefined)?.method === 'POST'
        )
      ).toBe(true)
    )
  })

  it('shows this year against the reading goal', async () => {
    await renderHome()
    const goal = await screen.findByTestId('goal-stat')
    await waitFor(() => expect(goal).toHaveTextContent('/30'))
    expect(goal).toHaveTextContent('Behind pace')
    expect(goal).toHaveAttribute(
      'href',
      `/stats/year/${new Date().getFullYear()}`
    )
  })

  it('lists comic reading sessions in recent activity', async () => {
    comicSession = true
    await renderHome()
    const row = (await screen.findByText('Avengers by Hickman v1')).closest('a')
    expect(row).toHaveAttribute('href', '/comics/5/read')
  })

  it('shows comics and reading orders when comics are on', async () => {
    comicsOn = true
    await renderHome()
    const section = await screen.findByTestId('home-comics')
    expect(section).toHaveTextContent('Hickman saga')
    expect(section).toHaveTextContent('next: Avengers #1')
    // The order's next book isn't listed again as a comic in progress.
    expect(section).toHaveTextContent('Page 10 of 100')
    expect(screen.getAllByTestId(/^comic-\d+$/)).toHaveLength(1)
    expect(screen.getByTestId('comic-order-3')).toHaveAttribute(
      'href',
      '/comics/orders/3'
    )
  })

  it('leaves the comics section out when comics are off', async () => {
    await renderHome()
    expect(screen.queryByTestId('home-comics')).toBeNull()
  })
})
