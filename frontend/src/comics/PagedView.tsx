import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Loader2 } from 'lucide-react'
import { comicPageUrl } from './urls'
import {
  clampOffset,
  fitScale,
  spreadBox,
  type Fit,
  type PageSize,
} from './layout'
import type { Comic } from '../types/comics'

type ComicRef = Pick<Comic, 'id' | 'version'>

interface View {
  zoom: number
  x: number
  y: number
}

interface Props {
  comic: ComicRef
  sizes: PageSize[]
  spreads: number[][]
  /** Spread on screen; spreads.length is the end card. */
  index: number
  rtl: boolean
  fit: Fit
  tapTurn: boolean
  /** Keys and wheel only act while true (no panel open). */
  active: boolean
  width: number
  height: number
  endCard: ReactNode
  /** Move by one spread in reading order. */
  onGo: (delta: 1 | -1) => void
  onToggleChrome: () => void
  onMeasure: (page: number, w: number, h: number) => void
}

const MAX_ZOOM = 6
const SWIPE_MS = 240
const TAP_MS = 170
const DOUBLE_TAP_MS = 260

type Gesture =
  | { mode: 'idle' }
  | {
      mode: 'pending' | 'pan' | 'swipe'
      x: number
      y: number
      t: number
      view: View
    }
  | {
      mode: 'pinch'
      dist: number
      midX: number
      midY: number
      view: View
    }

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v))

/**
 * One spread (or page) at a time: swipe, tap the sides, use the arrow keys
 * or scroll to turn; pinch, double-tap or ⌘-scroll to zoom. The spreads on
 * either side are laid out next to the current one so a swipe follows the
 * finger.
 */
