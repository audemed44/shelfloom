/**
 * Saves the page reached, a moment after the reader stops turning pages,
 * and at once when the page is hidden (closing the tab, switching apps).
 */
export class ComicProgressSaver {
  private pending: number | null = null
  private saved: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  onSaved?: (page: number, finished: boolean) => void
  onError?: () => void

  constructor(
    private comicId: number,
    private delay = 800
  ) {}

  /** Records the page reached; saved after `delay` ms of quiet. */
  set(page: number) {
    if (page === this.saved && this.pending == null) return
    this.pending = page
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delay)
  }

  /** Saves now. keepalive lets the request outlive the page. */
  async flush(keepalive = false) {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const page = this.pending
    if (page == null) return
    this.pending = null
    try {
      const res = await fetch(`/api/comics/${this.comicId}/progress`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page }),
        keepalive,
      })
      if (!res.ok) throw new Error(String(res.status))
      const body = (await res.json()) as { finished_at: string | null }
      this.saved = page
      this.onSaved?.(page, !!body.finished_at)
    } catch {
      // Try again with the next page turn.
      if (this.pending == null) this.pending = page
      this.onError?.()
    }
  }

  dispose() {
    void this.flush(true)
  }
}
