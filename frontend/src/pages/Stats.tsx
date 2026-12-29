import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useApi } from '../hooks/useApi'
import { getBookCoverUrl } from '../utils/bookCover'
import {
  BarChart,
  Bars,
  DayOfWeekChart,
  GranularityToggle,
  HorizontalBar,
  TimeOfDayHistogram,
} from '../components/stats/charts'
import {
  MONTH_NAMES,
  daysAgo,
  fmtDays,
  fmtSec,
  seriesItems,
} from '../components/stats/format'
import type {
  AuthorEntry,
  ComicStats,
  CompletedBook,
  DistributionData,
  Granularity,
  StatsOverview,
  StreakData,
  TagEntry,
  TimeSeriesEntry,
} from '../components/stats/format'
import Timeline from '../components/stats/Timeline'

type Tab = 'overview' | 'timeline' | 'trends' | 'books'
type DatePreset = '30d' | '1y' | 'all'

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'trends', label: 'Trends' },
  { id: 'books', label: 'Books' },
]

const DATE_PRESETS: { id: DatePreset; label: string }[] = [
  { id: '30d', label: 'Last 30 Days' },
  { id: '1y', label: 'Last Year' },
  { id: 'all', label: 'All Time' },
]

const GRID =
  'grid grid-cols-12 gap-px border border-white/[0.14] bg-white/[0.14]'

/** `&from=` for the preset: the start of the day 29 (or 364) days ago, so the
 * range is exactly 30 (or 365) days including today. */
function buildFromParam(preset: DatePreset): string {
  if (preset === 'all') return ''
  const from = new Date()
  from.setHours(0, 0, 0, 0)
  from.setDate(from.getDate() - (preset === '30d' ? 29 : 364))
  return `&from=${encodeURIComponent(from.toISOString())}`
}

function ReadingHabits({
  overview,
  rangeDays,
}: {
  overview: StatsOverview | null
  rangeDays: number | null
}) {
  if (!overview) return <p className="text-xs text-white/50">Loading…</p>
  const days = overview.reading_days ?? 0
  const sessions = overview.sessions ?? 0
  const secs = overview.total_reading_time_seconds
  const share = rangeDays ? Math.min(100, (days / rangeDays) * 100) : null
  const rows: { label: string; value: string; sub?: string }[] = [
    {
      label: 'Days read',
      value: rangeDays ? `${days} of ${rangeDays}` : String(days),
      sub: share !== null ? `${Math.round(share)}% of days` : undefined,
    },
    {
      label: 'Per reading day',
      value: days ? fmtSec(Math.round(secs / days)) : '—',
    },
    {
      label: 'Per session',
      value: sessions ? fmtSec(Math.round(secs / sessions)) : '—',
      sub: `${sessions.toLocaleString()} session${sessions === 1 ? '' : 's'}`,
    },
  ]
  return (
    <div data-testid="reading-habits">
      {share !== null && (
        <div className="mb-5 h-1.5 bg-white/10" aria-hidden>
          <div className="h-full bg-primary" style={{ width: `${share}%` }} />
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="text-[11px] font-semibold tracking-widest text-white/55">
              {r.label.toUpperCase()}
            </dt>
            <dd className="mt-1 text-2xl font-extrabold tracking-tight tabular-nums">
              {r.value}
            </dd>
            {r.sub && <dd className="text-[11px] text-white/55">{r.sub}</dd>}
          </div>
        ))}
      </dl>
    </div>
  )
}

