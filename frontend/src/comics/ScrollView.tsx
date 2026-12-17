import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { comicPageUrl } from './urls'
import type { PageSize } from './layout'
import type { Comic } from '../types/comics'

interface Props {
  comic: Pick<Comic, 'id' | 'version'>
  sizes: PageSize[]
  /** Page to open at. */
  startPage: number
  /** Scroll to a page; `n` changes to ask again for the same page. */
  jump: { page: number; n: number } | null
  columnWidth: number
  width: number
  height: number
  active: boolean
  endCard: ReactNode
  onPage: (page: number) => void
  onToggleChrome: () => void
  onMeasure: (page: number, w: number, h: number) => void
}

/**
 * Every page in one column, scrolled like a webtoon. Page heights are known
 * up front (from the server's sizes), so the scroll position holds while
 * images load; only pages near the screen keep an image, which keeps long
 * strips light on a phone.
 */
export default function ScrollView({
  comic,
  sizes,
  startPage,
  jump,
  columnWidth,
  width: vw,
  height: vh,
  active,
  endCard,
  onPage,
  onToggleChrome,
  onMeasure,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const col = Math.min(vw, columnWidth)
  const left = (vw - col) / 2
  const heights = useMemo(
    () => sizes.map(([w, h]) => (w > 0 && h > 0 ? (col * h) / w : vh)),
    [sizes, col, vh]
  )
  const tops = useMemo(() => {
    const out = new Array<number>(heights.length + 1)
    out[0] = 0
    for (let i = 0; i < heights.length; i++) out[i + 1] = out[i] + heights[i]
    return out
  }, [heights])
  const total = tops[heights.length]

  const [scrollTop, setScrollTop] = useState(0)

  /** Page under a point `y` px from the top of the strip. */
  const pageAt = useCallback(
    (y: number) => {
      let lo = 0
      let hi = heights.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (tops[mid] <= y) lo = mid
        else hi = mid - 1
      }
      return Math.max(0, lo)
    },
    [tops, heights.length]
  )

  // Keep the page being read in place when heights change (an image
  // measured itself, the window was resized).
  const anchor = useRef<{ page: number; frac: number } | null>(null)
  const placed = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || heights.length === 0) return
    if (!placed.current) {
      placed.current = true
      el.scrollTop = tops[Math.min(startPage, heights.length - 1)]
    } else if (anchor.current) {
      const { page, frac } = anchor.current
      el.scrollTop = tops[page] + frac * heights[page]
    }
    setScrollTop(el.scrollTop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tops])

  const lastPage = useRef(-1)
  const frame = useRef<number | null>(null)
  const onScroll = () => {
    if (frame.current != null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      const el = ref.current
      if (!el) return
      const top = el.scrollTop
      setScrollTop(top)
      const page = pageAt(top + vh * 0.3)
      anchor.current = {
        page: pageAt(top),
        frac: (top - tops[pageAt(top)]) / (heights[pageAt(top)] || 1),
      }
      if (page !== lastPage.current) {
        lastPage.current = page
        onPage(page)
      }
    })
  }
  useEffect(
    () => () => {
      if (frame.current != null) cancelAnimationFrame(frame.current)
    },
    []
  )

  useEffect(() => {
    if (!jump || !ref.current) return
    ref.current.scrollTop = tops[Math.min(jump.page, heights.length - 1)]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = ref.current
      if (!el) return
      const step = vh * 0.85
      switch (e.key) {
        case ' ':
          el.scrollBy({ top: e.shiftKey ? -step : step, behavior: 'smooth' })
          break
        case 'ArrowDown':
        case 'PageDown':
        case 'ArrowRight':
          el.scrollBy({ top: step, behavior: 'smooth' })
          break
        case 'ArrowUp':
        case 'PageUp':
        case 'ArrowLeft':
          el.scrollBy({ top: -step, behavior: 'smooth' })
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, vh])

  // Pages within a few screens keep their image.
  const first = pageAt(Math.max(0, scrollTop - vh * 2))
  const last = pageAt(scrollTop + vh * 4)

  return (
    <div
      ref={ref}
      onScroll={onScroll}
      onClick={onToggleChrome}
      className="comic-scroll absolute inset-0 overflow-y-auto overflow-x-hidden"
      data-testid="comic-scroll"
    >
      <div className="relative" style={{ height: total }}>
        {heights.map((h, i) => (
          <div
            key={i}
            className="absolute bg-white/[0.02]"
            style={{ top: tops[i], left, width: col, height: h }}
          >
            {i >= first && i <= last && (
              <img
                src={comicPageUrl(comic, i)}
                alt={`Page ${i + 1}`}
                draggable={false}
                decoding="async"
                onLoad={(e) => {
                  const img = e.currentTarget
                  const [kw, kh] = sizes[i] ?? [0, 0]
                  if ((!kw || !kh) && img.naturalWidth > 0) {
                    onMeasure(i, img.naturalWidth, img.naturalHeight)
                  }
                }}
                className="comic-page block h-full w-full select-none"
              />
            )}
          </div>
        ))}
      </div>
      <div
        className="flex items-center justify-center px-6 py-16"
        style={{ minHeight: vh * 0.7 }}
        onClick={(e) => e.stopPropagation()}
      >
        {endCard}
      </div>
    </div>
  )
}
