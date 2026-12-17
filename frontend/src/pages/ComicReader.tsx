import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ChevronFirst,
  ChevronLast,
  LayoutGrid,
  Loader2,
  Maximize,
  Minimize,
  Settings2,
} from 'lucide-react'
import { api } from '../api/client'
import type { ComicDetail, ComicMode, ComicSeriesDetail } from '../types/comics'
import PagedView from '../comics/PagedView'
import ScrollView from '../comics/ScrollView'
import { EndCard, PageGrid, SettingsSheet } from '../comics/ReaderPanels'
import {
  buildSpreads,
  spreadOf,
  wantsDouble,
  type PageSize,
} from '../comics/layout'
import {
  COLUMN_WIDTHS,
  readPrefs,
  readShift,
  writePrefs,
  writeShift,
  type ComicPrefs,
} from '../comics/prefs'
import { ComicProgressSaver } from '../comics/progress'
import { SessionTracker } from '../reader/sync'
import { comicNumber, comicPageUrl, comicThumbUrl } from '../comics/urls'

function useWindowSize() {
  const read = () => ({
    width: window.innerWidth,
    height: window.innerHeight,
  })
  const [size, setSize] = useState(read)
  useEffect(() => {
    const onResize = () => setSize(read())
    window.addEventListener('resize', onResize)
    window.visualViewport?.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.visualViewport?.removeEventListener('resize', onResize)
    }
  }, [])
  return size
}

type FullscreenDoc = Document & {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void>
}
type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void>
}

function useFullscreen() {
  const doc = document as FullscreenDoc
  const supported = !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const onChange = () =>
      setOn(!!(doc.fullscreenElement || doc.webkitFullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [doc])
  const toggle = useCallback(() => {
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      void (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.())
    } else {
      const el = document.documentElement as FullscreenEl
      void (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())
    }
  }, [doc])
  return { supported, on, toggle }
}

/** Remounts the reader when moving to another comic. */
export default function ComicReaderRoute() {
  const { id } = useParams<{ id: string }>()
  return <ComicReader key={id} comicId={Number(id)} />
}

