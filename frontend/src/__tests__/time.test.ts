import { describe, expect, it } from 'vitest'
import { daysBetween, parseUtc } from '../utils/time'

describe('server times', () => {
  it('reads a time without an offset as UTC', () => {
    expect(parseUtc('2026-03-10T10:00:00').toISOString()).toBe(
      '2026-03-10T10:00:00.000Z'
    )
    expect(parseUtc('2026-03-10T10:00:00+05:30').toISOString()).toBe(
      '2026-03-10T04:30:00.000Z'
    )
    expect(daysBetween('2026-03-06', '2026-03-10')).toBe(4)
  })
})
