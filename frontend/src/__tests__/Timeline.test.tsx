import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Timeline from '../components/stats/Timeline'
import { TestMemoryRouter } from '../test-utils/router'

const sitting = (id: number, title: string, over = {}) => ({
  book_id: `b-${title}`,
  comic_id: null,
  comic_series_id: null,
  title,
  author: 'A. Writer',
  cover_path: null,
  start_time: '2026-03-10T10:00:00',
  seconds: 1800,
  pages_read: 32,
  brief: false,
  started: false,
  sessions: [
    {
      id,
      start_time: '2026-03-10T10:00:00',
      duration: 1830,
      pages_read: 32,
      source: 'stats_db',
      edited: false,
    },
  ],
  ...over,
})

const PAGE_1 = {
  days: [
    {
      date: '2026-03-10',
      seconds: 1820,
      sittings: [
        sitting(1, 'Alpha', { started: true }),
        sitting(2, 'Beta', { seconds: 20, brief: true }),
      ],
      finished: [
        { book_id: 'f', title: 'Gamma', author: null, cover_path: null },
      ],
    },
    {
      date: '2026-03-06',
      seconds: 1800,
      sittings: [sitting(3, 'Alpha')],
      finished: [],
    },
  ],
  next_until: '2026-03-05',
}
const PAGE_2 = {
  days: [
    {
      date: '2026-02-20',
      seconds: 600,
      sittings: [
        sitting(9, 'Saga 1', {
          book_id: null,
          comic_id: 4,
          comic_series_id: 7,
        }),
      ],
      finished: [],
    },
  ],
  next_until: null,
}

describe('Timeline', () => {
  const originalFetch = globalThis.fetch
  let calls: { method: string; url: string; body: unknown }[]

  beforeEach(() => {
    calls = []
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({
        method,
        url,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      })
      let data: unknown = []
      if (url.includes('/api/stats/timeline'))
        data = url.includes('until=2026-03-05') ? PAGE_2 : PAGE_1
      else if (url.includes('/api/stats/calendar'))
        data = [
          {
            date: '2026-03-10',
            books: [{ book_id: 'b1', title: 'Alpha', duration: 5400 }],
          },
        ]
      return Promise.resolve({
        ok: true,
        status: method === 'DELETE' ? 204 : 200,
        json: () => Promise.resolve(data),
      } as Response)
    }) as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  const show = async (path = '/stats/timeline') => {
    render(
      <TestMemoryRouter initialEntries={[path]}>
        <Timeline />
      </TestMemoryRouter>
    )
    return screen.findAllByTestId('timeline-day')
  }

  it('lists days with sittings, finished books and gaps', async () => {
    const [first] = await show()
    expect(first).toHaveTextContent('March 10')
    expect(first).toHaveTextContent('Finished Gamma')
    expect(within(first).getByTestId('sitting')).toHaveTextContent('32 pages')
    expect(first).toHaveTextContent('Started')
    expect(first).toHaveTextContent('Also opened 1 title briefly')
    expect(screen.getByTestId('timeline-gap')).toHaveTextContent(
      '3 days without reading'
    )
  })

  it('loads earlier days', async () => {
    await show()
    await userEvent.click(screen.getByTestId('timeline-more'))
    await waitFor(() =>
      expect(screen.getAllByTestId('timeline-day')).toHaveLength(3)
    )
    expect(screen.queryByTestId('timeline-more')).not.toBeInTheDocument()
    expect(screen.getByText('February 2026')).toBeInTheDocument()
  })

  it('sends only what was corrected', async () => {
    const [first] = await show()
    await userEvent.click(within(first).getByText('Alpha'))
    await userEvent.click(within(first).getByRole('button', { name: /^Edit/ }))
    const minutes = screen.getByTestId('session-minutes')
    expect(minutes).toHaveValue(30)
    await userEvent.clear(minutes)
    await userEvent.type(minutes, '12')
    await userEvent.click(screen.getByTestId('session-save'))
    await waitFor(() =>
      expect(screen.queryByTestId('session-modal')).not.toBeInTheDocument()
    )
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: '/api/sessions/1',
      body: { duration: 720 },
    })
  })

  it('deletes a session and brings it back', async () => {
    const [first] = await show()
    await userEvent.click(within(first).getByText('Alpha'))
    await userEvent.click(
      within(first).getByRole('button', { name: /^Delete/ })
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(screen.queryByText('Session deleted')).not.toBeInTheDocument()
    )
    const changes = calls.filter((c) => c.method !== 'GET')
    expect(changes.map((c) => `${c.method} ${c.url}`)).toEqual([
      'DELETE /api/sessions/1',
      'POST /api/sessions/1/restore',
    ])
  })

  it('jumps to a day of the calendar', async () => {
    await show('/stats/timeline?day=2026-03-20')
    expect(calls.some((c) => c.url.includes('until=2026-03-20'))).toBe(true)
    expect(await screen.findByTestId('month-totals')).toHaveTextContent(
      '1h 30m'
    )
    await userEvent.click(screen.getByRole('button', { name: / 10: 1 book$/ }))
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('until=2026-03-10'))).toBe(true)
    )
    await userEvent.click(screen.getByText('Back to latest'))
    await waitFor(() =>
      expect(screen.queryByText('Back to latest')).not.toBeInTheDocument()
    )
  })
})
