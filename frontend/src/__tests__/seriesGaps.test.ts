import { describe, expect, it } from 'vitest'
import { gapCount, gapLabel, seriesGaps } from '../utils/seriesGaps'

describe('series gaps', () => {
  it('finds volumes missing between owned ones', () => {
    const gaps = seriesGaps([null, 1, 2, 2.5, 4, 7, 7, 8])
    expect([...gaps].map(([i, g]) => [i, gapLabel(g)])).toEqual([
      [4, 'Volume 3'],
      [5, 'Volumes 5–6'],
    ])
    expect(gapCount(gaps)).toBe(3)
  })
  it('ignores volumes before the first, novellas and years', () => {
    expect(seriesGaps([3, 3.5, 4, 2019]).size).toBe(0)
  })
})
