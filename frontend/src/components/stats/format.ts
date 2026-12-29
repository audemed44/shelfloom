export interface ComicStats {
  total_reading_time_seconds: number
  pages_read: number
  sessions: number
  reading_days: number
  comics_read: number
  comics_finished: number
}

export interface StatsOverview {
  books_owned: number
  books_read: number
  total_reading_time_seconds: number
  total_pages_read: number
  sessions: number
  reading_days: number
  pages_per_hour: number | null
  first_session_date: string | null
  current_streak_days: number
}

export interface TimeSeriesEntry {
  date: string
  value: number
}

export interface StreakData {
  current: number
  longest: number
  last_read_date: string | null
  history: { start: string; end: string; days: number }[]
}

export interface DistributionData {
  by_hour: { hour: number; seconds: number }[]
  by_weekday: { weekday: number; seconds: number }[]
}

export interface AuthorEntry {
  author: string
  total_seconds: number
  session_count: number
}

export interface TagEntry {
  tag: string
  total_seconds: number
  session_count: number
}

export interface CompletedBook {
  book_id: string
  title: string
  author: string | null
  completed_at: string
  cover_path: string | null
}

export interface CalendarBook {
  /** A book id, or "comic-<id>" for a comic (with comic_series_id). */
  book_id: string
  title: string
  duration: number
  comic_series_id?: number
}

export interface CalendarDay {
  date: string
  books: CalendarBook[]
}

export type Granularity = 'day' | 'week' | 'month'
export type ValueKind = 'time' | 'count'

// Swiss palette: blues, neutrals and a single red
export const BOOK_COLOR_CLASSES = [
  'bg-primary',
  'bg-white',
  'bg-primary-300',
  'bg-neutral-500',
  'bg-primary-800',
  'bg-accent',
  'bg-neutral-300',
  'bg-primary-500/50',
]

export const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export function fmtSec(s: number): string {
  if (!s) return '0m'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const rem = m % 60
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`
}

export function daysAgo(isoDate: string): string {
  const then = new Date(`${isoDate}T00:00:00`)
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const n = Math.round((now.getTime() - then.getTime()) / 86400000)
  if (n <= 0) return 'Today'
  if (n === 1) return 'Yesterday'
  return `${n} days ago`
}

export function fmtDays(n: number): string {
  return `${n} ${n === 1 ? 'Day' : 'Days'}`
}

export function bookColorIdx(bookId: string): number {
  let h = 0
  for (let i = 0; i < bookId.length; i++)
    h = (h * 31 + bookId.charCodeAt(i)) & 0xffff
  return h % BOOK_COLOR_CLASSES.length
}

export function parseBucketDate(bucket: string): Date {
  return new Date(`${bucket}T00:00:00`)
}

/** Short axis label for a time-series bucket (days and weeks are ISO dates). */
export function fmtBucket(bucket: string, gran: Granularity): string {
  if (gran === 'month') {
    const [y, m] = bucket.split('-')
    return `${MONTH_NAMES[parseInt(m ?? '1', 10) - 1]} '${(y ?? '').slice(2)}`
  }
  const d = parseBucketDate(bucket)
  if (Number.isNaN(d.getTime())) return bucket
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Full label for a bucket, for readouts. */
export function fmtBucketLong(bucket: string, gran: Granularity): string {
  if (gran === 'month') {
    const [y, m] = bucket.split('-')
    return `${MONTH_NAMES[parseInt(m ?? '1', 10) - 1]} ${y}`
  }
  const d = parseBucketDate(bucket)
  if (Number.isNaN(d.getTime())) return bucket
  if (gran === 'week')
    return `Week of ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

// Tick steps for durations, in seconds: minutes up to hours up to hundreds of hours.
const TIME_STEPS = [
  60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 18000, 36000, 72000, 180000,
  360000, 720000, 1800000, 3600000,
]

/** A zero-based axis with at most `maxTicks` round steps above zero. */
export function niceScale(
  max: number,
  kind: ValueKind,
  maxTicks = 4
): { top: number; ticks: number[] } {
  if (max <= 0) {
    const top = kind === 'time' ? 3600 : 1
    return { top, ticks: [0, top] }
  }
  let step: number
  if (kind === 'time') {
    step =
      TIME_STEPS.find((s) => Math.ceil(max / s) <= maxTicks) ??
      Math.ceil(max / maxTicks / 3600) * 3600
  } else {
    const raw = max / maxTicks
    const mag = 10 ** Math.floor(Math.log10(raw))
    step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!)
  }
  const top = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let i = 0; i * step <= top; i++) ticks.push(i * step)
  return { top, ticks }
}

export function fmtTick(v: number, kind: ValueKind): string {
  if (kind === 'count')
    return v >= 10000 ? `${Math.round(v / 1000)}k` : v.toLocaleString()
  if (v === 0) return '0'
  if (v < 3600) return `${Math.round(v / 60)}m`
  const h = v / 3600
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`
}

export function fmtValue(v: number, kind: ValueKind): string {
  return kind === 'time' ? fmtSec(v) : Math.round(v).toLocaleString()
}

/** Evenly spaced indices for at most `max` axis labels. */
export function pickLabelIndices(n: number, max = 6): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i)
  const step = Math.ceil((n - 1) / (max - 1))
  const out: number[] = []
  for (let i = 0; i < n; i += step) out.push(i)
  // Always label the last bucket, in place of the pick before it: anything
  // closer than a full step overlaps on a phone.
  if (out[out.length - 1] !== n - 1) out[out.length - 1] = n - 1
  return out
}

export interface BarItem {
  key: string
  /** Short axis label. */
  label: string
  /** Full label for the readout. */
  detail: string
  value: number
}

/** Time-series buckets as bars, merging neighbours when there are too many to draw. */
export function seriesItems(
  data: TimeSeriesEntry[],
  granularity: Granularity,
  maxBars = 60
): BarItem[] {
  const chunk = Math.max(1, Math.ceil(data.length / maxBars))
  const out: BarItem[] = []
  for (let i = 0; i < data.length; i += chunk) {
    const part = data.slice(i, i + chunk)
    const first = part[0].date
    const last = part[part.length - 1].date
    out.push({
      key: first,
      label: fmtBucket(first, granularity),
      detail:
        part.length > 1
          ? `${granularity === 'week' ? 'Weeks of ' : ''}${fmtBucket(first, granularity)} – ${fmtBucket(last, granularity)}`
          : fmtBucketLong(first, granularity),
      value: part.reduce((s, d) => s + d.value, 0),
    })
  }
  return out
}
