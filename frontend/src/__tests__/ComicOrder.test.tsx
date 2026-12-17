import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ComicOrder from '../pages/ComicOrder'

function comic(id: number, series: string, title: string) {
  return {
    id,
    series_id: id,
    series_name: series,
    title,
    number: 1,
    page_count: 10,
    current_page: 0,
    last_read_at: null,
    finished_at: null,
    version: 'v',
  }
}

const FF = comic(1, 'Fantastic Four', 'Fantastic Four v1')
const AV = comic(2, 'Avengers', 'Avengers v1')
const SW = comic(3, 'Secret Wars', 'Secret Wars v1')

function detail(comics: ReturnType<typeof comic>[]) {
  return {
    order: {
      id: 9,
      name: 'Hickman saga',
      comic_count: comics.length,
      finished_count: 0,
      pages_read: 0,
      page_total: comics.length * 10,
      covers: comics.slice(0, 3),
      next: comics[0] ?? null,
    },
    comics,
  }
}

describe('ComicOrder', () => {
  let original: typeof globalThis.fetch
  let saved: unknown[]

  beforeEach(() => {
    original = globalThis.fetch
    saved = []
    globalThis.fetch = vi.fn((url: unknown, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      let data: unknown = detail([FF, AV, SW])
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { comic_ids: number[] }
        saved.push(body)
        const all = [FF, AV, SW]
        data = detail(body.comic_ids.map((id) => all.find((c) => c.id === id)!))
      } else if (String(url).includes('/api/comics')) {
        data = { enabled: true, path: '', series: [], continue: [] }
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(data),
      } as Response)
    }) as unknown as typeof globalThis.fetch
  })

  afterEach(() => {
    globalThis.fetch = original
  })

  function renderPage() {
    render(
      <MemoryRouter initialEntries={['/comics/orders/9']}>
        <Routes>
          <Route path="/comics/orders/:id" element={<ComicOrder />} />
        </Routes>
      </MemoryRouter>
    )
  }

  it('lists the books in order and starts the reader inside the order', async () => {
    renderPage()
    await screen.findByTestId('order-item-1')
    const items = screen.getAllByTestId(/order-item-/)
    expect(items.map((i) => i.getAttribute('data-testid'))).toEqual([
      'order-item-1',
      'order-item-2',
      'order-item-3',
    ])
    expect(screen.getByTestId('order-read')).toHaveAttribute(
      'href',
      '/comics/1/read?order=9'
    )
  })

  it('saves the new order when a book moves down or is removed', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByTestId('order-item-1')
    await user.click(
      within(screen.getByTestId('order-item-1')).getByLabelText(/move .* down/i)
    )
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toEqual({ comic_ids: [2, 1, 3] })
    await waitFor(() =>
      expect(
        screen
          .getAllByTestId(/order-item-/)
          .map((i) => i.getAttribute('data-testid'))
      ).toEqual(['order-item-2', 'order-item-1', 'order-item-3'])
    )
    await user.click(
      within(screen.getByTestId('order-item-3')).getByLabelText(/remove/i)
    )
    await waitFor(() => expect(saved).toHaveLength(2))
    expect(saved[1]).toEqual({ comic_ids: [2, 1] })
  })
})
