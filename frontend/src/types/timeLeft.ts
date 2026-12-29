export interface TimeLeftBook {
  book_id: string
  title: string
  author: string | null
  cover_path: string | null
  /** Opens in the web reader. */
  readable: boolean
  progress: number
  seconds_left: number
  last_read: string | null
}

export interface TimeLeft {
  /** Average reading a day over the last two weeks. */
  daily_seconds: number
  /** Books in progress, the latest read first. */
  reading: TimeLeftBook[]
  /** Short unread books that are up next, the longest first. */
  short: TimeLeftBook[]
}
