/** Volumes missing between two owned ones. */
export interface SeriesGap {
  from: number
  to: number
}

// Positions further apart than this are years or issue numbers, not volumes.
const MAX_GAP = 20

/**
 * Finds whole-numbered volumes missing between owned ones, keyed by the
 * position (in `sequences`) of the book after the gap. Only gaps count:
 * nothing says whether there are volumes after the last one.
 */
export function seriesGaps(
  sequences: (number | null | undefined)[]
): Map<number, SeriesGap> {
  const gaps = new Map<number, SeriesGap>()
  let last: number | null = null
  sequences.forEach((seq, i) => {
    if (seq == null) return
    if (last !== null) {
      const from = Math.floor(last) + 1
      const to = Math.ceil(seq) - 1
      if (from <= to && to - from < MAX_GAP) gaps.set(i, { from, to })
    }
    last = last === null ? seq : Math.max(last, seq)
  })
  return gaps
}

export function gapCount(gaps: Map<number, SeriesGap>): number {
  let n = 0
  for (const g of gaps.values()) n += g.to - g.from + 1
  return n
}

/** "Volume 5", "Volumes 5–7" */
export function gapLabel({ from, to }: SeriesGap): string {
  return from === to ? `Volume ${from}` : `Volumes ${from}–${to}`
}
