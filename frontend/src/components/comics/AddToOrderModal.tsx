import { createPortal } from 'react-dom'
import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ListPlus, Search, X } from 'lucide-react'
import { useApi } from '../../hooks/useApi'
import type {
  ComicLibrary,
  ComicSeries,
  ComicSeriesDetail,
} from '../../types/comics'
import { comicNumber } from '../../comics/urls'

function SeriesBooks({
  series,
  taken,
  picked,
  onToggle,
}: {
  series: ComicSeries
  taken: Set<number>
  picked: number[]
  onToggle: (id: number) => void
}) {
  const { data } = useApi<ComicSeriesDetail>(`/api/comic-series/${series.id}`)
  if (!data) return <div className="skeleton m-3 h-8" />
  return (
    <ul className="border-t border-white/[0.08] bg-white/[0.02]">
      {data.comics.map((c) => {
        const inOrder = taken.has(c.id)
        const order = picked.indexOf(c.id)
        return (
          <li key={c.id}>
            <label
              className={`flex items-center gap-3 px-4 py-2.5 text-sm normal-case ${
                inOrder
                  ? 'text-white/30'
                  : 'cursor-pointer text-white/80 hover:bg-white/[0.06]'
              }`}
            >
              <input
                type="checkbox"
                disabled={inOrder}
                checked={inOrder || order >= 0}
                onChange={() => onToggle(c.id)}
                className="size-4 accent-primary"
              />
              <span className="min-w-0 flex-1 truncate">
                {comicNumber(c.number)} {c.title}
              </span>
              {inOrder ? (
                <span className="text-xs">in the order</span>
              ) : (
                order >= 0 && (
                  <span className="text-xs font-semibold tabular-nums text-primary-400">
                    {order + 1}
                  </span>
                )
              )}
            </label>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Pick comics from any series to add to a reading order. They're added in
 * the order they were ticked.
 */
export default function AddToOrderModal({
  taken,
  onAdd,
  onClose,
}: {
  /** Comic ids already in the order. */
  taken: number[]
  onAdd: (ids: number[]) => void
  onClose: () => void
}) {
  const { data } = useApi<ComicLibrary>('/api/comics')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const takenSet = useMemo(() => new Set(taken), [taken])

  const series = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (data?.series ?? []).filter(
      (s) => !q || s.name.toLowerCase().includes(q)
    )
  }, [data, query])

  const toggle = (id: number) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  // Portalled: the page sits under the phone tab bar, which would cover
  // the bottom sheet's buttons.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      data-testid="add-to-order-modal"
    >
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col border border-white/10 bg-ink-900 animate-scale-in">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-7 items-center justify-center bg-primary text-white">
              <ListPlus size={14} />
            </div>
            <h3 className="text-sm font-black tracking-widest text-white">
              Add to order
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-white/40 transition-colors hover:text-white"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>
        <div className="relative border-b border-white/10 p-3">
          <Search
            size={14}
            className="absolute left-6 top-1/2 -translate-y-1/2 text-white/30"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a series"
            className="w-full border border-white/15 bg-black py-2 pl-8 pr-3 text-sm text-white placeholder:text-white/30 focus:border-primary focus:outline-none"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!data && <div className="skeleton m-3 h-10" />}
          {series.map((s) => (
            <div key={s.id} className="border-b border-white/[0.08]">
              <button
                onClick={() => setOpen(open === s.id ? null : s.id)}
                aria-expanded={open === s.id}
                className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-white normal-case hover:bg-white/[0.06]"
              >
                {open === s.id ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="text-xs font-normal text-white/40">
                  {s.comic_count}
                </span>
              </button>
              {open === s.id && (
                <SeriesBooks
                  series={s}
                  taken={takenSet}
                  picked={picked}
                  onToggle={toggle}
                />
              )}
            </div>
          ))}
          {data && series.length === 0 && (
            <p className="p-6 text-center text-sm text-white/40 normal-case">
              Nothing matches.
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="text-xs text-white/40 normal-case">
            {picked.length > 0 ? `${picked.length} picked` : 'Tick books'}
          </span>
          <button
            disabled={picked.length === 0}
            onClick={() => onAdd(picked)}
            className="bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary/80 disabled:opacity-40 normal-case"
          >
            Add{picked.length > 0 ? ` ${picked.length}` : ''}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
