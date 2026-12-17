import { describe, expect, it } from 'vitest'
import {
  buildSpreads,
  clampOffset,
  fitScale,
  spreadBox,
  spreadOf,
  wantsDouble,
  type PageSize,
} from '../comics/layout'

const P: PageSize = [700, 1000]
const W: PageSize = [1400, 1000]

describe('buildSpreads', () => {
  it('shows one page at a time in single mode', () => {
    expect(buildSpreads([P, P, P], false)).toEqual([[0], [1], [2]])
  })

  it('keeps the cover alone and pairs the rest', () => {
    expect(buildSpreads([P, P, P, P, P], true)).toEqual([[0], [1, 2], [3, 4]])
  })

  it('leaves a lone last page alone', () => {
    expect(buildSpreads([P, P, P, P], true)).toEqual([[0], [1, 2], [3]])
  })

  it('keeps wide pages alone and re-pairs after them', () => {
    expect(buildSpreads([P, P, W, P, P], true)).toEqual([[0], [1], [2], [3, 4]])
  })

  it('shifts the pairing by one page', () => {
    expect(buildSpreads([P, P, P, P], true, true)).toEqual([
      [0, 1],
      [2, 3],
    ])
  })

  it('treats unmeasured pages as portrait', () => {
    expect(
      buildSpreads(
        [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        true
      )
    ).toEqual([[0], [1, 2]])
  })

  it('handles an empty book', () => {
    expect(buildSpreads([], true)).toEqual([])
  })
})

describe('spreadOf', () => {
  it('finds the spread holding a page', () => {
    const spreads = [[0], [1, 2], [3, 4]]
    expect(spreadOf(spreads, 0)).toBe(0)
    expect(spreadOf(spreads, 2)).toBe(1)
    expect(spreadOf(spreads, 4)).toBe(2)
    expect(spreadOf(spreads, 99)).toBe(2)
  })
})

describe('geometry', () => {
  it('lays pages side by side at one height', () => {
    const box = spreadBox([P, [350, 500]], [0, 1])
    expect(box.height).toBe(1000)
    expect(box.widths).toEqual([700, 700])
    expect(box.width).toBe(1400)
  })

  it('fits to the screen, width or height', () => {
    expect(fitScale(1000, 2000, 500, 500, 'screen')).toBe(0.25)
    expect(fitScale(1000, 2000, 500, 500, 'width')).toBe(0.5)
    expect(fitScale(1000, 2000, 500, 500, 'height')).toBe(0.25)
  })

  it('centres small content and bounds large content', () => {
    expect(clampOffset(-50, 100, 300)).toBe(100)
    expect(clampOffset(50, 600, 300)).toBe(0)
    expect(clampOffset(-900, 600, 300)).toBe(-300)
    expect(clampOffset(-100, 600, 300)).toBe(-100)
  })

  it('shows two pages on wide screens only', () => {
    expect(wantsDouble(1180, 820)).toBe(true) // iPad landscape
    expect(wantsDouble(1440, 900)).toBe(true) // MacBook
    expect(wantsDouble(820, 1180)).toBe(false) // iPad portrait
    expect(wantsDouble(844, 390)).toBe(false) // phone landscape
  })
})
