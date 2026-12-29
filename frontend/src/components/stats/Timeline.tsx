import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  CalendarDays,
  ChevronDown,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  Trophy,
  X,
} from 'lucide-react'
import { api } from '../../api/client'
import { useApi } from '../../hooks/useApi'
import { useDebounce } from '../../hooks/useDebounce'
import { getBookCoverUrl } from '../../utils/bookCover'
import { plural } from '../../utils/plural'
import { dayStart, daysBetween, isoDay, parseUtc } from '../../utils/time'
import type { HeatmapEntry } from '../ReadingHeatmap'
import { CoverImage } from '../shared/CoverFallback'
import type { CalendarDay } from './format'
import { fmtSec } from './format'
import MonthCalendar from './MonthCalendar'
import SessionModal from './SessionModal'
import type { EditableSession, PickedBook } from './SessionModal'
import YearMonths from './YearMonths'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TimelineSession {
  id: number
  start_time: string
  duration: number
  pages_read: number | null
  source: string
  edited: boolean
}

interface Sitting {
  book_id: string | null
  comic_id: number | null
  comic_series_id: number | null
  title: string
  author: string | null
  cover_path: string | null
  start_time: string
  seconds: number
  pages_read: number
  brief: boolean
  started: boolean
  sessions: TimelineSession[]
}

interface TimelineDay {
  date: string
  seconds: number
  sittings: Sitting[]
  finished: {
    book_id: string
    title: string
    author: string | null
    cover_path: string | null
  }[]
}

interface TimelinePage {
  days: TimelineDay[]
  next_until: string | null
}

type ModalState =
  | { kind: 'add'; day?: string }
  | { kind: 'edit'; session: EditableSession; book?: PickedBook }

interface Actions {
  edit: (session: EditableSession, book?: PickedBook) => void
  remove: (session: EditableSession) => void
}

const PAGE_DAYS = 14
const MAX_DAYS = 60 // the most the server gives at once
const UNDO_MS = 8000

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function fmtTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function fmtDay(day: string): string {
  const today = isoDay(new Date())
  const text = dayStart(day).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  const ago = daysBetween(day, today)
  if (ago === 0) return `Today, ${text.split(', ')[1]}`
  if (ago === 1) return `Yesterday, ${text.split(', ')[1]}`
  return text
}

function fmtMonth(day: string): string {
  return dayStart(day).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  })
}

/** "45s" for the sessions too short to show in minutes. */
function fmtShort(s: number): string {
  return s < 60 ? `${s}s` : fmtSec(s)
}

function sittingLink(s: Sitting): string | null {
  if (s.book_id) return `/books/${s.book_id}`
  if (s.comic_series_id) return `/comics/series/${s.comic_series_id}`
  return null
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function SittingRow({
  sitting,
  actions,
}: {
  sitting: Sitting
  actions: Actions
}) {
  const [open, setOpen] = useState(false)
  const s = sitting
  const link = sittingLink(s)
  const cover = s.book_id
    ? getBookCoverUrl(s.book_id, s.cover_path)
    : `/api/comics/${s.comic_id}/cover`
  const iconButton =
    'grid size-11 place-items-center text-white/55 transition-colors hover:text-white'
  return (
    <li
      className="border-b border-white/[0.08] last:border-b-0"
      data-testid="sitting"
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
      >
        <span className="relative h-14 w-10 shrink-0 overflow-hidden bg-white/5">
          <CoverImage
            src={cover}
            title=""
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-semibold leading-snug text-white sm:line-clamp-1">
            {s.title}
          </span>
          <span className="mt-0.5 block truncate text-xs text-white/50">
            {fmtTime(parseUtc(s.start_time))}
            {s.pages_read > 0 && ` · ${plural(s.pages_read, 'page')}`}
            {s.started && (
              <span className="font-semibold text-primary-400"> · Started</span>
            )}
          </span>
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-white">
          {fmtShort(s.seconds)}
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-white/40 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="mb-3 border-l-2 border-primary pl-3 sm:ml-[52px]">
          {s.sessions.map((x) => {
            const session = { ...x, comic: s.book_id === null }
            const at = fmtTime(parseUtc(x.start_time))
            return (
              <div key={x.id} className="flex items-center">
                <p className="min-w-0 flex-1 text-xs text-white/65">
                  <span className="font-semibold tabular-nums text-white">
                    {at}
                  </span>{' '}
                  · {fmtShort(x.duration)}
                  {!!x.pages_read && ` · ${plural(x.pages_read, 'page')}`}
                  {x.edited && ' · edited'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    actions.edit(
                      session,
                      s.book_id ? { id: s.book_id, title: s.title } : undefined
                    )
                  }
                  className={iconButton}
                  aria-label={`Edit the ${at} session`}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => actions.remove(session)}
                  className={`${iconButton} hover:!text-red-400`}
                  aria-label={`Delete the ${at} session`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            )
          })}
          {link && (
            <Link
              to={link}
              className="inline-flex min-h-10 items-center text-xs font-semibold text-primary-400 hover:text-white"
            >
              {s.book_id ? 'Open book' : 'Open comic'}
            </Link>
          )}
        </div>
      )}
    </li>
  )
}

