export type ComicMode = 'ltr' | 'rtl' | 'vertical'

export interface Comic {
  id: number
  series_id: number
  series_name: string
  file_size: number
  format: 'cbz' | 'cbr'
  title: string
  number: number | null
  right_to_left: boolean
  tall: boolean
  page_count: number
  current_page: number
  last_read_at: string | null
  finished_at: string | null
  date_added: string
  version: string
}

export interface ComicSeries {
  id: number
  name: string
  reading_mode: ComicMode | null
  mode: ComicMode
  folder: string
  comic_count: number
  finished_count: number
  pages_read: number
  page_total: number
  cover_comic_id: number
  cover_version: string
  last_read_at: string | null
  last_added_at: string | null
  next: Comic | null
}

export interface ComicLibrary {
  enabled: boolean
  path: string
  series: ComicSeries[]
  continue: Comic[]
}

export interface ComicSeriesDetail {
  series: ComicSeries
  comics: Comic[]
}

export interface ComicDetail {
  comic: Comic
  /** [width, height] per page; 0 when the server couldn't measure it. */
  pages: [number, number][]
  summary: string | null
  writer: string | null
  year: number | null
  series: ComicSeries
  prev: Comic | null
  next: Comic | null
  /** Set when opened from a reading order: prev and next follow it. */
  order: { id: number; name: string } | null
}

/** A named list of comics read one after another, across series. */
export interface ComicOrder {
  id: number
  name: string
  comic_count: number
  finished_count: number
  pages_read: number
  page_total: number
  /** The first few comics, for the card. */
  covers: Comic[]
  /** The first comic not finished yet, in order. */
  next: Comic | null
}

export interface ComicOrderDetail {
  order: ComicOrder
  comics: Comic[]
}
