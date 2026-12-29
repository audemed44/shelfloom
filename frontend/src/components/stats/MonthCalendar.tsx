import { ChevronLeft, ChevronRight } from 'lucide-react'
import { BOOK_COLOR_CLASSES, MONTH_NAMES, bookColorIdx, fmtSec } from './format'
import type { CalendarBook, CalendarDay } from './format'

interface MonthCalendarProps {
  year: number
  month: number
  days: CalendarDay[]
  selected: string | null
  onSelect: (day: string) => void
  onPrev: () => void
  onNext: () => void
}

const arrowClass =
  'grid size-11 place-items-center text-white/60 transition-colors hover:text-white'

/** A month of reading: each bar is a book read that day. */
export default function MonthCalendar({
  year,
  month,
  days,
  selected,
  onSelect,
  onPrev,
  onNext,
}: MonthCalendarProps) {
  const today = new Date()
  const daysInMonth = new Date(year, month, 0).getDate()
  // Monday-first grid: empty cells before day 1
  const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7
  const prefix = `${year}-${String(month).padStart(2, '0')}`

  // The previous month's days stay loaded until this month's arrive.
  const inMonth = days.filter((d) => d.date.startsWith(prefix))
  const byDay = new Map<string, CalendarBook[]>(
    inMonth.map((d) => [d.date, d.books])
  )
  const read = inMonth.flatMap((d) => d.books)
  const totals = [
    {
      label: 'Time',
      value: fmtSec(read.reduce((t, b) => t + b.duration, 0)),
    },
    {
      label: 'Days read',
      value: String(inMonth.filter((d) => d.books.length > 0).length),
    },
    {
      label: 'Titles',
      value: String(new Set(read.map((b) => b.book_id)).size),
    },
  ]

  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)
  const isCurrentMonth =
    today.getFullYear() === year && today.getMonth() + 1 === month
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-lg font-bold tracking-tight">{monthLabel}</h3>
        <div className="-mr-3 flex">
          <button
            onClick={onPrev}
            className={arrowClass}
            aria-label="Previous month"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            onClick={onNext}
            className={arrowClass}
            aria-label="Next month"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7" aria-hidden>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <div
            key={i}
            className="pb-2 text-center text-[11px] font-semibold text-white/45"
          >
            {d}
          </div>
        ))}
      </div>
      <div
        className="grid grid-cols-7 gap-px border border-white/[0.14] bg-white/[0.08]"
        data-testid="calendar-grid"
      >
        {cells.map((day, i) => {
          if (day === null) return <div key={i} className="h-12 bg-black" />
          const key = `${prefix}-${String(day).padStart(2, '0')}`
          const books = byDay.get(key) ?? []
          const isToday = isCurrentMonth && day === today.getDate()
          return (
            <button
              type="button"
              key={i}
              disabled={books.length === 0}
              onClick={() => onSelect(key)}
              title={books
                .map((b) => `${b.title} — ${fmtSec(b.duration)}`)
                .join('\n')}
              className={`flex h-12 flex-col gap-0.5 overflow-hidden bg-black p-1 text-left enabled:hover:bg-white/[0.08] ${
                key === selected
                  ? 'outline outline-2 -outline-offset-2 outline-white'
                  : isToday
                    ? 'outline outline-1 -outline-offset-1 outline-primary'
                    : ''
              }`}
              aria-label={`${monthLabel} ${day}: ${books.length} book${books.length === 1 ? '' : 's'}`}
            >
              <span
                className={`text-[11px] font-semibold leading-tight ${isToday ? 'text-primary-400' : books.length > 0 ? 'text-white/80' : 'text-white/35'}`}
              >
                {day}
              </span>
              {books.slice(0, books.length > 3 ? 2 : 3).map((b) => {
                return (
                  <span
                    key={b.book_id}
                    className={`h-1.5 w-full shrink-0 ${BOOK_COLOR_CLASSES[bookColorIdx(b.book_id)]}`}
                  />
                )
              })}
              {books.length > 3 && (
                <span className="text-[10px] font-semibold leading-none text-white/60">
                  +{books.length - 2}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-3" data-testid="month-totals">
        {totals.map((t) => (
          <div key={t.label}>
            <dt className="text-xs text-white/50">{t.label}</dt>
            <dd className="text-xl font-extrabold tracking-tight tabular-nums">
              {t.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
