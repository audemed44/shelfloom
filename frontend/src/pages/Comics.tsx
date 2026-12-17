import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FolderOpen,
  Library,
  ListOrdered,
  Plus,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react'
import { api } from '../api/client'
import { useApi } from '../hooks/useApi'
import { usePersistedState } from '../hooks/usePersistedState'
import type { ComicLibrary, ComicOrder, ComicSeries } from '../types/comics'
import {
  ComicCard,
  OrderCard,
  SeriesCard,
} from '../components/comics/ComicCovers'
import UploadComicsModal from '../components/comics/UploadComicsModal'
import { plural } from '../utils/plural'

type Filter = 'all' | 'reading' | 'unread' | 'finished'
type Sort = 'name' | 'read' | 'added'

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'reading', label: 'Reading' },
  { value: 'unread', label: 'Unread' },
  { value: 'finished', label: 'Finished' },
]

function matches(s: ComicSeries, f: Filter): boolean {
  switch (f) {
    case 'reading':
      return s.pages_read > 0 && s.finished_count < s.comic_count
    case 'unread':
      return s.pages_read === 0
    case 'finished':
      return s.finished_count === s.comic_count
    default:
      return true
  }
}

const time = (t: string | null) => (t ? Date.parse(t) : 0)

export default function Comics() {
  const [reload, setReload] = useState(0)
  const { data, loading } = useApi<ComicLibrary>(`/api/comics?r=${reload}`)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = usePersistedState<Filter>(
    'shelfloom.comics.filter',
    'all'
  )
  const [sort, setSort] = usePersistedState<Sort>(
    'shelfloom.comics.sort',
    'name'
  )
  const [uploading, setUploading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const navigate = useNavigate()
  const { data: orders } = useApi<ComicOrder[]>('/api/comic-orders')
  const [naming, setNaming] = useState(false)
  const [orderName, setOrderName] = useState('')

  const createOrder = async () => {
    const name = orderName.trim()
    if (!name) return
    try {
      const res = await api.post<{ order: ComicOrder }>('/api/comic-orders', {
        name,
        comic_ids: [],
      })
      if (res) navigate(`/comics/orders/${res.order.id}`)
    } catch {
      setNaming(false)
    }
  }

  const series = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (data?.series ?? []).filter(
      (s) => matches(s, filter) && (!q || s.name.toLowerCase().includes(q))
    )
    if (sort === 'read')
      return [...list].sort(
        (a, b) => time(b.last_read_at) - time(a.last_read_at)
      )
    if (sort === 'added')
      return [...list].sort(
        (a, b) => time(b.last_added_at) - time(a.last_added_at)
      )
    return list
  }, [data, query, filter, sort])

  // Poll while a scan runs, then reload the library.
  useEffect(() => {
    if (!scanning) return
    const t = window.setInterval(async () => {
      try {
        const s = await api.get<{ running: boolean }>('/api/comics/scan')
        if (s && !s.running) {
          setScanning(false)
          setReload((n) => n + 1)
        }
      } catch {
        setScanning(false)
      }
    }, 1000)
    return () => window.clearInterval(t)
  }, [scanning])

  const rescan = async () => {
    setScanning(true)
    try {
      await api.post('/api/comics/scan')
    } catch {
      setScanning(false)
    }
  }

  const total = (data?.series ?? []).reduce((n, s) => n + s.comic_count, 0)

  return (
    <div className="p-4 sm:p-6 lg:p-12" data-testid="comics-page">
      <header className="mb-6 sm:mb-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div>
            <h1 className="text-5xl font-extrabold leading-[0.9] tracking-tighter text-white sm:text-7xl">
              Comics
            </h1>
            <p className="mt-2 text-base font-medium text-white/40 normal-case sm:text-lg">
              {data && total > 0
                ? `${data.series.length} series · ${plural(total, 'book')}`
                : 'Comics, manga and webtoons, read in the browser'}
            </p>
          </div>
          {data?.enabled && (
            <div className="flex items-center gap-2 sm:mt-2 sm:shrink-0">
              <button
                onClick={rescan}
                disabled={scanning}
                title="Look for new files in the comics folder"
                data-testid="comics-rescan"
                className="flex items-center gap-2 border border-white/20 px-3 py-2 text-sm font-semibold text-white/70 transition-colors hover:border-white hover:text-white disabled:opacity-50 normal-case"
              >
                <RefreshCw
                  size={15}
                  className={scanning ? 'animate-spin' : ''}
                />
                <span className="hidden sm:inline">Rescan</span>
              </button>
              <button
                onClick={() => setUploading(true)}
                data-testid="comics-upload"
                className="flex items-center gap-2 bg-primary px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary/80 normal-case sm:px-4"
              >
                <Upload size={15} />
                Add comics
              </button>
            </div>
          )}
        </div>
      </header>

      {loading && !data && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="skeleton aspect-[2/3]" />
          ))}
        </div>
      )}

      {data && !data.enabled && (
        <div
          className="max-w-xl border border-white/15 p-6"
          data-testid="comics-off"
        >
          <FolderOpen size={24} className="text-white/40" />
          <h2 className="mt-3 text-lg font-bold text-white normal-case">
            No comics folder yet
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-white/50 normal-case">
            Shelfloom reads comics from{' '}
            <code className="bg-white/10 px-1 text-white/80">{data.path}</code>{' '}
            inside its container. Mount a folder there (or set{' '}
            <code className="bg-white/10 px-1 text-white/80">
              SHELFLOOM_COMICS_PATH
            </code>
            ) and restart, then add files here or copy them in.
          </p>
        </div>
      )}

      {data?.enabled && data.series.length === 0 && (
        <div
          className="flex flex-col items-center justify-center py-20 text-center"
          data-testid="comics-empty"
        >
          <Library size={48} className="mb-4 text-white/10" />
          <p className="font-black tracking-widest text-white/30">
            No comics yet
          </p>
          <p className="mt-3 max-w-md text-sm text-white/40 normal-case">
            Add .cbz or .cbr files, or copy them into{' '}
            <code className="text-white/60">{data.path}</code> with one folder
            per series.
          </p>
          <button
            onClick={() => setUploading(true)}
            className="mt-6 flex items-center gap-2 bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/80 normal-case"
          >
            <Upload size={15} />
            Add comics
          </button>
        </div>
      )}

      {data && data.continue.length > 0 && (
        <section className="mb-10" data-testid="comics-continue">
          <h2 className="rule mb-4 text-[11px] font-semibold tracking-widest text-white">
            Carry on reading
          </h2>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:gap-5 sm:px-6 lg:-mx-12 lg:px-12">
            {data.continue.map((c) => (
              <div key={c.id} className="w-32 shrink-0 sm:w-40">
                <ComicCard comic={c} showSeries />
              </div>
            ))}
          </div>
        </section>
      )}

      {data?.enabled && data.series.length > 0 && (
        <section className="mb-10" data-testid="comic-orders">
          <div className="rule mb-4 flex items-baseline justify-between">
            <h2 className="text-[11px] font-semibold tracking-widest text-white">
              Reading orders
            </h2>
            {!naming && (
              <button
                onClick={() => setNaming(true)}
                data-testid="order-new"
                className="flex items-center gap-1.5 text-xs font-semibold text-primary-400 hover:text-white normal-case"
              >
                <Plus size={13} /> New order
              </button>
            )}
          </div>
          {naming && (
            <form
              className="mb-4 flex max-w-md items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void createOrder()
              }}
            >
              <input
                value={orderName}
                onChange={(e) => setOrderName(e.target.value)}
                placeholder="Name, e.g. Hickman’s Avengers saga"
                autoFocus
                aria-label="Order name"
                className="min-w-0 flex-1 border border-white/20 bg-black px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={!orderName.trim()}
                className="bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/80 disabled:opacity-40 normal-case"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => {
                  setNaming(false)
                  setOrderName('')
                }}
                className="px-2 py-2 text-sm text-white/50 hover:text-white normal-case"
              >
                Cancel
              </button>
            </form>
          )}
          {orders && orders.length > 0 ? (
            <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:gap-5 sm:px-6 lg:-mx-12 lg:px-12">
              {orders.map((o) => (
                <div key={o.id} className="w-32 shrink-0 sm:w-40">
                  <OrderCard order={o} />
                </div>
              ))}
            </div>
          ) : (
            !naming && (
              <p className="flex items-center gap-2 text-sm text-white/40 normal-case">
                <ListOrdered size={15} />A reading order strings books from
                different series into one run.
              </p>
            )
          )}
        </section>
      )}

      {data && data.series.length > 0 && (
        <section>
          <div className="rule mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-1 overflow-x-auto" role="tablist">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  role="tab"
                  aria-selected={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={`shrink-0 px-3 py-1.5 text-xs font-semibold transition-colors normal-case ${
                    filter === f.value
                      ? 'bg-white text-black'
                      : 'text-white/50 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-56 sm:flex-none">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30"
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find a series"
                  className="w-full border border-white/15 bg-black py-2 pl-8 pr-3 text-sm text-white placeholder:text-white/30 focus:border-primary focus:outline-none"
                />
              </div>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                aria-label="Sort"
                className="border border-white/15 bg-black px-2 py-2 text-sm text-white/70 focus:border-primary focus:outline-none normal-case"
              >
                <option value="name">Name</option>
                <option value="read">Last read</option>
                <option value="added">Last added</option>
              </select>
            </div>
          </div>
          {series.length === 0 ? (
            <p className="py-16 text-center text-sm text-white/40 normal-case">
              Nothing matches.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-8 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {series.map((s) => (
                <SeriesCard key={s.id} series={s} />
              ))}
            </div>
          )}
        </section>
      )}

      {uploading && data && (
        <UploadComicsModal
          series={data.series}
          onClose={() => setUploading(false)}
          onUploaded={() => setReload((n) => n + 1)}
        />
      )}
    </div>
  )
}
