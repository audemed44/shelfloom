/** [width, height] of a page; 0×0 when not known yet. */
export type PageSize = [number, number]

/** A page wider than it is tall: already a two-page spread in the file. */
export function isWide([w, h]: PageSize): boolean {
  return w > 0 && h > 0 && w > h
}

/**
 * Groups pages into what is on screen at once, in reading order.
 *
 * Single: one page each. Double: facing pages side by side, with the cover
 * alone (like a printed book) and wide pages (spreads already) alone.
 * `shift` moves the pairing by one page, for books whose spreads land on
 * the wrong pair (an extra or missing page somewhere before them).
 */
export function buildSpreads(
  sizes: PageSize[],
  double: boolean,
  shift = false
): number[][] {
  const n = sizes.length
  if (!double) return Array.from({ length: n }, (_, i) => [i])
  const out: number[][] = []
  let i = 0
  // The cover stands alone, unless shifted.
  if (n > 0 && !shift) {
    out.push([0])
    i = 1
  }
  while (i < n) {
    const here = sizes[i]
    const next = i + 1 < n ? sizes[i + 1] : null
    if (isWide(here) || next == null || isWide(next)) {
      out.push([i])
      i += 1
    } else {
      out.push([i, i + 1])
      i += 2
    }
  }
  return out
}

/** Index of the spread holding page `page`. */
export function spreadOf(spreads: number[][], page: number): number {
  for (let i = 0; i < spreads.length; i++) {
    if (spreads[i].includes(page)) return i
  }
  return Math.max(0, spreads.length - 1)
}

/** Whether a screen this size should show two pages at once in Auto. */
export function wantsDouble(width: number, height: number): boolean {
  return width > height && width >= 900 && height >= 500
}

/**
 * Size of a spread laid out with every page at the same height (1000
 * units), so pages of slightly different sizes line up.
 */
export function spreadBox(
  sizes: PageSize[],
  pages: number[]
): { width: number; height: number; widths: number[] } {
  const widths = pages.map((p) => {
    const [w, h] = sizes[p] ?? [0, 0]
    return w > 0 && h > 0 ? (1000 * w) / h : 1000 / 1.5
  })
  return { width: widths.reduce((a, b) => a + b, 0), height: 1000, widths }
}

export type Fit = 'screen' | 'width' | 'height'

/** Scale that fits a box of w×h into the viewport. */
export function fitScale(
  w: number,
  h: number,
  vw: number,
  vh: number,
  fit: Fit
): number {
  if (w <= 0 || h <= 0 || vw <= 0 || vh <= 0) return 1
  if (fit === 'width') return vw / w
  if (fit === 'height') return vh / h
  return Math.min(vw / w, vh / h)
}

/**
 * Keeps an offset within bounds: content smaller than the viewport is
 * centred; larger content can't be dragged past its edges.
 */
export function clampOffset(
  offset: number,
  content: number,
  viewport: number
): number {
  if (content <= viewport) return (viewport - content) / 2
  return Math.min(0, Math.max(viewport - content, offset))
}
