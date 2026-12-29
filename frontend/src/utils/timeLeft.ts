import type { TimeLeft, TimeLeftBook } from '../types/timeLeft'
import { parseUtc } from './time'

/** "3h 30m": rounded, as the estimate is no better than that. */
export function fmtLeft(seconds: number): string {
  const step = seconds < 3600 ? 1 : seconds < 5 * 3600 ? 5 : 30
  const m = Math.max(1, Math.round(seconds / 60 / step) * step)
  if (m < 60) return `${m}m`
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`
}

/**
 * When a book will be finished at the recent pace ("today", "by Friday",
 * "by Jan 14"), or null when there's too little reading to say or it's more
 * than a month away.
 */
export function finishBy(
  seconds: number,
  dailySeconds: number,
  now: Date
): string | null {
  if (dailySeconds < 300) return null
  const days = Math.ceil(seconds / dailySeconds) - 1
  if (days > 30) return null
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  return `by ${d.toLocaleDateString(
    'en-US',
    days < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' }
  )}`
}

const SHOWN = 3
const RECENT_DAYS = 60

/**
 * Three books for a sitting: up to two that can be finished in it (books in
 * progress first, then a short unread one, a different one each day), and
 * the books last read for the rest.
 */
export function pickForSitting(
  data: TimeLeft,
  seconds: number,
  now: Date
): TimeLeftBook[] {
  const recent = data.reading.filter(
    (b) =>
      b.last_read &&
      now.getTime() - parseUtc(b.last_read).getTime() < RECENT_DAYS * 86400000
  )
  const fits = (b: TimeLeftBook) => b.seconds_left <= seconds
  // Books that only fill a sliver of the sitting are poor suggestions.
  const short = data.short.filter(
    (b) => fits(b) && b.seconds_left >= seconds / 3
  )
  const day = Math.floor(now.getTime() / 86400000)
  const unread = short.length > 0 ? [short[day % short.length]] : []
  const finish = [...recent.filter(fits), ...unread].slice(0, SHOWN - 1)
  return [...finish, ...recent.filter((b) => !fits(b))].slice(0, SHOWN)
}
