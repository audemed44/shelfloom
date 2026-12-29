import { useMemo, useState } from 'react'
import {
  fmtSec,
  fmtTick,
  fmtValue,
  niceScale,
  pickLabelIndices,
  seriesItems,
} from './format'
import type { BarItem, Granularity, TimeSeriesEntry, ValueKind } from './format'

/** Y axis, gridlines and a plot area; tick labels sit exactly on their gridlines. */
function PlotFrame({
  kind,
  scale,
  height,
  below,
  children,
}: {
  kind: ValueKind
  scale: { top: number; ticks: number[] }
  height: number
  below?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex gap-2">
      <div className="relative w-9 shrink-0" style={{ height }} aria-hidden>
        {scale.ticks.map((t) => (
          <span
            key={t}
            className="absolute right-0 translate-y-1/2 whitespace-nowrap text-[11px] font-semibold leading-none tabular-nums text-white/55"
            style={{ bottom: `${(t / scale.top) * 100}%` }}
          >
            {fmtTick(t, kind)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative border-b border-white/25" style={{ height }}>
          {scale.ticks.slice(1).map((t) => (
            <div
              key={t}
              className="pointer-events-none absolute inset-x-0 border-t border-white/[0.07]"
              style={{ bottom: `${(t / scale.top) * 100}%` }}
            />
          ))}
          {children}
        </div>
        {below}
      </div>
    </div>
  )
}

/** Category labels under a plot, centred on their bar and never truncated. */
function XLabels({
  labels,
  count,
  active,
}: {
  labels: { index: number; text: string }[]
  count: number
  active: number | null
}) {
  return (
    <div className="relative mt-1.5 h-4" aria-hidden>
      {labels.map(({ index, text }, k) => {
        const centre = ((index + 0.5) / count) * 100
        const style: React.CSSProperties =
          k === 0 && centre < 10
            ? { left: 0 }
            : k === labels.length - 1 && centre > 90
              ? { right: 0 }
              : { left: `${centre}%`, transform: 'translateX(-50%)' }
        return (
          <span
            key={index}
            className={`absolute whitespace-nowrap text-[11px] font-semibold leading-none ${active === index ? 'text-white' : 'text-white/55'}`}
            style={style}
          >
            {text}
          </span>
        )
      })}
    </div>
  )
}

/**
 * Single-series bar chart. Hover (or tap) a bar to read it; otherwise the
 * readout names the peak.
 */
export function Bars({
  items,
  kind,
  height = 180,
  labelIndices,
  labelText,
  empty = 'No data for this period',
  'data-testid': testId,
}: {
  items: BarItem[]
  kind: ValueKind
  height?: number
  labelIndices?: number[]
  labelText?: (item: BarItem, index: number) => string
  empty?: string
  'data-testid'?: string
}) {
  const [active, setActive] = useState<number | null>(null)
  if (items.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-xs text-white/50"
        style={{ height }}
        data-testid={testId}
      >
        {empty}
      </div>
    )
  }
  const max = Math.max(0, ...items.map((i) => i.value))
  const scale = niceScale(max, kind)
  const peak = items.reduce(
    (b, it, i) => (it.value > items[b].value ? i : b),
    0
  )
  const n = items.length
  const gap = n > 45 ? '' : n > 16 ? 'gap-px' : 'gap-1'
  const shown = active !== null ? items[active] : null
  const labels = (labelIndices ?? pickLabelIndices(n)).map((index) => ({
    index,
    text: labelText ? labelText(items[index], index) : items[index].label,
  }))
  return (
    <div data-testid={testId}>
      <p className="mb-2 h-4 truncate text-[11px] font-semibold tabular-nums">
        {shown ? (
          <>
            <span className="text-white/55">{shown.detail} — </span>
            <span className="text-primary-400">
              {fmtValue(shown.value, kind)}
            </span>
          </>
        ) : max > 0 ? (
          <span className="text-white/55">
            Most: {items[peak].detail} — {fmtValue(items[peak].value, kind)}
          </span>
        ) : (
          <span className="text-white/55">Nothing recorded</span>
        )}
      </p>
      <PlotFrame
        kind={kind}
        scale={scale}
        height={height}
        below={<XLabels labels={labels} count={n} active={active} />}
      >
        <div
          className={`absolute inset-0 flex items-end ${gap}`}
          onMouseLeave={() => setActive(null)}
        >
          {items.map((it, i) => (
            <div
              key={it.key}
              className="flex h-full min-w-0 flex-1 cursor-default items-end"
              onMouseEnter={() => setActive(i)}
              onClick={() => setActive(active === i ? null : i)}
              aria-label={`${it.detail}: ${fmtValue(it.value, kind)}`}
            >
              {it.value > 0 && (
                <div
                  className={`w-full transition-colors ${active === i ? 'bg-white' : 'bg-primary'}`}
                  style={{
                    height: `${Math.max(1.5, (it.value / scale.top) * 100)}%`,
                  }}
                />
              )}
            </div>
          ))}
        </div>
      </PlotFrame>
    </div>
  )
}

export function BarChart({
  data,
  granularity,
  height = 192,
  'data-testid': testId,
}: {
  data: TimeSeriesEntry[]
  granularity: Granularity
  height?: number
  'data-testid'?: string
}) {
  const items = useMemo(
    () => seriesItems(data, granularity),
    [data, granularity]
  )
  return <Bars items={items} kind="time" height={height} data-testid={testId} />
}

export function HorizontalBar({
  label,
  value,
  max,
  sub,
}: {
  label: string
  value: number
  max: number
  sub?: string
}) {
  const pct = max > 0 ? (value / max) * 100 : 0
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs font-semibold">
        <span className="text-white/70 truncate mr-4">{label}</span>
        <span className="text-white/55 shrink-0">{sub ?? fmtSec(value)}</span>
      </div>
      <div className="h-1.5 w-full bg-white/5">
        <div
          className="h-full bg-primary transition-all"
          style={{ width: `${pct}%`, opacity: 0.4 + (pct / 100) * 0.6 }}
        />
      </div>
    </div>
  )
}

export function GranularityToggle({
  value,
  onChange,
}: {
  value: Granularity
  onChange: (g: Granularity) => void
}) {
  return (
    <div className="flex border border-white/25">
      {(['day', 'week', 'month'] as Granularity[]).map((g) => (
        <button
          key={g}
          onClick={() => onChange(g)}
          data-testid={`gran-${g}`}
          aria-pressed={value === g}
          className={`min-h-10 px-4 text-xs font-semibold capitalize transition-colors ${
            value === g
              ? 'bg-white text-black'
              : 'text-white/55 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          {g}
        </button>
      ))}
    </div>
  )
}

const HOUR_LABELS: Record<number, string> = {
  0: '00:00',
  6: '06:00',
  12: '12:00',
  18: '18:00',
}

export function TimeOfDayHistogram({
  data,
}: {
  data: { hour: number; seconds: number }[]
}) {
  const items: BarItem[] = data.map((d) => ({
    key: String(d.hour),
    label: HOUR_LABELS[d.hour] ?? '',
    detail: `${String(d.hour).padStart(2, '0')}:00–${String((d.hour + 1) % 24).padStart(2, '0')}:00`,
    value: d.seconds,
  }))
  return (
    <Bars
      items={items}
      kind="time"
      height={150}
      labelIndices={[0, 6, 12, 18]}
      data-testid="time-of-day"
    />
  )
}

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

export function DayOfWeekChart({
  data,
}: {
  data: { weekday: number; seconds: number }[]
}) {
  // SQLite weekday: 0=Sun … 6=Sat → render Mon-Sun
  const items: BarItem[] = [1, 2, 3, 4, 5, 6, 0].map((w) => ({
    key: String(w),
    label: WEEKDAYS[w].slice(0, 3),
    detail: WEEKDAYS[w],
    value: data.find((d) => d.weekday === w)?.seconds ?? 0,
  }))
  return (
    <Bars items={items} kind="time" height={120} data-testid="day-of-week" />
  )
}