function ComicReader({ comicId }: { comicId: number }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Set when opened from a reading order: next and previous follow it.
  const orderParam = Number(params.get('order')) || null
  const { width, height } = useWindowSize()
  const fullscreen = useFullscreen()

  const [detail, setDetail] = useState<ComicDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sizes, setSizes] = useState<PageSize[]>([])
  const [prefs, setPrefsState] = useState<ComicPrefs>(readPrefs)
  const [shift, setShiftState] = useState(() => readShift(comicId))
  // The page being read (the first page of the spread on screen).
  const [page, setPage] = useState(0)
  const [atEnd, setAtEnd] = useState(false)
  const [chrome, setChrome] = useState(true)
  const [panel, setPanel] = useState<'settings' | 'pages' | null>(null)
  const [jump, setJump] = useState<{ page: number; n: number } | null>(null)
  const [scrub, setScrub] = useState<number | null>(null)
  const saverRef = useRef<ComicProgressSaver | null>(null)
  const turnedRef = useRef(false)

  // Open the comic.
  useEffect(() => {
    let cancelled = false
    api
      .get<ComicDetail>(
        `/api/comics/${comicId}${orderParam ? `?order=${orderParam}` : ''}`
      )
      .then((d) => {
        if (cancelled || !d) return
        const asked = Number(params.get('page'))
        const start =
          params.get('page') != null && Number.isFinite(asked)
            ? asked
            : d.comic.finished_at
              ? 0
              : d.comic.current_page
        setDetail(d)
        setSizes(d.pages)
        setPage(Math.max(0, Math.min(d.comic.page_count - 1, start)))
      })
      .catch((e: { status?: number }) => {
        if (!cancelled)
          setError(
            e.status === 404
              ? 'This comic is no longer in the library.'
              : 'Could not open this comic.'
          )
      })
    return () => {
      cancelled = true
    }
    // Only on open: later page changes come from the reader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comicId])

  // Save progress; flush when the page is hidden or the reader closes.
  useEffect(() => {
    const saver = new ComicProgressSaver(comicId)
    saverRef.current = saver
    const onHide = () => {
      if (document.visibilityState === 'hidden') void saver.flush(true)
    }
    const onPageHide = () => void saver.flush(true)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      saver.dispose()
    }
  }, [comicId])

  // Count reading time for the streak and stats, like the book reader:
  // time counts while the tab is visible and the reader isn't idle.
  const trackerRef = useRef<SessionTracker | null>(null)
  useEffect(() => {
    const tracker = new SessionTracker(
      String(comicId),
      undefined,
      undefined,
      undefined,
      `/api/comics/${comicId}/session`
    )
    trackerRef.current = tracker
    const visible = () => document.visibilityState === 'visible'
    const onActivity = () => tracker.activity()
    const onVisibility = () => {
      if (visible()) {
        tracker.tick(false) // time away doesn't count
        tracker.activity()
      } else {
        tracker.tick(true)
        void tracker.flush(true)
      }
    }
    const onPageHide = () => {
      tracker.tick(visible())
      void tracker.flush(true)
    }
    const tick = setInterval(() => tracker.tick(visible()), 15_000)
    const send = setInterval(() => void tracker.flush(), 60_000)
    const events = ['pointerdown', 'wheel', 'keydown'] as const
    for (const e of events)
      window.addEventListener(e, onActivity, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      clearInterval(tick)
      clearInterval(send)
      for (const e of events) window.removeEventListener(e, onActivity)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      tracker.tick(visible())
      void tracker.flush(true)
      trackerRef.current = null
    }
  }, [comicId])

  // The page itself must not scroll, bounce or zoom under the reader.
  useEffect(() => {
    const html = document.documentElement
    const prev = [html.style.overflow, html.style.overscrollBehavior]
    html.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'
    return () => {
      html.style.overflow = prev[0]
      html.style.overscrollBehavior = prev[1]
    }
  }, [])

  const mode: ComicMode = detail?.series.mode ?? 'ltr'
  const vertical = mode === 'vertical'
  const rtl = mode === 'rtl'
  const double =
    prefs.layout === 'double' ||
    (prefs.layout === 'auto' && wantsDouble(width, height))
  const spreads = useMemo(
    () => buildSpreads(sizes, double, shift),
    [sizes, double, shift]
  )
  const index = atEnd ? spreads.length : spreadOf(spreads, page)
  const onScreen = useMemo(
    () => (vertical ? [page] : atEnd ? [] : (spreads[index] ?? [page])),
    [vertical, atEnd, spreads, index, page]
  )
  const pageCount = detail?.comic.page_count ?? 0

  // A new page on screen is reading activity.
  const lastPageRef = useRef<number | null>(null)
  useEffect(() => {
    if (!detail) return
    if (lastPageRef.current !== null && lastPageRef.current !== page)
      trackerRef.current?.activity(true)
    lastPageRef.current = page
  }, [detail, page])

  // Record the furthest page on screen.
  useEffect(() => {
    if (!detail) return
    const reached = atEnd ? pageCount - 1 : Math.max(...onScreen, page)
    saverRef.current?.set(reached)
  }, [detail, onScreen, atEnd, page, pageCount])

  // Fetch the next few pages ahead of time.
  useEffect(() => {
    if (!detail || vertical) return
    const ahead = [
      ...(spreads[index + 1] ?? []),
      ...(spreads[index + 2] ?? []),
      ...(spreads[index + 3] ?? []),
      ...(spreads[index - 1] ?? []),
    ]
    for (const p of ahead) {
      const img = new Image()
      img.decoding = 'async'
      img.src = comicPageUrl(detail.comic, p)
    }
  }, [detail, vertical, spreads, index])

  const setPrefs = (p: ComicPrefs) => {
    setPrefsState(p)
    writePrefs(p)
  }
  const setShift = (on: boolean) => {
    setShiftState(on)
    writeShift(comicId, on)
  }

  const onMeasure = useCallback((p: number, w: number, h: number) => {
    setSizes((prev) => {
      if (prev[p]?.[0] === w && prev[p]?.[1] === h) return prev
      const next = prev.slice()
      next[p] = [w, h]
      return next
    })
  }, [])

  const onGo = useCallback(
    (delta: 1 | -1) => {
      if (!turnedRef.current) {
        turnedRef.current = true
        setChrome(false)
      }
      if (atEnd) {
        if (delta < 0) setAtEnd(false)
        return
      }
      const target = index + delta
      if (target >= spreads.length) setAtEnd(true)
      else if (target >= 0) setPage(spreads[target][0])
    },
    [atEnd, index, spreads]
  )

  const goToPage = (p: number) => {
    const clamped = Math.max(0, Math.min(pageCount - 1, p))
    setAtEnd(false)
    setPage(clamped)
    if (vertical) setJump({ page: clamped, n: Date.now() })
  }

  const onScrollPage = useCallback(
    (p: number) => {
      if (!turnedRef.current && detail && p !== page) {
        turnedRef.current = true
        setChrome(false)
      }
      setPage(p)
    },
    [detail, page]
  )

  const setMode = async (m: ComicMode | 'auto') => {
    if (!detail) return
    try {
      const res = await api.patch<ComicSeriesDetail>(
        `/api/comic-series/${detail.series.id}`,
        { reading_mode: m }
      )
      if (res) {
        setDetail({ ...detail, series: { ...res.series, next: null } })
        setAtEnd(false)
      }
    } catch {
      // Keep the current mode.
    }
  }

  const openComic = (id: number) =>
    navigate(`/comics/${id}/read${orderParam ? `?order=${orderParam}` : ''}`, {
      replace: true,
    })

  // Reader-wide keys (the views handle turning pages).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') {
        if (panel) setPanel(null)
        return
      }
      if (panel) return
      switch (e.key.toLowerCase()) {
        case 'f':
          if (fullscreen.supported) fullscreen.toggle()
          break
        case 'g':
          setPanel('pages')
          break
        case 'm':
        case 'enter':
          setChrome((c) => !c)
          break
        case 'home':
          goToPage(0)
          break
        case 'end':
          goToPage(pageCount - 1)
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (error) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-black p-6 text-center">
        <AlertTriangle size={28} className="text-white/30" />
        <p className="text-white/70 normal-case">{error}</p>
        <Link
          to="/comics"
          className="text-xs font-semibold tracking-widest text-primary-400"
        >
          Back to comics
        </Link>
      </div>
    )
  }
  if (!detail) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-black">
        <Loader2 size={24} className="animate-spin text-white/30" />
      </div>
    )
  }

  const { comic, series, next, prev } = detail
  const endCard = (
    <EndCard
      comic={comic}
      series={series}
      next={next}
      onNext={() => next && openComic(next.id)}
    />
  )
  const shown = scrub ?? (atEnd ? pageCount : Math.min(...onScreen) + 1)
  const label = atEnd
    ? 'End'
    : onScreen.length > 1
      ? `${Math.min(...onScreen) + 1}–${Math.max(...onScreen) + 1}`
      : `${shown}`

  return (
    <div
      className="comic-reader fixed inset-0 select-none overflow-hidden bg-black text-white"
      data-testid="comic-reader"
    >
      {vertical ? (
        <ScrollView
          comic={comic}
          sizes={sizes}
          startPage={page}
          jump={jump}
          columnWidth={COLUMN_WIDTHS[prefs.width]}
          width={width}
          height={height}
          active={panel == null}
          endCard={endCard}
          onPage={onScrollPage}
          onToggleChrome={() => setChrome((c) => !c)}
          onMeasure={onMeasure}
        />
      ) : (
        <PagedView
          comic={comic}
          sizes={sizes}
          spreads={spreads}
          index={index}
          rtl={rtl}
          fit={prefs.fit}
          tapTurn={prefs.tapTurn}
          active={panel == null}
          width={width}
          height={height}
          endCard={endCard}
          onGo={onGo}
          onToggleChrome={() => setChrome((c) => !c)}
          onMeasure={onMeasure}
        />
      )}

      {/* Top bar */}
      <div
        className={`absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/90 via-black/70 to-transparent pb-6 pt-[env(safe-area-inset-top)] transition-opacity duration-200 ${
          chrome ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        data-testid="comic-topbar"
      >
        <div className="flex items-center gap-2 px-2 py-2 sm:px-4">
          <Link
            to={
              detail.order
                ? `/comics/orders/${detail.order.id}`
                : `/comics/series/${series.id}`
            }
            aria-label={
              detail.order ? 'Back to reading order' : 'Back to series'
            }
            className="p-2 text-white/80 hover:text-white"
          >
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[10px] font-semibold tracking-widest text-white/50">
              {series.name} {comicNumber(comic.number)}
            </p>
            <h1
              className="truncate text-sm font-bold tracking-normal text-white normal-case"
              data-normal-case
            >
              {comic.title}
            </h1>
          </div>
          <button
            onClick={() => setPanel('pages')}
            aria-label="All pages"
            className="p-2 text-white/80 hover:text-white"
          >
            <LayoutGrid size={19} />
          </button>
          <button
            onClick={() => setPanel('settings')}
            aria-label="Reading settings"
            data-testid="comic-settings-btn"
            className="p-2 text-white/80 hover:text-white"
          >
            <Settings2 size={19} />
          </button>
          {fullscreen.supported && (
            <button
              onClick={fullscreen.toggle}
              aria-label={fullscreen.on ? 'Exit full screen' : 'Full screen'}
              className="p-2 text-white/80 hover:text-white"
            >
              {fullscreen.on ? <Minimize size={19} /> : <Maximize size={19} />}
            </button>
          )}
        </div>
      </div>

      {/* Bottom bar */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/70 to-transparent pb-[env(safe-area-inset-bottom)] pt-8 transition-opacity duration-200 ${
          chrome ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        data-testid="comic-bottombar"
      >
        {scrub != null && (
          <div className="pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-center">
            <img
              src={comicThumbUrl(comic, scrub - 1)}
              alt=""
              className="mx-auto h-36 w-auto bg-white/5 object-contain ring-1 ring-white/20"
            />
            <p className="mt-1 text-xs font-semibold tabular-nums text-white">
              {scrub}
            </p>
          </div>
        )}
        <div
          className={`mx-auto flex max-w-3xl items-center gap-2 px-3 pb-3 sm:px-6 ${
            rtl ? 'flex-row-reverse' : ''
          }`}
        >
          <button
            onClick={() => prev && openComic(prev.id)}
            disabled={!prev}
            aria-label={prev ? `Previous: ${prev.title}` : 'No previous book'}
            className="p-2 text-white/70 hover:text-white disabled:opacity-25"
          >
            {rtl ? <ChevronLast size={20} /> : <ChevronFirst size={20} />}
          </button>
          <input
            type="range"
            min={1}
            max={Math.max(1, pageCount)}
            value={Math.min(shown, pageCount)}
            dir={rtl ? 'rtl' : 'ltr'}
            aria-label="Page"
            data-testid="comic-slider"
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={() => {
              if (scrub != null) goToPage(scrub - 1)
              setScrub(null)
            }}
            onKeyUp={() => {
              if (scrub != null) goToPage(scrub - 1)
              setScrub(null)
            }}
            onBlur={() => setScrub(null)}
            className="comic-slider h-8 min-w-0 flex-1"
          />
          <span
            className="w-20 shrink-0 text-center text-xs font-semibold tabular-nums text-white/70"
            data-testid="comic-page-label"
          >
            {label} / {pageCount}
          </span>
          <button
            onClick={() => next && openComic(next.id)}
            disabled={!next}
            aria-label={next ? `Next: ${next.title}` : 'No next book'}
            className="p-2 text-white/70 hover:text-white disabled:opacity-25"
          >
            {rtl ? <ChevronFirst size={20} /> : <ChevronLast size={20} />}
          </button>
        </div>
      </div>

      {panel === 'settings' && (
        <SettingsSheet
          series={series}
          prefs={prefs}
          shift={shift}
          twoPages={double}
          onMode={setMode}
          onPrefs={setPrefs}
          onShift={setShift}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'pages' && (
        <PageGrid
          comic={comic}
          current={onScreen}
          onPick={(p) => {
            goToPage(p)
            setPanel(null)
          }}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  )
}