export default function PagedView({
  comic,
  sizes,
  spreads,
  index,
  rtl,
  fit,
  tapTurn,
  active,
  width: vw,
  height: vh,
  endCard,
  onGo,
  onToggleChrome,
  onMeasure,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  // +1: the next spread sits to the right (left to right); -1 for manga.
  const dir = rtl ? -1 : 1
  const pages = spreads[index] ?? null
  const box = pages ? spreadBox(sizes, pages) : null
  const base = box ? fitScale(box.width, box.height, vw, vh, fit) : 1

  // Pan and zoom of the current spread, mirrored in a ref for handlers.
  const lastDirRef = useRef<1 | -1>(1)
  const initialView = useCallback((): View => {
    if (!box) return { zoom: 1, x: 0, y: 0 }
    const cw = box.width * base
    const ch = box.height * base
    const x = cw <= vw ? (vw - cw) / 2 : rtl ? vw - cw : 0
    // Coming back to a page taller than the screen starts at its bottom.
    const y = ch <= vh ? (vh - ch) / 2 : lastDirRef.current < 0 ? vh - ch : 0
    return { zoom: 1, x, y }
  }, [box, base, vw, vh, rtl])
  const [view, setView] = useState<View>(initialView)
  const viewRef = useRef(view)
  viewRef.current = view
  const spreadKey = `${index}:${pages?.map((p) => `${p}=${sizes[p]?.join('x')}`).join(',')}:${fit}:${vw}x${vh}`
  useLayoutEffect(() => {
    setView(initialView())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spreadKey])

  // Horizontal offset of the strip of spreads while swiping or sliding.
  const [drag, setDrag] = useState<{ x: number; ms: number }>({ x: 0, ms: 0 })
  const animatingRef = useRef(false)

  const canGo = useCallback(
    (delta: 1 | -1) => {
      const t = index + delta
      return t >= 0 && t <= spreads.length
    },
    [index, spreads.length]
  )

  /** Slides to the neighbouring spread, then tells the parent. */
  const go = useCallback(
    (delta: 1 | -1, ms = TAP_MS) => {
      if (animatingRef.current) return
      if (!canGo(delta)) {
        setDrag({ x: 0, ms: 150 })
        return
      }
      lastDirRef.current = delta
      if (ms <= 0) {
        // Keys turn at once, so a held or quickly repeated key keeps up.
        onGo(delta)
        return
      }
      animatingRef.current = true
      setDrag({ x: -delta * dir * vw, ms })
      window.setTimeout(() => {
        animatingRef.current = false
        onGo(delta)
        setDrag({ x: 0, ms: 0 })
      }, ms)
    },
    [canGo, dir, vw, onGo]
  )

  const setClamped = useCallback(
    (v: View) => {
      if (!box) return
      const s = base * v.zoom
      setView({
        zoom: v.zoom,
        x: clampOffset(v.x, box.width * s, vw),
        y: clampOffset(v.y, box.height * s, vh),
      })
    },
    [box, base, vw, vh]
  )

  /** Zooms to `zoom` keeping the point (cx, cy) of the screen still. */
  const zoomAt = useCallback(
    (zoom: number, cx: number, cy: number, from: View = viewRef.current) => {
      const z = clamp(zoom, 1, MAX_ZOOM)
      const s0 = base * from.zoom
      const s1 = base * z
      const px = (cx - from.x) / s0
      const py = (cy - from.y) / s0
      setClamped({ zoom: z, x: cx - px * s1, y: cy - py * s1 })
    },
    [base, setClamped]
  )

  const overflows = useCallback(() => {
    if (!box) return { x: false, y: false }
    const s = base * viewRef.current.zoom
    return { x: box.width * s > vw + 1, y: box.height * s > vh + 1 }
  }, [box, base, vw, vh])

  // ── pointers: swipe, pan, pinch, taps ────────────────────────────────
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture>({ mode: 'idle' })
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null)
  const tapTimer = useRef<number | null>(null)

  const startSingle = (x: number, y: number) => {
    gesture.current = {
      mode: 'pending',
      x,
      y,
      t: performance.now(),
      view: viewRef.current,
    }
  }

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()]
    gesture.current = {
      mode: 'pinch',
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      view: viewRef.current,
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (animatingRef.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) startSingle(e.clientX, e.clientY)
    else if (pointers.current.size === 2) {
      if (gesture.current.mode === 'swipe') setDrag({ x: 0, ms: 150 })
      startPinch()
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId)
    if (!p) return
    p.x = e.clientX
    p.y = e.clientY
    const g = gesture.current
    if (g.mode === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const midX = (a.x + b.x) / 2
      const midY = (a.y + b.y) / 2
      // Zoom about the starting midpoint, then follow the fingers.
      const z = clamp((g.view.zoom * dist) / g.dist, 1, MAX_ZOOM)
      const s0 = base * g.view.zoom
      const s1 = base * z
      const px = (g.midX - g.view.x) / s0
      const py = (g.midY - g.view.y) / s0
      setClamped({ zoom: z, x: midX - px * s1, y: midY - py * s1 })
      return
    }
    if (g.mode === 'idle' || g.mode === 'pinch') return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (g.mode === 'pending') {
      if (Math.hypot(dx, dy) < 8) return
      const o = overflows()
      const horizontal = Math.abs(dx) > Math.abs(dy)
      if ((horizontal && o.x) || (!horizontal && o.y) || (o.x && o.y)) {
        gesture.current = { ...g, mode: 'pan' }
      } else if (horizontal) {
        gesture.current = { ...g, mode: 'swipe' }
      } else {
        gesture.current = { mode: 'idle' }
        return
      }
    }
    if (gesture.current.mode === 'pan') {
      setClamped({ zoom: g.view.zoom, x: g.view.x + dx, y: g.view.y + dy })
    } else if (gesture.current.mode === 'swipe') {
      const delta: 1 | -1 = dx < 0 ? (dir as 1 | -1) : (-dir as 1 | -1)
      setDrag({ x: canGo(delta) ? dx : dx * 0.3, ms: 0 })
    }
  }

  const handleTap = (x: number, y: number) => {
    const now = performance.now()
    const zoomed = viewRef.current.zoom > 1.01
    const prev = lastTap.current
    if (
      prev &&
      now - prev.t < DOUBLE_TAP_MS &&
      Math.hypot(x - prev.x, y - prev.y) < 40
    ) {
      // Double tap: zoom in on the spot, or back out.
      lastTap.current = null
      if (tapTimer.current) window.clearTimeout(tapTimer.current)
      tapTimer.current = null
      if (zoomed) setView(initialView())
      else zoomAt(2.5, x, y)
      return
    }
    lastTap.current = { t: now, x, y }
    const zone = x < vw * 0.3 ? 'left' : x > vw * 0.7 ? 'right' : 'middle'
    if (tapTurn && !zoomed && zone !== 'middle') {
      lastTap.current = null
      const forward = zone === 'right' ? !rtl : rtl
      go(forward ? 1 : -1)
      return
    }
    // Wait to see whether a second tap follows.
    if (tapTimer.current) window.clearTimeout(tapTimer.current)
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = null
      onToggleChrome()
    }, DOUBLE_TAP_MS)
  }

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (g.mode === 'pinch') {
      if (viewRef.current.zoom < 1.05) setView(initialView())
      // One finger left: carry on as a pan from here.
      const rest = [...pointers.current.values()][0]
      if (rest) {
        gesture.current = {
          mode: 'pan',
          x: rest.x,
          y: rest.y,
          t: performance.now(),
          view: viewRef.current,
        }
      } else gesture.current = { mode: 'idle' }
      return
    }
    if (pointers.current.size > 0) return
    gesture.current = { mode: 'idle' }
    if (g.mode === 'pending') {
      if (e.type === 'pointerup') handleTap(e.clientX, e.clientY)
      return
    }
    if (g.mode === 'swipe') {
      const dx = e.clientX - g.x
      const v = dx / Math.max(1, performance.now() - g.t)
      const delta: 1 | -1 = dx < 0 ? (dir as 1 | -1) : (-dir as 1 | -1)
      if ((Math.abs(dx) > vw * 0.18 || Math.abs(v) > 0.45) && canGo(delta)) {
        const rest = (vw - Math.abs(dx)) / vw
        go(delta, Math.max(120, SWIPE_MS * rest))
      } else {
        setDrag({ x: 0, ms: 180 })
      }
    }
  }

  // ── wheel and trackpad ───────────────────────────────────────────────
  const wheelAcc = useRef(0)
  const wheelLock = useRef<number | null>(null)
  const onWheel = useCallback(
    (e: WheelEvent) => {
      if (!active) return
      e.preventDefault()
      if (e.ctrlKey) {
        // Trackpad pinch (and ⌘/ctrl + scroll) zooms.
        zoomAt(
          viewRef.current.zoom * Math.exp(-e.deltaY * 0.01),
          e.clientX,
          e.clientY
        )
        return
      }
      const o = overflows()
      const v = viewRef.current
      const dx = e.deltaMode === 1 ? e.deltaX * 30 : e.deltaX
      const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY
      if (o.x || o.y) {
        const next = { zoom: v.zoom, x: v.x - dx, y: v.y - dy }
        const s = base * v.zoom
        const atEdge =
          box != null &&
          ((dy > 0 && v.y <= vh - box.height * s + 1) ||
            (dy < 0 && v.y >= -1)) &&
          Math.abs(dy) > Math.abs(dx)
        if (!atEdge || wheelLock.current != null) {
          setClamped(next)
          if (wheelLock.current != null) {
            window.clearTimeout(wheelLock.current)
            wheelLock.current = window.setTimeout(() => {
              wheelLock.current = null
            }, 250)
          }
          return
        }
      }
      // Scrolling turns pages; one gesture (with its momentum) turns one.
      if (wheelLock.current != null) {
        window.clearTimeout(wheelLock.current)
        wheelLock.current = window.setTimeout(() => {
          wheelLock.current = null
          wheelAcc.current = 0
        }, 250)
        return
      }
      const horizontal = Math.abs(dx) > Math.abs(dy)
      wheelAcc.current += horizontal ? dx * (rtl ? -1 : 1) : dy
      if (Math.abs(wheelAcc.current) > 50) {
        go(wheelAcc.current > 0 ? 1 : -1)
        wheelAcc.current = 0
        wheelLock.current = window.setTimeout(() => {
          wheelLock.current = null
        }, 250)
      }
    },
    [active, zoomAt, overflows, base, box, vh, setClamped, rtl, go]
  )

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onWheel])

  // Safari's own pinch events: block page zoom; on a Mac trackpad they are
  // the only pinch signal, so zoom with them there.
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    let start = 1
    type GestureEvt = Event & {
      scale: number
      clientX: number
      clientY: number
    }
    const onStart = (e: Event) => {
      e.preventDefault()
      start = viewRef.current.zoom
    }
    const onChange = (e: Event) => {
      e.preventDefault()
      if (pointers.current.size > 0) return // touch: handled as a pinch
      const g = e as GestureEvt
      zoomAt(start * g.scale, g.clientX, g.clientY)
    }
    el.addEventListener('gesturestart', onStart)
    el.addEventListener('gesturechange', onChange)
    return () => {
      el.removeEventListener('gesturestart', onStart)
      el.removeEventListener('gesturechange', onChange)
    }
  }, [zoomAt])

  // ── keys ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      const v = viewRef.current
      const s = base * v.zoom
      const ch = box ? box.height * s : 0
      const forward = (by: 1 | -1) => {
        // Read down a tall page before turning.
        if (ch > vh + 1) {
          const bottom = vh - ch
          if (by > 0 && v.y > bottom + 1) {
            setClamped({ ...v, y: v.y - vh * 0.85 })
            return
          }
          if (by < 0 && v.y < -1) {
            setClamped({ ...v, y: v.y + vh * 0.85 })
            return
          }
        }
        go(by, 0)
      }
      switch (e.key) {
        case 'ArrowRight':
          go(rtl ? -1 : 1, 0)
          break
        case 'ArrowLeft':
          go(rtl ? 1 : -1, 0)
          break
        case 'ArrowDown':
        case 'PageDown':
          forward(1)
          break
        case 'ArrowUp':
        case 'PageUp':
          forward(-1)
          break
        case ' ':
          forward(e.shiftKey ? -1 : 1)
          break
        case '+':
        case '=':
          zoomAt(v.zoom * 1.5, vw / 2, vh / 2)
          break
        case '-':
          zoomAt(v.zoom / 1.5, vw / 2, vh / 2)
          break
        case '0':
          setView(initialView())
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, base, box, vh, vw, rtl, go, zoomAt, setClamped, initialView])

  useEffect(
    () => () => {
      if (tapTimer.current) window.clearTimeout(tapTimer.current)
      if (wheelLock.current) window.clearTimeout(wheelLock.current)
    },
    []
  )

  // ── render ───────────────────────────────────────────────────────────
  const renderSpread = (i: number, current: boolean) => {
    if (i === spreads.length) {
      return (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          {endCard}
        </div>
      )
    }
    const ps = spreads[i]
    const b = spreadBox(sizes, ps)
    const s0 = fitScale(b.width, b.height, vw, vh, fit)
    let s = s0
    let x: number
    let y: number
    if (current) {
      s = s0 * view.zoom
      x = view.x
      y = view.y
    } else {
      const cw = b.width * s0
      const ch = b.height * s0
      x = cw <= vw ? (vw - cw) / 2 : rtl ? vw - cw : 0
      y = ch <= vh ? (vh - ch) / 2 : i < index && fit !== 'screen' ? vh - ch : 0
    }
    // Manga reads right to left, so its later page goes on the left.
    const order = ps.map((p, k) => ({ p, w: Math.round(b.widths[k] * s) }))
    const boxW = order.reduce((n, o) => n + o.w, 0)
    if (rtl) order.reverse()
    return (
      <>
        <Loader2
          size={22}
          className="absolute left-1/2 top-1/2 -ml-[11px] -mt-[11px] animate-spin text-white/20"
        />
        <div
          className="absolute left-0 top-0 flex"
          style={{
            width: boxW,
            height: Math.round(b.height * s),
            transform: `translate3d(${x}px, ${y}px, 0)`,
          }}
        >
          {order.map(({ p, w }) => (
            <img
              key={p}
              src={comicPageUrl(comic, p)}
              alt={`Page ${p + 1}`}
              draggable={false}
              decoding="async"
              onLoad={(e) => {
                const img = e.currentTarget
                const [kw, kh] = sizes[p] ?? [0, 0]
                if ((!kw || !kh) && img.naturalWidth > 0) {
                  onMeasure(p, img.naturalWidth, img.naturalHeight)
                }
              }}
              className="comic-page block h-full select-none"
              style={{ width: w }}
            />
          ))}
        </div>
      </>
    )
  }

  const slots = [index - 1, index, index + 1].filter(
    (i) => i >= 0 && i <= spreads.length
  )

  return (
    <div
      ref={rootRef}
      className="comic-stage absolute inset-0 overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-testid="comic-paged"
    >
      <div
        className="absolute inset-0"
        style={{
          transform: `translate3d(${drag.x}px, 0, 0)`,
          transition: drag.ms
            ? `transform ${drag.ms}ms cubic-bezier(0.22, 1, 0.36, 1)`
            : 'none',
        }}
      >
        {slots.map((i) => (
          <div
            key={i}
            className="absolute inset-0 overflow-hidden"
            style={{
              transform: `translate3d(${(i - index) * dir * vw}px, 0, 0)`,
            }}
            aria-hidden={i !== index}
          >
            {renderSpread(i, i === index)}
          </div>
        ))}
      </div>
    </div>
  )
}