/** Books opened for less than a minute, folded into a line. */
function BriefRow({
  sittings,
  only,
  actions,
}: {
  sittings: Sitting[]
  only: boolean
  actions: Actions
}) {
  const [open, setOpen] = useState(false)
  const count = new Set(sittings.map((s) => s.book_id ?? `c${s.comic_id}`)).size
  return (
    <li data-testid="brief">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 text-left text-xs text-white/50 hover:text-white"
      >
        <Eye size={14} className="shrink-0" />
        {only ? 'Opened' : 'Also opened'} {plural(count, 'title')} briefly
        <ChevronDown
          size={14}
          className={`ml-auto transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <ul>
          {sittings.map((s) => (
            <SittingRow key={s.sessions[0].id} sitting={s} actions={actions} />
          ))}
        </ul>
      )}
    </li>
  )
}

function DayBlock({
  day,
  actions,
  onAdd,
}: {
  day: TimelineDay
  actions: Actions
  onAdd: (day: string) => void
}) {
  const [allFinished, setAllFinished] = useState(false)
  const sittings = day.sittings.filter((s) => !s.brief)
  const brief = day.sittings.filter((s) => s.brief)
  // Marking many books as read in one go shouldn't fill the page.
  const finished = allFinished ? day.finished : day.finished.slice(0, 3)
  return (
    <section data-testid="timeline-day">
      <div className="flex items-center gap-2 border-b border-white/25">
        <h3 className="min-w-0 flex-1 text-sm font-bold">{fmtDay(day.date)}</h3>
        {day.seconds > 0 && (
          <span className="text-sm font-bold tabular-nums">
            {fmtShort(day.seconds)}
          </span>
        )}
        <button
          type="button"
          onClick={() => onAdd(day.date)}
          className="-mr-3 grid size-11 place-items-center text-white/50 hover:text-white"
          aria-label={`Add a session on ${fmtDay(day.date)}`}
        >
          <Plus size={16} />
        </button>
      </div>
      <ul>
        {finished.map((f) => (
          <li key={f.book_id} className="border-b border-white/[0.08]">
            <Link
              to={`/books/${f.book_id}`}
              className="flex min-h-11 items-center gap-2 py-2 text-sm hover:bg-white/[0.04]"
              data-testid="finished"
            >
              <Trophy size={14} className="shrink-0 text-primary-400" />
              <span className="min-w-0">
                <span className="text-primary-400">Finished</span>{' '}
                <span className="font-semibold">{f.title}</span>
              </span>
            </Link>
          </li>
        ))}
        {day.finished.length > finished.length && (
          <li>
            <button
              type="button"
              onClick={() => setAllFinished(true)}
              className="min-h-11 text-xs font-semibold text-white/60 hover:text-white"
            >
              {day.finished.length - finished.length} more finished
            </button>
          </li>
        )}
        {sittings.map((s) => (
          <SittingRow
            key={`${s.book_id ?? 'c'}${s.sessions[0].id}`}
            sitting={s}
            actions={actions}
          />
        ))}
        {brief.length > 0 && (
          <BriefRow
            sittings={brief}
            only={sittings.length === 0}
            actions={actions}
          />
        )}
      </ul>
    </section>
  )
}

function Gap({ newer, older }: { newer: string; older: string }) {
  const days = daysBetween(older, newer) - 1
  if (days < 1) return null
  return (
    <p
      className="flex items-center gap-3 text-xs text-white/45"
      data-testid="timeline-gap"
    >
      <span className="h-px flex-1 bg-white/10" />
      {plural(days, 'day')} without reading
      <span className="h-px flex-1 bg-white/10" />
    </p>
  )
}

// ---------------------------------------------------------------------------
// Feed data
// ---------------------------------------------------------------------------

/** The days up to `until`, more of them on request. */
function useTimeline(until: string | null, q: string) {
  const [days, setDays] = useState<TimelineDay[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  // Answers to an older question are dropped.
  const ticket = useRef(0)

  const fetchPage = useCallback(
    (from: string | null, limit: number) => {
      const params = new URLSearchParams({ limit: String(limit) })
      if (from) params.set('until', from)
      if (q) params.set('q', q)
      return api.get<TimelinePage>(`/api/stats/timeline?${params}`)
    },
    [q]
  )

  const load = useCallback(
    async (limit: number) => {
      const mine = ++ticket.current
      setLoadingMore(false)
      try {
        const page = await fetchPage(until, limit)
        if (mine !== ticket.current) return
        setDays(page?.days ?? [])
        setNext(page?.next_until ?? null)
        setError(false)
      } catch {
        if (mine === ticket.current) setError(true)
      }
    },
    [fetchPage, until]
  )

  useEffect(() => {
    void load(PAGE_DAYS)
  }, [load])

  const more = useCallback(async () => {
    if (!next || loadingMore) return
    const mine = ticket.current
    setLoadingMore(true)
    try {
      const page = await fetchPage(next, PAGE_DAYS)
      if (mine !== ticket.current) return
      setDays((d) => [...(d ?? []), ...(page?.days ?? [])])
      setNext(page?.next_until ?? null)
      setError(false)
    } catch {
      if (mine === ticket.current) setError(true)
    } finally {
      if (mine === ticket.current) setLoadingMore(false)
    }
  }, [fetchPage, next, loadingMore])

  const count = days?.length ?? 0
  const reload = useCallback(
    () => load(Math.min(MAX_DAYS, Math.max(PAGE_DAYS, count + 1))),
    [load, count]
  )

  return { days, hasMore: next !== null, error, loadingMore, more, reload }
}

// ---------------------------------------------------------------------------
// Timeline tab
// ---------------------------------------------------------------------------

export default function Timeline() {
  const [params, setParams] = useSearchParams()
  const day = /^\d{4}-\d\d-\d\d$/.test(params.get('day') ?? '')
    ? params.get('day')
    : null
  const [query, setQuery] = useState(params.get('q') ?? '')
  const q = useDebounce(query.trim(), 300)
  const { days, hasMore, error, loadingMore, more, reload } = useTimeline(
    day,
    q
  )

  const [rev, setRev] = useState(0)
  const [modal, setModal] = useState<ModalState | null>(null)
  const [undo, setUndo] = useState<EditableSession | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [showCalendar, setShowCalendar] = useState(false)
  const topRef = useRef<HTMLDivElement>(null)

  const shownFrom = day ? dayStart(day) : new Date()
  const [cal, setCal] = useState({
    year: shownFrom.getFullYear(),
    month: shownFrom.getMonth() + 1,
  })
  const { data: calendarDays } = useApi<CalendarDay[]>(
    `/api/stats/calendar?year=${cal.year}&month=${cal.month}&_k=${rev}`
  )
  const { data: heatmap } = useApi<HeatmapEntry[]>(
    `/api/stats/heatmap?year=${cal.year}&_k=${rev}`
  )

  const stepMonth = (by: number) =>
    setCal(({ year, month }) => {
      const d = new Date(year, month - 1 + by, 1)
      return { year: d.getFullYear(), month: d.getMonth() + 1 }
    })

  const goTo = (to: string | null) => {
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        if (to) n.set('day', to)
        else n.delete('day')
        return n
      },
      { replace: true }
    )
    setShowCalendar(false)
    topRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const changed = useCallback(() => {
    setRev((r) => r + 1)
    void reload()
  }, [reload])

  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [undo])

  const sessionPath = (s: EditableSession) =>
    `/api/${s.comic ? 'comic-sessions' : 'sessions'}/${s.id}`

  const actions: Actions = {
    edit: (session, book) => setModal({ kind: 'edit', session, book }),
    remove: async (session) => {
      setFailed(null)
      try {
        await api.delete(sessionPath(session))
        setUndo(session)
        changed()
      } catch {
        setFailed('Could not delete the session.')
      }
    },
  }
  const restore = async () => {
    if (!undo) return
    setFailed(null)
    try {
      await api.post(`${sessionPath(undo)}/restore`)
      setUndo(null)
      changed()
    } catch {
      setFailed('Could not bring the session back.')
    }
  }

  // Older days load as the end comes into view; the button works without.
  const moreRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = moreRef.current
    if (!el || error || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && void more(),
      { rootMargin: '400px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [more, error, days])

  return (
    <div
      ref={topRef}
      className="scroll-mt-16 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10"
    >
      {/* Calendar: beside the feed, or folded away above it on a phone */}
      <aside className="mb-4 lg:order-2 lg:mb-0">
        <button
          type="button"
          onClick={() => setShowCalendar((v) => !v)}
          aria-expanded={showCalendar}
          className="flex min-h-11 w-full items-center gap-3 border border-white/20 px-3 text-sm font-semibold lg:hidden"
          data-testid="calendar-toggle"
        >
          <CalendarDays size={16} className="text-primary-400" />
          Calendar
          <ChevronDown
            size={16}
            className={`ml-auto text-white/50 transition-transform ${showCalendar ? 'rotate-180' : ''}`}
          />
        </button>
        <div
          className={`${showCalendar ? 'block' : 'hidden'} space-y-8 border border-t-0 border-white/20 p-3 lg:sticky lg:top-20 lg:block lg:border-0 lg:p-0`}
        >
          <MonthCalendar
            year={cal.year}
            month={cal.month}
            days={calendarDays ?? []}
            selected={day}
            onSelect={goTo}
            onPrev={() => stepMonth(-1)}
            onNext={() => stepMonth(1)}
          />
          <YearMonths
            year={cal.year}
            data={heatmap ?? []}
            month={cal.month}
            onYear={(year) => setCal((c) => ({ ...c, year }))}
            onMonth={(month) => setCal((c) => ({ ...c, month }))}
          />
        </div>
      </aside>

      <div className="min-w-0 lg:order-1">
        <div className="mb-6 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles and authors"
              aria-label="Search the timeline"
              className="h-11 w-full border border-white/20 bg-black pl-9 pr-10 text-base text-white placeholder:text-white/40 focus:border-primary focus:outline-none sm:text-sm"
              data-testid="timeline-search"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-0 top-0 grid size-11 place-items-center text-white/50 hover:text-white"
                aria-label="Clear search"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setModal({ kind: 'add' })}
            className="flex h-11 shrink-0 items-center gap-2 border border-white/20 px-3 text-sm font-semibold hover:bg-white hover:text-black"
            data-testid="add-session"
          >
            <Plus size={16} /> Add
          </button>
        </div>

        {day && (
          <div className="mb-4 flex items-center justify-between gap-3 text-sm text-white/60">
            <span>
              From{' '}
              {dayStart(day).toLocaleDateString('en-US', {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}{' '}
              back
            </span>
            <button
              type="button"
              onClick={() => goTo(null)}
              className="min-h-11 font-semibold text-primary-400 hover:text-white"
            >
              Back to latest
            </button>
          </div>
        )}
        {failed && (
          <p className="mb-4 text-sm text-red-400" role="alert">
            {failed}
          </p>
        )}

        {!days && !error && <div className="skeleton h-40" />}
        {days?.length === 0 && (
          <p className="py-10 text-sm text-white/50">
            {q ? `No reading matches “${q}”.` : 'No reading here yet.'}
          </p>
        )}
        <div className="space-y-6">
          {days?.map((d, i) => {
            const prev = days[i - 1]
            const month = fmtMonth(d.date)
            return (
              <div key={d.date} className="space-y-6">
                {prev && !q && <Gap newer={prev.date} older={d.date} />}
                {(!prev || fmtMonth(prev.date) !== month) && (
                  <h2 className="border-t-2 border-white pt-3 text-xl font-bold tracking-tight">
                    {month}
                  </h2>
                )}
                <DayBlock
                  day={d}
                  actions={actions}
                  onAdd={(date) => setModal({ kind: 'add', day: date })}
                />
              </div>
            )
          })}
        </div>
        {error && (
          <p className="mt-6 text-sm text-red-400" role="alert">
            Could not load the timeline.{' '}
            <button
              type="button"
              className="min-h-11 font-semibold underline"
              onClick={() => void (days ? more() : reload())}
            >
              Try again
            </button>
          </p>
        )}
        {hasMore && !error && (
          <button
            ref={moreRef}
            type="button"
            onClick={() => void more()}
            disabled={loadingMore}
            className="mt-6 min-h-11 w-full border border-white/20 text-sm font-semibold text-white/70 hover:text-white disabled:opacity-50"
            data-testid="timeline-more"
          >
            {loadingMore ? 'Loading…' : 'Earlier days'}
          </button>
        )}
      </div>

      {undo && (
        <div
          className="fixed inset-x-4 bottom-[calc(var(--mobile-bottom-nav-offset)+0.75rem)] z-40 mx-auto flex max-w-sm items-center justify-between bg-white pl-4 text-sm font-semibold text-black sm:bottom-6"
          role="status"
        >
          Session deleted
          <button
            type="button"
            onClick={() => void restore()}
            className="min-h-11 px-4 text-primary-600"
          >
            Undo
          </button>
        </div>
      )}

      {modal && (
        <SessionModal
          {...(modal.kind === 'edit'
            ? { session: modal.session, book: modal.book }
            : { day: modal.day })}
          canChangeBook
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null)
            changed()
          }}
        />
      )}
    </div>
  )
}
