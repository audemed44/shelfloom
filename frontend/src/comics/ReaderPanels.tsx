import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, X } from 'lucide-react'
import type { Comic, ComicMode, ComicSeries } from '../types/comics'
import type { ComicPrefs } from './prefs'
import { comicCoverUrl, comicNumber, comicThumbUrl } from './urls'

function Segmented<T extends string>({
  value,
  options,
  onChange,
  testId,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  testId?: string
}) {
  return (
    <div
      className="grid border border-white/15"
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
      data-testid={testId}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={o.value === value}
          className={`px-2 py-2.5 text-xs font-semibold transition-colors ${
            o.value === value
              ? 'bg-white text-black'
              : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-semibold tracking-widest text-white/40">
        {label}
      </p>
      {children}
    </div>
  )
}

const MODE_LABEL: Record<ComicMode, string> = {
  ltr: 'Left to right',
  rtl: 'Right to left',
  vertical: 'Vertical',
}

/** Reading settings: a bottom sheet on phones, a side panel elsewhere. */
export function SettingsSheet({
  series,
  prefs,
  shift,
  twoPages,
  onMode,
  onPrefs,
  onShift,
  onClose,
}: {
  series: ComicSeries
  prefs: ComicPrefs
  shift: boolean
  /** Whether two pages are on screen now (shift only matters then). */
  twoPages: boolean
  onMode: (mode: ComicMode | 'auto') => void
  onPrefs: (p: ComicPrefs) => void
  onShift: (on: boolean) => void
  onClose: () => void
}) {
  const vertical = series.mode === 'vertical'
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-stretch sm:justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      data-testid="comic-settings"
    >
      <div className="max-h-[85dvh] w-full overflow-y-auto border-t border-white/15 bg-ink-900 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 animate-fade-up sm:max-h-none sm:w-96 sm:border-l sm:border-t-0 sm:pt-[calc(1rem+env(safe-area-inset-top))]">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-sm font-black tracking-widest text-white">
            Reading
          </h2>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="p-1 text-white/50 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>
        <div className="space-y-6">
          <Row label={`Direction · ${series.name}`}>
            <Segmented<ComicMode | 'auto'>
              value={series.reading_mode ?? 'auto'}
              onChange={onMode}
              testId="mode-picker"
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'ltr', label: 'L → R' },
                { value: 'rtl', label: 'R ← L' },
                { value: 'vertical', label: 'Scroll' },
              ]}
            />
            <p className="text-xs text-white/40 normal-case">
              {series.reading_mode == null
                ? `Auto picked ${MODE_LABEL[series.mode].toLowerCase()}. `
                : ''}
              Saved for every book in this series.
            </p>
          </Row>

          {vertical ? (
            <Row label="Column width">
              <Segmented
                value={prefs.width}
                onChange={(width) => onPrefs({ ...prefs, width })}
                options={[
                  { value: 'narrow', label: 'Narrow' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'full', label: 'Full' },
                ]}
              />
            </Row>
          ) : (
            <>
              <Row label="Pages on screen">
                <Segmented
                  value={prefs.layout}
                  onChange={(layout) => onPrefs({ ...prefs, layout })}
                  testId="layout-picker"
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'single', label: 'One' },
                    { value: 'double', label: 'Two' },
                  ]}
                />
                <p className="text-xs text-white/40 normal-case">
                  Auto shows two pages side by side on a wide screen.
                </p>
              </Row>
              {twoPages && (
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span className="text-sm text-white/80 normal-case">
                    Shift pairs by one page
                    <span className="block text-xs text-white/40">
                      For spreads that are split across the wrong pages
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={shift}
                    onChange={(e) => onShift(e.target.checked)}
                    className="size-5 accent-primary"
                  />
                </label>
              )}
              <Row label="Fit">
                <Segmented
                  value={prefs.fit}
                  onChange={(fit) => onPrefs({ ...prefs, fit })}
                  testId="fit-picker"
                  options={[
                    { value: 'screen', label: 'Screen' },
                    { value: 'width', label: 'Width' },
                    { value: 'height', label: 'Height' },
                  ]}
                />
              </Row>
              <label className="flex cursor-pointer items-center justify-between gap-4">
                <span className="text-sm text-white/80 normal-case">
                  Tap the sides to turn pages
                </span>
                <input
                  type="checkbox"
                  checked={prefs.tapTurn}
                  onChange={(e) =>
                    onPrefs({ ...prefs, tapTurn: e.target.checked })
                  }
                  className="size-5 accent-primary"
                />
              </label>
            </>
          )}
          <p className="hidden border-t border-white/10 pt-4 text-xs leading-relaxed text-white/35 normal-case sm:block">
            Keys: ← → turn pages · space reads down the page · + − 0 zoom · F
            full screen · G pages
          </p>
        </div>
      </div>
    </div>
  )
}

/** Every page as a thumbnail; pick one to jump there. */
export function PageGrid({
  comic,
  current,
  onPick,
  onClose,
}: {
  comic: Comic
  current: number[]
  onPick: (page: number) => void
  onClose: () => void
}) {
  const currentRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'center' })
  }, [])
  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-black/95 animate-fade-in"
      data-testid="comic-page-grid"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6">
        <h2 className="text-sm font-black tracking-widest text-white">Pages</h2>
        <button
          onClick={onClose}
          aria-label="Close pages"
          className="p-1 text-white/50 hover:text-white"
        >
          <X size={20} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-6">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
          {Array.from({ length: comic.page_count }, (_, p) => {
            const here = current.includes(p)
            return (
              <button
                key={p}
                ref={here && p === current[0] ? currentRef : undefined}
                onClick={() => onPick(p)}
                className="group text-left"
              >
                <div
                  className={`aspect-[2/3] overflow-hidden bg-white/5 ${
                    here
                      ? 'outline outline-2 outline-offset-2 outline-primary'
                      : ''
                  }`}
                >
                  <img
                    src={comicThumbUrl(comic, p)}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-contain transition-opacity group-hover:opacity-80"
                  />
                </div>
                <p
                  className={`mt-1 text-[11px] tabular-nums ${
                    here ? 'text-primary-400' : 'text-white/40'
                  }`}
                >
                  {p + 1}
                </p>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** After the last page: on to the next book, or back to the series. */
export function EndCard({
  comic,
  series,
  next,
  onNext,
}: {
  comic: Comic
  series: ComicSeries
  next: Comic | null
  onNext: () => void
}) {
  return (
    <div className="w-full max-w-sm text-center" data-testid="comic-end">
      <div className="mx-auto mb-4 flex size-10 items-center justify-center bg-primary text-white">
        <Check size={20} />
      </div>
      <p className="text-[10px] font-semibold tracking-widest text-white/40">
        Finished
      </p>
      <h2
        className="mt-1 text-2xl font-extrabold tracking-tight text-white normal-case"
        data-normal-case
      >
        {comic.title}
      </h2>
      {next ? (
        <button
          onClick={onNext}
          data-testid="comic-next"
          className="mt-8 flex w-full items-center gap-4 border border-white/15 bg-white/[0.03] p-3 text-left transition-colors hover:border-white"
        >
          <img
            src={comicCoverUrl(next.id, next.version)}
            alt=""
            className="h-24 w-16 shrink-0 bg-white/5 object-cover"
          />
          <span className="min-w-0">
            <span className="block text-[10px] font-semibold tracking-widest text-primary-400">
              Up next {comicNumber(next.number)}
            </span>
            <span
              className="mt-1 block truncate text-base font-bold text-white normal-case"
              data-normal-case
            >
              {next.title}
            </span>
            <span className="mt-1 block text-xs text-white/40">
              {next.page_count} pages
            </span>
          </span>
        </button>
      ) : (
        <p className="mt-6 text-sm text-white/50 normal-case">
          That&rsquo;s the last one in {series.name}.
        </p>
      )}
      <Link
        to={`/comics/series/${series.id}`}
        className="mt-4 inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold tracking-widest text-white/50 hover:text-white"
      >
        <ArrowLeft size={14} /> Back to series
      </Link>
    </div>
  )
}
