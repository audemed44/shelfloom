import { useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MONTH_NAMES, fmtSec } from './format'
import type { HeatmapEntry } from '../ReadingHeatmap'

const LEVELS = [
  'bg-white/[0.08]',
  'bg-primary/35',
  'bg-primary/60',
  'bg-primary',
  'bg-primary-300',
]

const arrowClass =
  'grid size-11 place-items-center text-white/60 transition-colors enabled:hover:text-white disabled:opacity-25'

/** A year as twelve small months; picking one opens it in the calendar. */
export default function YearMonths({
  year,
  data,
  month,
  onYear,
  onMonth,
}: {
  year: number
  data: HeatmapEntry[]
  /** The month open in the calendar, when it's in this year. */
  month: number | null
  onYear: (year: number) => void
  onMonth: (month: number) => void
}) {
  const months = useMemo(() => {
    const max = Math.max(1, ...data.map((d) => d.seconds))
    const byDay = new Map(data.map((d) => [d.date, d.seconds]))
    return MONTH_NAMES.map((name, m) => {
      const days = Array.from(
        { length: new Date(year, m + 1, 0).getDate() },
        (_, i) =>
          byDay.get(
            `${year}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`
          ) ?? 0
      )
      return {
        name,
        offset: (new Date(year, m, 1).getDay() + 6) % 7,
        levels: days.map((s) =>
          s ? Math.min(4, Math.ceil((s / max) * 4)) : 0
        ),
        seconds: days.reduce((a, b) => a + b, 0),
      }
    })
  }, [data, year])

  const read = data.filter(
    (d) => d.seconds > 0 && d.date.startsWith(`${year}-`)
  )
  const total = read.reduce((t, d) => t + d.seconds, 0)
  const best = Math.max(0, ...read.map((d) => d.seconds))
  const now = new Date()
  const totals = [
    { label: 'Time', value: fmtSec(total) },
    { label: 'Days read', value: String(read.length) },
    { label: 'Best day', value: fmtSec(best) },
  ]

  return (
    <div data-testid="year-months">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-lg font-bold tracking-tight">{year}</h3>
        <div className="-mr-3 flex">
          <button
            onClick={() => onYear(year - 1)}
            className={arrowClass}
            aria-label="Previous year"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            onClick={() => onYear(year + 1)}
            disabled={year >= now.getFullYear()}
            className={arrowClass}
            aria-label="Next year"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {months.map((m, i) => (
          <button
            type="button"
            key={m.name}
            onClick={() => onMonth(i + 1)}
            aria-pressed={month === i + 1}
            aria-label={`${m.name} ${year}: ${fmtSec(m.seconds)}`}
            className={`p-2 text-left transition-colors hover:bg-white/[0.08] ${month === i + 1 ? 'bg-white/[0.08]' : ''}`}
          >
            <span
              className={`mb-1.5 block text-xs font-semibold ${month === i + 1 ? 'text-white' : 'text-white/55'}`}
            >
              {m.name}
            </span>
            <span className="grid grid-cols-7 gap-0.5" aria-hidden>
              {Array.from({ length: m.offset }, (_, k) => (
                <span key={`o${k}`} />
              ))}
              {m.levels.map((l, k) => (
                <span key={k} className={`aspect-square ${LEVELS[l]}`} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3">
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
