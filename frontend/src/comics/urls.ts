import type { Comic } from '../types/comics'

type ComicRef = Pick<Comic, 'id' | 'version'>

export const comicCoverUrl = (id: number, version: string) =>
  `/api/comics/${id}/cover?v=${version}`

export const comicPageUrl = (c: ComicRef, page: number) =>
  `/api/comics/${c.id}/pages/${page}?v=${c.version}`

export const comicThumbUrl = (c: ComicRef, page: number) =>
  `/api/comics/${c.id}/thumbs/${page}?v=${c.version}`

/** "#12", "#3.5" or "" — the number a comic carries in its series. */
export function comicNumber(n: number | null): string {
  if (n == null) return ''
  return `#${Number.isInteger(n) ? n : n.toFixed(1)}`
}

/** Fraction read: 1 when finished, else the page reached. */
export function comicProgress(
  c: Pick<Comic, 'finished_at' | 'current_page' | 'page_count' | 'last_read_at'>
): number {
  if (c.finished_at) return 1
  if (!c.last_read_at || c.page_count <= 0) return 0
  return Math.min(1, (c.current_page + 1) / c.page_count)
}
