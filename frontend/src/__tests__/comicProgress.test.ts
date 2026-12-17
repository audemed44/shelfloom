import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComicProgressSaver } from '../comics/progress'
import { comicNumber, comicProgress } from '../comics/urls'

describe('ComicProgressSaver', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ finished_at: null }),
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('saves only the last page after the reader settles', async () => {
    const saver = new ComicProgressSaver(7, 500)
    saver.set(1)
    saver.set(2)
    saver.set(3)
    expect(fetchMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/comics/7/progress')
    expect(JSON.parse(init.body)).toEqual({ page: 3 })
  })

  it('flushes at once when the page is hidden', async () => {
    const saver = new ComicProgressSaver(7, 500)
    saver.set(4)
    await saver.flush(true)
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true)
    // Nothing left to send.
    await saver.flush(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the page to retry after a failure', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    const onError = vi.fn()
    const saver = new ComicProgressSaver(7, 500)
    saver.onError = onError
    saver.set(5)
    await saver.flush()
    expect(onError).toHaveBeenCalled()
    await saver.flush()
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ page: 5 })
  })
})

describe('comic labels', () => {
  it('formats numbers', () => {
    expect(comicNumber(null)).toBe('')
    expect(comicNumber(12)).toBe('#12')
    expect(comicNumber(3.5)).toBe('#3.5')
  })

  it('reports progress', () => {
    const base = {
      page_count: 10,
      current_page: 4,
      finished_at: null,
      last_read_at: '2026-01-01T00:00:00',
    }
    expect(comicProgress(base)).toBe(0.5)
    expect(comicProgress({ ...base, last_read_at: null })).toBe(0)
    expect(comicProgress({ ...base, finished_at: '2026-01-02T00:00:00' })).toBe(
      1
    )
  })
})
