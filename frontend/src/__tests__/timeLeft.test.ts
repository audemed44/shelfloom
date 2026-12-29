import { describe, expect, it } from 'vitest'
import type { TimeLeftBook } from '../types/timeLeft'
import { finishBy, fmtLeft, pickForSitting } from '../utils/timeLeft'

const NOW = new Date(2026, 11, 30, 12) // a Wednesday
const book = (
  id: string,
  minutes: number,
  over: Partial<TimeLeftBook> = {}
): TimeLeftBook => ({
  book_id: id,
  title: id,
  author: null,
  cover_path: null,
  readable: true,
  progress: 50,
  seconds_left: minutes * 60,
  last_read: '2026-12-29T10:00:00',
  ...over,
})

describe('time left', () => {
  it('rounds more the longer it is', () => {
    expect(fmtLeft(20)).toBe('1m')
    expect(fmtLeft(48 * 60)).toBe('48m')
    expect(fmtLeft(212 * 60)).toBe('3h 30m')
    expect(fmtLeft(400 * 60)).toBe('6h 30m')
  })

  it('says when a book will be done at the recent pace', () => {
    expect(finishBy(1800, 3600, NOW)).toBe('today')
    expect(finishBy(5400, 3600, NOW)).toBe('tomorrow')
    expect(finishBy(3 * 3600, 3600, NOW)).toBe('by Friday')
    expect(finishBy(11 * 3600, 3600, NOW)).toBe('by Jan 9')
    expect(finishBy(60 * 3600, 3600, NOW)).toBeNull()
    expect(finishBy(3600, 60, NOW)).toBeNull()
  })

  it('picks books that fit, then the ones being read', () => {
    const data = {
      daily_seconds: 3600,
      reading: [
        book('long', 200),
        book('nearly', 25),
        book('paused', 10, { last_read: '2026-01-01T10:00:00' }),
        book('longer', 400),
      ],
      short: [book('novella', 28), book('tiny', 5)],
    }
    const ids = (m: number) =>
      pickForSitting(data, m * 60, NOW).map((b) => b.book_id)
    expect(ids(30)).toEqual(['nearly', 'novella', 'long'])
    expect(ids(20)).toEqual(['long', 'nearly', 'longer'])
  })
})