function fmtCompletedDate(val: string): string {
  if (!val) return ''
  // Handle "2026-03-01 10:30:00" (SQLite space-separated) as well as ISO
  const d = new Date(val.replace(' ', 'T'))
  if (isNaN(d.getTime())) return ''
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function CompletedBooksCarousel({ books }: { books: CompletedBook[] }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const scroll = (dir: number) => {
    scrollRef.current?.scrollBy({ left: dir * 300, behavior: 'smooth' })
  }
  if (books.length === 0) return null
  return (
    <div className="flex items-start gap-2">
      <button
        onClick={() => scroll(-1)}
        className="hidden sm:block shrink-0 mt-[52px] p-2 border border-white/10 text-white/55 hover:text-white hover:border-white/30 transition-colors"
        aria-label="Scroll left"
      >
        <ChevronLeft size={14} />
      </button>
      <div
        ref={scrollRef}
        className="flex-1 flex gap-4 overflow-x-auto pb-1"
        style={{ scrollbarWidth: 'none' }}
      >
        {books.map((book) => (
          <Link
            key={book.book_id}
            to={`/books/${book.book_id}`}
            className="shrink-0 w-[96px] group"
          >
            <div className="w-[96px] h-[144px] bg-white/5 mb-2 border border-white/10 group-hover:border-primary transition-colors overflow-hidden">
              <img
                src={getBookCoverUrl(book.book_id, book.cover_path)}
                alt={book.title}
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            </div>
            <p className="text-[11px] font-bold leading-tight line-clamp-2 w-[96px]">
              {book.title}
            </p>
            {book.author && (
              <p className="text-[11px] text-white/55 normal-case truncate w-[96px]">
                {book.author}
              </p>
            )}
            {book.completed_at && (
              <p className="text-[11px] text-primary-400 font-bold normal-case mt-0.5">
                {fmtCompletedDate(book.completed_at)}
              </p>
            )}
          </Link>
        ))}
      </div>
      <button
        onClick={() => scroll(1)}
        className="hidden sm:block shrink-0 mt-[52px] p-2 border border-white/10 text-white/55 hover:text-white hover:border-white/30 transition-colors"
        aria-label="Scroll right"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  )
}

/** Comic reading in the range: its time is in the totals above too. */
function ComicsBlock({ comics }: { comics: ComicStats }) {
  const items = [
    { label: 'Time Reading', value: fmtSec(comics.total_reading_time_seconds) },
    { label: 'Pages Turned', value: comics.pages_read.toLocaleString() },
    { label: 'Comics Finished', value: String(comics.comics_finished) },
    { label: 'Days With Comics', value: String(comics.reading_days) },
  ]
  return (
    <div className="col-span-12 bg-black p-4 sm:p-6" data-testid="comic-stats">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold tracking-tight">Comics</h3>
        <Link
          to="/comics"
          className="inline-flex min-h-11 items-center text-xs font-semibold text-white/60 hover:text-white"
        >
          Open comics
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
        {items.map((m) => (
          <div key={m.label}>
            <p className="mb-1 text-[11px] font-black tracking-widest text-white/55">
              {m.label}
            </p>
            <p className="text-2xl font-extrabold tracking-tighter tabular-nums sm:text-4xl">
              {m.value}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs normal-case text-white/50">
        Comic reading time is included in the totals and the streak; books
        finished and pages read count books only.
      </p>
    </div>
  )
}

/** Everything the ranged tabs need from the range picker. */
interface RangeProps {
  preset: DatePreset
  /** `?from=…`, or empty for all time. */
  rangeQuery: string
  /** The same as a further parameter, `&from=…`. */
  fromParam: string
  granularity: Granularity
  setGranularity: (g: Granularity) => void
}

function OverviewTab({
  preset,
  rangeQuery,
  fromParam,
  granularity,
  setGranularity,
}: RangeProps) {
  const { data: overview } = useApi<StatsOverview>(
    `/api/stats/overview${rangeQuery}`
  )
  const { data: readingTimeData } = useApi<TimeSeriesEntry[]>(
    `/api/stats/reading-time?granularity=${granularity}${fromParam}`
  )
  const readingTime = readingTimeData ?? []
  const { data: streaks } = useApi<StreakData>('/api/stats/streaks')
  const { data: completedData } = useApi<CompletedBook[]>(
    `/api/stats/books-completed${rangeQuery}`
  )
  const completed = completedData ?? []
  const { data: comics } = useApi<ComicStats>(`/api/stats/comics${rangeQuery}`)

  // Days the range covers, for per-week and days-read figures. "All time"
  // runs from the first recorded session to today.
  const rangeDays = useMemo((): number | null => {
    if (preset === '30d') return 30
    if (preset === '1y') return 365
    if (!overview?.first_session_date) return null
    const first = new Date(`${overview.first_session_date}T00:00:00`)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return Math.max(
      1,
      Math.round((today.getTime() - first.getTime()) / 86400000) + 1
    )
  }, [preset, overview])

  const weeks = rangeDays ? Math.max(rangeDays / 7, 1) : null
  const metrics = [
    {
      label: 'Books Finished',
      value: overview !== null ? String(overview.books_read) : null,
      sub: overview ? `${overview.books_owned} in your library` : undefined,
    },
    {
      label: 'Reading Time',
      value:
        overview !== null ? fmtSec(overview.total_reading_time_seconds) : null,
      sub:
        overview && weeks
          ? `${fmtSec(Math.round(overview.total_reading_time_seconds / weeks))} a week`
          : undefined,
    },
    {
      label: 'Pages Read',
      value:
        overview !== null ? overview.total_pages_read.toLocaleString() : null,
      sub:
        overview?.reading_days != null
          ? `on ${overview.reading_days} day${overview.reading_days === 1 ? '' : 's'}`
          : 'pages read',
    },
    {
      label: 'Speed',
      value:
        overview?.pages_per_hour != null
          ? `${Math.round(overview.pages_per_hour)} p/h`
          : overview !== null
            ? '—'
            : null,
      sub: 'pages per hour',
    },
  ]

  return (
    <div className={GRID}>
      {/* Key metrics */}
      {metrics.map(({ label, value, sub }, i) => (
        <div
          key={i}
          className="col-span-6 min-w-0 bg-black p-4 sm:p-6 lg:col-span-3"
          data-testid="metric-card"
        >
          <p className="mb-1 text-[11px] font-black tracking-widest text-white/55">
            {label}
          </p>
          <h2 className="truncate text-3xl font-extrabold tracking-tighter tabular-nums sm:text-5xl">
            {value ?? '—'}
          </h2>
          {sub && (
            <p className="mt-2 text-xs font-bold normal-case text-white/55 sm:mt-3">
              {sub}
            </p>
          )}
        </div>
      ))}

      {/* Reading time bar chart — full row */}
      <div className="col-span-12 bg-black p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="mb-1 text-lg font-bold tracking-tight">
              Reading Time
            </h3>
            <p className="text-xs normal-case text-white/55">
              Per {granularity}
            </p>
          </div>
          <GranularityToggle value={granularity} onChange={setGranularity} />
        </div>
        <BarChart
          data={readingTime}
          granularity={granularity}
          height={200}
          data-testid="reading-time-chart"
        />
      </div>

      {/* Streaks row — across all your reading, not just this range */}
      <div className="col-span-12 bg-black p-4 sm:p-6">
        <div className="flex gap-10 sm:gap-12">
          <div>
            <p className="mb-1 text-[11px] font-black tracking-widest text-white/55">
              Current Streak
            </p>
            <p className="text-3xl font-extrabold tracking-tighter tabular-nums sm:text-5xl">
              {streaks !== null ? fmtDays(streaks.current) : '—'}
            </p>
            {streaks?.last_read_date && (
              <p className="mt-1 text-xs text-white/55">
                Last read {daysAgo(streaks.last_read_date).toLowerCase()}
              </p>
            )}
          </div>
          <div>
            <p className="mb-1 text-[11px] font-black tracking-widest text-white/55">
              Longest Streak
            </p>
            <p className="text-3xl font-extrabold tracking-tighter tabular-nums sm:text-5xl">
              {streaks !== null ? fmtDays(streaks.longest) : '—'}
            </p>
          </div>
        </div>
      </div>

      {comics && (comics.sessions > 0 || comics.comics_finished > 0) && (
        <ComicsBlock comics={comics} />
      )}

      {/* Books completed */}
      {completed.length > 0 && (
        <div className="col-span-12 bg-black p-4 sm:p-6">
          <h3 className="mb-6 text-lg font-bold tracking-tight">
            Books Finished
          </h3>
          <CompletedBooksCarousel books={completed} />
        </div>
      )}

      <div className="col-span-12 bg-black p-4 sm:p-6">
        <h3 className="mb-6 text-lg font-bold tracking-tight">
          Reading Habits
        </h3>
        <ReadingHabits overview={overview} rangeDays={rangeDays} />
      </div>
    </div>
  )
}

/** Reading time per month of one year, with its quarters. */
function YearByMonth({ monthly }: { monthly: TimeSeriesEntry[] }) {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const firstYear = Number(monthly[0]?.date.slice(0, 4) ?? thisYear)
  const months = MONTH_NAMES.map(
    (_, m) =>
      monthly.find(
        (d) => d.date === `${year}-${String(m + 1).padStart(2, '0')}`
      )?.value ?? 0
  )
  const arrow =
    'grid size-11 place-items-center text-white/60 enabled:hover:text-white disabled:opacity-25'
  return (
    <div
      className="col-span-12 bg-black p-4 sm:p-6"
      data-testid="year-by-month"
    >
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-lg font-bold tracking-tight">{year} by Month</h3>
        <div className="-mr-3 flex">
          <button
            onClick={() => setYear((y) => y - 1)}
            disabled={year <= firstYear}
            className={arrow}
            aria-label="Previous year"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            onClick={() => setYear((y) => y + 1)}
            disabled={year >= thisYear}
            className={arrow}
            aria-label="Next year"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <Bars
        items={months.map((value, m) => ({
          key: String(m),
          label: MONTH_NAMES[m],
          detail: `${MONTH_NAMES[m]} ${year}`,
          value,
        }))}
        kind="time"
        height={160}
        labelIndices={[0, 3, 6, 9, 11]}
      />
      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 border-t border-white/[0.14] pt-4">
        {[0, 1, 2, 3].map((q) => (
          <div key={q}>
            <dt className="text-xs text-white/55">Q{q + 1}</dt>
            <dd className="text-base font-extrabold tracking-tight tabular-nums sm:text-2xl">
              {fmtSec(
                months.slice(q * 3, q * 3 + 3).reduce((a, b) => a + b, 0)
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function StreakHistoryBadges({
  history,
  longest,
}: {
  history: { start: string; end: string; days: number }[]
  longest: number
}) {
  const [page, setPage] = useState(0)
  const PER_PAGE = 12
  const sorted = useMemo(
    () => [...history].sort((a, b) => b.days - a.days),
    [history]
  )
  const totalPages = Math.ceil(sorted.length / PER_PAGE)
  const items = sorted.slice(page * PER_PAGE, (page + 1) * PER_PAGE)

  // Runs from other years carry the year, so they can't be mistaken for this one's.
  const thisYear = new Date().getFullYear()
  const fmtRunDate = (s: string) => {
    const d = new Date(s + 'T00:00:00')
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(d.getFullYear() !== thisYear ? { year: 'numeric' } : {}),
    })
  }

  return (
    <div className="col-span-12 bg-black p-4 sm:p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-bold tracking-tight">Streak History</h3>
        {totalPages > 1 && (
          <div className="flex items-center gap-1 text-[11px] font-bold text-white/55">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              aria-label="Longer streaks"
              className="grid size-11 place-items-center hover:text-white disabled:opacity-20 transition-colors"
            >
              <ChevronLeft size={14} />
            </button>
            <span>
              {page + 1} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page === totalPages - 1}
              aria-label="Shorter streaks"
              className="grid size-11 place-items-center hover:text-white disabled:opacity-20 transition-colors"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {items.map((run, i) => {
          const isMax = run.days === longest
          return (
            <div
              key={i}
              className={`px-3 py-2 border ${isMax ? 'border-primary text-primary' : 'border-white/10 text-white/50'}`}
            >
              <p className="text-sm font-black">{run.days}d</p>
              <p className="text-[11px] font-bold text-white/50 normal-case">
                {fmtRunDate(run.start)} – {fmtRunDate(run.end)}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TrendsTab({
  rangeQuery,
  fromParam,
  granularity,
  setGranularity,
}: RangeProps) {
  const { data: pages } = useApi<TimeSeriesEntry[]>(
    `/api/stats/pages?granularity=${granularity}${fromParam}`
  )
  const { data: monthly } = useApi<TimeSeriesEntry[]>(
    '/api/stats/reading-time?granularity=month'
  )
  const { data: distribution } = useApi<DistributionData>(
    `/api/stats/distribution${rangeQuery}`
  )
  const { data: streaks } = useApi<StreakData>('/api/stats/streaks')
  const pageItems = useMemo(
    () => seriesItems(pages ?? [], granularity),
    [pages, granularity]
  )
  return (
    <div className={GRID}>
      <div className="col-span-12 bg-black p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold tracking-tight">Pages Read</h3>
          <GranularityToggle value={granularity} onChange={setGranularity} />
        </div>
        <Bars
          items={pageItems}
          kind="count"
          height={180}
          data-testid="pages-bars"
        />
      </div>
      <div className="col-span-12 bg-black p-4 sm:p-6 md:col-span-6">
        <h3 className="mb-4 text-lg font-bold tracking-tight">Time of Day</h3>
        {distribution && <TimeOfDayHistogram data={distribution.by_hour} />}
      </div>
      <div className="col-span-12 bg-black p-4 sm:p-6 md:col-span-6">
        <h3 className="mb-4 text-lg font-bold tracking-tight">Day of Week</h3>
        {distribution && <DayOfWeekChart data={distribution.by_weekday} />}
      </div>
      <YearByMonth monthly={monthly ?? []} />
      {streaks && streaks.history.length > 0 && (
        <StreakHistoryBadges
          history={streaks.history}
          longest={streaks.longest}
        />
      )}
      <p className="col-span-12 bg-black px-4 py-3 text-xs text-white/50 sm:px-6">
        The year and the streaks aren&apos;t limited to the range above.
      </p>
    </div>
  )
}

const BARS_SHOWN = 10

function TimeBars({
  title,
  items,
  empty,
}: {
  title: string
  items: { label: string; seconds: number }[] | null
  empty: string
}) {
  const [all, setAll] = useState(false)
  const max = Math.max(1, ...(items ?? []).map((i) => i.seconds))
  const shown = all ? (items ?? []) : (items ?? []).slice(0, BARS_SHOWN)
  return (
    <div className="col-span-12 bg-black p-4 sm:p-6 md:col-span-6">
      <h3 className="mb-6 text-lg font-bold tracking-tight">{title}</h3>
      {items?.length === 0 && <p className="text-sm text-white/50">{empty}</p>}
      <div className="space-y-4">
        {shown.map((i) => (
          <HorizontalBar
            key={i.label}
            label={i.label}
            value={i.seconds}
            max={max}
          />
        ))}
      </div>
      {!all && (items?.length ?? 0) > BARS_SHOWN && (
        <button
          onClick={() => setAll(true)}
          className="mt-4 min-h-11 text-sm font-semibold text-primary-400 hover:text-white"
        >
          Show all {items?.length}
        </button>
      )}
    </div>
  )
}

function BooksTab({ rangeQuery }: { rangeQuery: string }) {
  const { data: byAuthor } = useApi<AuthorEntry[]>(
    `/api/stats/by-author${rangeQuery}`
  )
  const { data: byTag } = useApi<TagEntry[]>(`/api/stats/by-tag${rangeQuery}`)
  return (
    <div className={GRID}>
      <TimeBars
        title="Reading by Author"
        items={
          byAuthor?.map((a) => ({
            label: a.author,
            seconds: a.total_seconds,
          })) ?? null
        }
        empty="No reading in this period."
      />
      <TimeBars
        title="Reading by Tag"
        items={
          byTag?.map((t) => ({ label: t.tag, seconds: t.total_seconds })) ??
          null
        }
        empty="No tagged books read in this period."
      />
    </div>
  )
}

export default function Stats() {
  const { tab: tabParam } = useParams()
  const tab = TABS.find((t) => t.id === tabParam)?.id ?? 'overview'
  const [granularity, setGranularity] = useState<Granularity>('day')
  const [preset, setPreset] = useState<DatePreset>('30d')
  const fromParam = useMemo(() => buildFromParam(preset), [preset])
  const range: RangeProps = {
    preset,
    fromParam,
    rangeQuery: fromParam ? `?${fromParam.slice(1)}` : '',
    granularity,
    setGranularity,
  }

  return (
    <div className="mx-auto min-h-screen max-w-[1600px]">
      <header className="flex items-center justify-between gap-4 px-4 pb-3 pt-4 sm:px-6 lg:px-10 lg:pb-6 lg:pt-10">
        <h1
          className="text-3xl font-extrabold leading-none tracking-tighter sm:text-7xl"
          data-testid="stats-heading"
        >
          Reading Stats
        </h1>
        <Link
          to={`/stats/year/${new Date().getFullYear()}`}
          className="flex min-h-11 shrink-0 items-center gap-2 text-xs font-semibold text-white/70 transition-colors hover:text-white sm:border sm:border-white/25 sm:px-4 sm:hover:bg-white sm:hover:text-black"
          data-testid="year-in-review-link"
        >
          Year in review <ArrowRight size={13} />
        </Link>
      </header>

      <nav
        className="sticky top-0 z-30 flex border-y-2 border-white bg-black sm:px-6 lg:px-10"
        aria-label="Stats sections"
      >
        {TABS.map((t) => (
          <Link
            key={t.id}
            to={t.id === 'overview' ? '/stats' : `/stats/${t.id}`}
            replace
            data-testid={`tab-${t.id}`}
            aria-current={tab === t.id ? 'page' : undefined}
            className={`-mt-[2px] flex min-h-12 flex-1 items-center justify-center border-t-[3px] px-1 text-sm font-semibold transition-colors sm:flex-none sm:px-5 ${
              tab === t.id
                ? 'border-primary text-white'
                : 'border-transparent text-white/55 hover:text-white'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="min-w-0 px-4 py-4 sm:px-6 lg:px-10 lg:py-8">
        {tab !== 'timeline' && (
          <div
            className="mb-4 flex border border-white/25 sm:w-fit"
            role="group"
            aria-label="Date range"
          >
            {DATE_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPreset(p.id)}
                data-testid={`preset-${p.id}`}
                aria-pressed={preset === p.id}
                className={`min-h-11 flex-1 whitespace-nowrap px-3 text-xs font-semibold transition-colors sm:flex-none sm:px-5 ${
                  preset === p.id
                    ? 'bg-primary text-white'
                    : 'text-white/65 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        {tab === 'overview' && <OverviewTab {...range} />}
        {tab === 'timeline' && <Timeline />}
        {tab === 'trends' && <TrendsTab {...range} />}
        {tab === 'books' && <BooksTab rangeQuery={range.rangeQuery} />}
      </div>
    </div>
  )
}
