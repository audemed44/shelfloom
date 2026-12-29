import { Link } from 'react-router-dom'
import { usePersistedState } from '../hooks/usePersistedState'
import type { TimeLeft, TimeLeftBook } from '../types/timeLeft'
import { getBookCoverUrl } from '../utils/bookCover'
import { fmtLeft, pickForSitting } from '../utils/timeLeft'
import { CoverImage } from './shared/CoverFallback'

const SITTINGS = [
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
  { minutes: 120, label: '2h' },
]

function Row({ book, seconds }: { book: TimeLeftBook; seconds: number }) {
  const fits = book.seconds_left <= seconds
  const gain = Math.round((seconds / book.seconds_left) * (100 - book.progress))
  return (
    <li>
      <Link
        to={
          book.readable
            ? `/books/${book.book_id}/read`
            : `/books/${book.book_id}`
        }
        className="flex items-center gap-3 border-b border-white/[0.1] py-2.5 transition-colors hover:bg-white/[0.04]"
        data-testid="time-to-read-book"
      >
        <span className="relative h-14 w-10 shrink-0 overflow-hidden bg-white/5">
          <CoverImage
            src={getBookCoverUrl(book.book_id, book.cover_path)}
            title=""
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-1 text-sm font-semibold text-white">
            {book.title}
          </span>
          <span className="block truncate text-xs text-white/50">
            {fits
              ? book.progress > 0
                ? `${fmtLeft(book.seconds_left)} left`
                : `${fmtLeft(book.seconds_left)}, not started`
              : `${fmtLeft(book.seconds_left - seconds)} left after`}
          </span>
        </span>
        {fits ? (
          <span className="shrink-0 bg-primary px-2.5 py-1.5 text-xs font-semibold text-white">
            Finish it
          </span>
        ) : (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-primary-400">
            +{Math.max(1, gain)}%
          </span>
        )}
      </Link>
    </li>
  )
}

/** What a sitting of a chosen length is enough for. */
export default function TimeToRead({ data }: { data: TimeLeft }) {
  const [minutes, setMinutes] = usePersistedState('home.sitting', 30)
  const books = pickForSitting(data, minutes * 60, new Date())
  return (
    <div>
      <div
        className="flex border border-white/25 sm:w-fit"
        role="group"
        aria-label="Time you have"
      >
        {SITTINGS.map((s) => (
          <button
            key={s.minutes}
            type="button"
            onClick={() => setMinutes(s.minutes)}
            aria-pressed={minutes === s.minutes}
            className={`min-h-11 flex-1 text-sm font-semibold transition-colors sm:w-20 sm:flex-none ${
              minutes === s.minutes
                ? 'bg-primary text-white'
                : 'text-white/65 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <ul className="mt-2">
        {books.map((b) => (
          <Row key={b.book_id} book={b} seconds={minutes * 60} />
        ))}
      </ul>
    </div>
  )
}
