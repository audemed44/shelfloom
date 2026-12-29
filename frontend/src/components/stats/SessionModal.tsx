import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'
import { api } from '../../api/client'
import { useDebounce } from '../../hooks/useDebounce'
import type { Book, PaginatedResponse } from '../../types'
import { parseUtc, toInputValue } from '../../utils/time'

export interface PickedBook {
  id: string
  title: string
}

/** A session being corrected; without one, the form adds a session. */
export interface EditableSession {
  id: number
  start_time: string
  duration: number
  pages_read: number | null
  comic: boolean
}

interface Props {
  session?: EditableSession
  /** The book read. Left out, the form asks for one. */
  book?: PickedBook
  /** The day (YYYY-MM-DD) a new session starts on; now when left out. */
  day?: string
  /** Lets the book be changed (the timeline does, a book's page doesn't). */
  canChangeBook?: boolean
  onClose: () => void
  onSaved: () => void
}

const inputClass =
  'w-full border border-white/15 bg-black px-3 py-2.5 text-base text-white placeholder-white/30 focus:border-primary focus:outline-none sm:text-sm'
const labelClass = 'mb-2 block text-xs font-semibold text-white/60'

function BookPicker({ onPick }: { onPick: (b: PickedBook) => void }) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Book[] | null>(null)
  const search = useDebounce(query.trim(), 250)

  useEffect(() => {
    if (!search) {
      setFound(null)
      return
    }
    let cancelled = false
    const params = new URLSearchParams({ search, per_page: '6' })
    api
      .get<PaginatedResponse<Book>>(`/api/books?${params}`)
      .then((r) => !cancelled && setFound(r?.items ?? []))
      .catch(() => !cancelled && setFound([]))
    return () => {
      cancelled = true
    }
  }, [search])

  return (
    <div>
      <div className="relative">
        <Search
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a book"
          aria-label="Find a book"
          className={`${inputClass} pl-9`}
          data-testid="session-book-search"
        />
      </div>
      {found && (
        <ul className="border border-t-0 border-white/15">
          {found.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => onPick({ id: String(b.id), title: b.title })}
                className="block min-h-11 w-full px-3 py-2 text-left text-sm text-white hover:bg-white/[0.08]"
              >
                <span className="line-clamp-1 font-semibold">{b.title}</span>
                {b.author && (
                  <span className="line-clamp-1 text-xs text-white/50">
                    {b.author}
                  </span>
                )}
              </button>
            </li>
          ))}
          {found.length === 0 && (
            <li className="px-3 py-3 text-sm text-white/50">No books match.</li>
          )}
        </ul>
      )}
    </div>
  )
}

function errorText(err: unknown): string {
  const detail = (err as { data?: { detail?: unknown } })?.data?.detail
  if (typeof detail === 'string') return detail
  const msg = (detail as { msg?: string }[] | undefined)?.[0]?.msg
  return msg ?? 'Could not save the session.'
}

export default function SessionModal({
  session,
  book: initialBook,
  day,
  canChangeBook = false,
  onClose,
  onSaved,
}: Props) {
  const now = new Date()
  const initialStart = session
    ? toInputValue(parseUtc(session.start_time))
    : day && day !== toInputValue(now).slice(0, 10)
      ? `${day}T20:00`
      : toInputValue(now)
  const initialHours = session ? Math.floor(session.duration / 3600) : 0
  const initialMinutes = session
    ? Math.floor((session.duration % 3600) / 60)
    : 0

  const [start, setStart] = useState(initialStart)
  const [hours, setHours] = useState(initialHours ? String(initialHours) : '')
  const [minutes, setMinutes] = useState(
    initialMinutes ? String(initialMinutes) : ''
  )
  const [pages, setPages] = useState(
    session?.pages_read != null ? String(session.pages_read) : ''
  )
  const [book, setBook] = useState<PickedBook | null>(initialBook ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const seconds =
    parseInt(hours || '0', 10) * 3600 + parseInt(minutes || '0', 10) * 60
  const lengthChanged =
    parseInt(hours || '0', 10) !== initialHours ||
    parseInt(minutes || '0', 10) !== initialMinutes

  const save = async () => {
    if (session) {
      // Only what changed is sent, so a start or length shown to the minute
      // doesn't lose its seconds.
      const patch: Record<string, unknown> = {}
      if (start !== initialStart)
        patch.start_time = new Date(start).toISOString()
      if (lengthChanged) patch.duration = seconds
      if (pages && parseInt(pages, 10) !== session.pages_read)
        patch.pages_read = parseInt(pages, 10)
      if (book && initialBook && book.id !== initialBook.id)
        patch.book_id = book.id
      if (Object.keys(patch).length === 0) return
      await api.patch(
        `/api/${session.comic ? 'comic-sessions' : 'sessions'}/${session.id}`,
        patch
      )
      return
    }
    await api.post(`/api/books/${book?.id}/sessions`, {
      start_time: new Date(start).toISOString(),
      duration: seconds > 0 ? seconds : null,
      pages_read: pages ? parseInt(pages, 10) : null,
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!start) return setError('Date and time is required.')
    if (!session && !book) return setError('Pick the book you read.')
    if (session ? lengthChanged && seconds <= 0 : canChangeBook && seconds <= 0)
      return setError('Enter how long you read.')
    setSaving(true)
    setError(null)
    try {
      await save()
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setSaving(false)
    }
  }

  // Portalled: the page sits under the phone tab bar, which would cover the
  // bottom sheet's buttons.
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90dvh] w-full max-w-md flex-col border border-white/15 bg-ink-900 animate-scale-in"
        role="dialog"
        aria-label={session ? 'Edit session' : 'Add session'}
        data-testid="session-modal"
      >
        <div className="flex items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
          <h2 className="text-base font-bold tracking-tight">
            {session ? 'Edit session' : 'Add session'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="grid size-11 place-items-center text-white/50 hover:text-white"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {!session?.comic && (canChangeBook || !book) && (
            <div>
              <p className={labelClass}>Book</p>
              {book ? (
                <div className="flex items-center justify-between gap-3 border border-white/15 py-1 pl-3">
                  <span className="line-clamp-2 text-sm font-semibold">
                    {book.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBook(null)}
                    className="min-h-10 shrink-0 px-3 text-xs font-semibold text-primary-400 hover:text-white"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <BookPicker onPick={setBook} />
              )}
            </div>
          )}

          <label className="block">
            <span className={labelClass}>Started</span>
            <input
              type="datetime-local"
              value={start}
              max={toInputValue(now)}
              onChange={(e) => setStart(e.target.value)}
              className={inputClass}
              data-testid="session-start-time"
            />
          </label>

          <div>
            <p className={labelClass}>Time read</p>
            <div className="flex gap-3">
              <label className="flex flex-1 items-center gap-2 text-xs text-white/50">
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="24"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  placeholder="0"
                  className={inputClass}
                  data-testid="session-hours"
                />
                hours
              </label>
              <label className="flex flex-1 items-center gap-2 text-xs text-white/50">
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="59"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  placeholder="0"
                  className={inputClass}
                  data-testid="session-minutes"
                />
                minutes
              </label>
            </div>
          </div>

          <label className="block">
            <span className={labelClass}>Pages read</span>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={pages}
              onChange={(e) => setPages(e.target.value)}
              placeholder="Optional"
              className={inputClass}
              data-testid="session-pages"
            />
          </label>
        </div>

        <div className="border-t border-white/10 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <p className="mb-3 text-sm text-red-400" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 border border-white/20 px-5 text-sm font-semibold text-white/70 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-600 disabled:opacity-40"
              data-testid="session-save"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  )
}
