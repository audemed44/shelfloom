import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCheck,
  Edit2,
  MoreHorizontal,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { useApi } from '../hooks/useApi'
import type {
  Comic,
  ComicMode,
  ComicSeries as Series,
  ComicSeriesDetail,
} from '../types/comics'
import { ComicCard, Cover } from '../components/comics/ComicCovers'
import UploadComicsModal from '../components/comics/UploadComicsModal'
import { comicNumber } from '../comics/urls'

const MODES: { value: ComicMode | 'auto'; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'ltr', label: 'Left to right' },
  { value: 'rtl', label: 'Right to left' },
  { value: 'vertical', label: 'Vertical' },
]

const MODE_NAME: Record<ComicMode, string> = {
  ltr: 'Left to right',
  rtl: 'Right to left',
  vertical: 'Vertical scroll',
}

function ComicMenu({
  comic,
  onAction,
}: {
  comic: Comic
  onAction: (action: 'read' | 'unread' | 'through' | 'delete') => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  const item =
    'flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-white/80 hover:bg-white/[0.08] hover:text-white normal-case'
  const act = (a: 'read' | 'unread' | 'through' | 'delete') => {
    setOpen(false)
    onAction(a)
  }
  return (
    <div ref={ref} className="absolute right-1.5 top-1.5 z-10">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Options for ${comic.title}`}
        className={`flex size-7 items-center justify-center bg-black/80 text-white transition-opacity ${
          open ? 'opacity-100' : 'sm:opacity-0 sm:group-hover:opacity-100'
        }`}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="absolute right-0 top-8 w-52 border border-white/15 bg-ink-900 py-1 shadow-lift animate-scale-in">
          {comic.finished_at || comic.last_read_at ? (
            <button className={item} onClick={() => act('unread')}>
              <Undo2 size={14} /> Mark unread
            </button>
          ) : null}
          {!comic.finished_at && (
            <button className={item} onClick={() => act('read')}>
              <Check size={14} /> Mark read
            </button>
          )}
          <button className={item} onClick={() => act('through')}>
            <CheckCheck size={14} /> Mark read up to here
          </button>
          <button
            className={`${item} text-red-300 hover:text-red-200`}
            onClick={() => act('delete')}
          >
            <Trash2 size={14} /> Delete file
          </button>
        </div>
      )}
    </div>
  )
}

function SeriesName({
  series,
  onRename,
}: {
  series: Series
  onRename: (name: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(series.name)
  if (editing) {
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          if (value.trim()) await onRename(value.trim())
          setEditing(false)
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          className="min-w-0 flex-1 border border-white/20 bg-black px-3 py-2 text-2xl font-bold text-white focus:border-primary focus:outline-none"
        />
        <button type="submit" aria-label="Save name" className="p-2 text-white">
          <Check size={18} />
        </button>
        <button
          type="button"
          aria-label="Cancel"
          onClick={() => {
            setValue(series.name)
            setEditing(false)
          }}
          className="p-2 text-white/50"
        >
          <X size={18} />
        </button>
      </form>
    )
  }
  return (
    <h1
      className="group/name flex items-start gap-3 text-4xl font-extrabold leading-[0.95] tracking-tighter text-white normal-case sm:text-6xl"
      data-normal-case
    >
      <span className="min-w-0 break-words">{series.name}</span>
      <button
        onClick={() => setEditing(true)}
        aria-label="Rename series"
        className="mt-1 shrink-0 p-1 text-white/30 transition-colors hover:text-white sm:opacity-0 sm:group-hover/name:opacity-100"
      >
        <Edit2 size={16} />
      </button>
    </h1>
  )
}

export default function ComicSeriesPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [reload, setReload] = useState(0)
  const { data, loading, error } = useApi<ComicSeriesDetail>(
    id ? `/api/comic-series/${id}?r=${reload}` : null
  )
  const [uploading, setUploading] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<Comic | null>(null)
  const refresh = () => setReload((n) => n + 1)

  if (loading && !data) {
    return (
      <div className="p-4 sm:p-6 lg:p-12">
        <div className="skeleton h-14 w-64" />
      </div>
    )
  }
  if (error || !data) {
    return (
      <div className="p-4 sm:p-6 lg:p-12">
        <p className="text-white/60 normal-case">
          This series isn&rsquo;t here any more.
        </p>
        <Link
          to="/comics"
          className="mt-4 inline-block text-sm text-primary-400"
        >
          Back to comics
        </Link>
      </div>
    )
  }

  const { series, comics } = data
  const next = series.next
  const allRead = series.finished_count === series.comic_count
  const started = series.pages_read > 0
  const startTarget = next ?? comics[0]
  const startLabel = next
    ? next.last_read_at && !next.finished_at
      ? `Continue ${comicNumber(next.number)}`.trim()
      : started
        ? `Read ${comicNumber(next.number) || 'next'}`.trim()
        : 'Start reading'
    : 'Read again'

  const patch = async (body: Record<string, unknown>) => {
    await api.patch(`/api/comic-series/${series.id}`, body)
    refresh()
  }

  const onAction = async (
    c: Comic,
    action: 'read' | 'unread' | 'through' | 'delete'
  ) => {
    if (action === 'delete') {
      setConfirmDelete(c)
      return
    }
    if (action === 'unread') await api.delete(`/api/comics/${c.id}/read`)
    else
      await api.post(
        `/api/comics/${c.id}/read${action === 'through' ? '?through=1' : ''}`
      )
    refresh()
  }

  const deleteComic = async (c: Comic) => {
    await api.delete(`/api/comics/${c.id}`)
    setConfirmDelete(null)
    if (comics.length === 1) navigate('/comics')
    else refresh()
  }

  return (
    <div className="p-4 sm:p-6 lg:p-12" data-testid="comic-series-page">
      <Link
        to="/comics"
        className="mb-6 inline-flex items-center gap-2 text-[11px] font-semibold tracking-widest text-white/50 hover:text-white"
      >
        <ArrowLeft size={14} /> Comics
      </Link>

      <header className="mb-10 flex flex-col gap-6 sm:flex-row sm:items-end">
        <div className="book-cover relative aspect-[2/3] w-36 shrink-0 overflow-hidden bg-white/5 sm:w-48">
          <Cover
            id={series.cover_comic_id}
            version={series.cover_version}
            alt={series.name}
          />
        </div>
        <div className="min-w-0 flex-1">
          <SeriesName series={series} onRename={(name) => patch({ name })} />
          <p className="mt-3 text-sm text-white/50 normal-case">
            {series.comic_count} {series.comic_count === 1 ? 'book' : 'books'}
            {series.finished_count > 0 && ` · ${series.finished_count} read`}
            {' · '}
            {MODE_NAME[series.mode]}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {startTarget && (
              <Link
                to={`/comics/${startTarget.id}/read${!next ? '?page=0' : ''}`}
                data-testid="comic-series-read"
                className="flex items-center gap-2 bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary/80 normal-case"
              >
                {next ? <BookOpen size={16} /> : <RotateCcw size={16} />}
                {startLabel}
              </Link>
            )}
            <button
              onClick={async () => {
                if (allRead)
                  await api.delete(`/api/comic-series/${series.id}/read`)
                else await api.post(`/api/comic-series/${series.id}/read`)
                refresh()
              }}
              className="flex items-center gap-2 border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/70 transition-colors hover:border-white hover:text-white normal-case"
            >
              {allRead ? <Undo2 size={15} /> : <CheckCheck size={15} />}
              {allRead ? 'Mark all unread' : 'Mark all read'}
            </button>
            {series.folder && (
              <button
                onClick={() => setUploading(true)}
                className="flex items-center gap-2 border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/70 transition-colors hover:border-white hover:text-white normal-case"
              >
                <Upload size={15} /> Add books
              </button>
            )}
          </div>
          <div className="mt-6">
            <p className="mb-2 text-[10px] font-semibold tracking-widest text-white/40">
              Reading direction
            </p>
            <div
              className="inline-flex flex-wrap border border-white/15"
              data-testid="series-mode"
            >
              {MODES.map((m) => {
                const selected = (series.reading_mode ?? 'auto') === m.value
                return (
                  <button
                    key={m.value}
                    onClick={() => patch({ reading_mode: m.value })}
                    aria-pressed={selected}
                    className={`px-3 py-2 text-xs font-semibold transition-colors normal-case ${
                      selected
                        ? 'bg-white text-black'
                        : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </header>

      <section>
        <h2 className="rule mb-5 text-[11px] font-semibold tracking-widest text-white">
          Books
        </h2>
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-8 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {comics.map((c) => (
            <ComicCard
              key={c.id}
              comic={c}
              menu={<ComicMenu comic={c} onAction={(a) => onAction(c, a)} />}
            />
          ))}
        </div>
      </section>

      {uploading && (
        <UploadComicsModal
          series={[series]}
          folder={series.folder}
          onClose={() => setUploading(false)}
          onUploaded={refresh}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDelete(null)
          }}
        >
          <div className="w-full max-w-sm border border-white/10 bg-ink-900 p-6 animate-scale-in">
            <h3 className="text-sm font-black tracking-widest text-white">
              Delete this book?
            </h3>
            <p className="mt-3 text-sm text-white/60 normal-case">
              &ldquo;{confirmDelete.title}&rdquo; and its file will be removed
              from the comics folder.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-xs font-black tracking-widest text-white/50 hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={() => deleteComic(confirmDelete)}
                data-testid="confirm-delete-comic"
                className="bg-red-500 px-4 py-2 text-xs font-black tracking-widest text-white hover:bg-red-500/80"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
