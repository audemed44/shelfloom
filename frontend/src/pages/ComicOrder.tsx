import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  Edit2,
  ListPlus,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { useApi } from '../hooks/useApi'
import type { Comic, ComicOrderDetail } from '../types/comics'
import { Cover } from '../components/comics/ComicCovers'
import AddToOrderModal from '../components/comics/AddToOrderModal'
import { comicNumber, comicProgress } from '../comics/urls'
import { plural } from '../utils/plural'

function OrderName({
  name,
  onRename,
}: {
  name: string
  onRename: (name: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(name)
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
            setValue(name)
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
      <span className="min-w-0 break-words">{name}</span>
      <button
        onClick={() => setEditing(true)}
        aria-label="Rename order"
        className="mt-1 shrink-0 p-1 text-white/30 transition-colors hover:text-white sm:opacity-0 sm:group-hover/name:opacity-100"
      >
        <Edit2 size={16} />
      </button>
    </h1>
  )
}

function Row({
  comic,
  index,
  last,
  nextId,
  orderId,
  onMove,
  onRemove,
}: {
  comic: Comic
  index: number
  last: boolean
  nextId: number | undefined
  orderId: number
  onMove: (from: number, to: number) => void
  onRemove: (id: number) => void
}) {
  const progress = comicProgress(comic)
  const btn =
    'p-2 text-white/40 transition-colors hover:text-white disabled:opacity-20 disabled:hover:text-white/40'
  return (
    <li
      className="flex items-center gap-3 border-b border-white/[0.1] py-3"
      data-testid={`order-item-${comic.id}`}
    >
      <span className="w-6 shrink-0 text-right text-xs font-semibold tabular-nums text-white/30">
        {index + 1}
      </span>
      <Link
        to={`/comics/${comic.id}/read?order=${orderId}`}
        className="group flex min-w-0 flex-1 items-center gap-3"
      >
        <div className="book-cover relative aspect-[2/3] w-12 shrink-0 overflow-hidden bg-white/5">
          <Cover id={comic.id} version={comic.version} alt={comic.title} />
          {progress > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
              <div
                className={`h-full ${progress >= 1 ? 'bg-white' : 'bg-primary'}`}
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
          )}
        </div>
        <div className="min-w-0">
          <p
            className="truncate text-sm font-semibold text-white normal-case group-hover:text-primary-300"
            data-normal-case
          >
            {comic.title}
          </p>
          <p className="truncate text-xs text-white/40 normal-case">
            {comic.series_name} {comicNumber(comic.number)}
            {comic.finished_at
              ? ' · read'
              : progress > 0
                ? ` · page ${comic.current_page + 1} of ${comic.page_count}`
                : ` · ${comic.page_count} pages`}
            {comic.id === nextId && (
              <span className="ml-2 font-semibold text-primary-400">next</span>
            )}
          </p>
        </div>
      </Link>
      <div className="flex shrink-0 items-center">
        <button
          className={btn}
          disabled={index === 0}
          onClick={() => onMove(index, index - 1)}
          aria-label={`Move ${comic.title} up`}
        >
          <ArrowUp size={16} />
        </button>
        <button
          className={btn}
          disabled={last}
          onClick={() => onMove(index, index + 1)}
          aria-label={`Move ${comic.title} down`}
        >
          <ArrowDown size={16} />
        </button>
        <button
          className={btn}
          onClick={() => onRemove(comic.id)}
          aria-label={`Remove ${comic.title}`}
        >
          <X size={16} />
        </button>
      </div>
    </li>
  )
}

export default function ComicOrderPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [saved, setSaved] = useState<ComicOrderDetail | null>(null)
  const {
    data: loaded,
    loading,
    error,
  } = useApi<ComicOrderDetail>(id ? `/api/comic-orders/${id}` : null)
  const [adding, setAdding] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const data = saved ?? loaded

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
          This reading order isn&rsquo;t here any more.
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

  const { order, comics } = data
  const patch = async (body: { name?: string; comic_ids?: number[] }) => {
    try {
      const res = await api.patch<ComicOrderDetail>(
        `/api/comic-orders/${order.id}`,
        body
      )
      if (res) setSaved(res)
    } catch {
      // Keep what's shown.
    }
  }
  const ids = comics.map((c) => c.id)
  const move = (from: number, to: number) => {
    const next = ids.slice()
    next.splice(to, 0, next.splice(from, 1)[0])
    void patch({ comic_ids: next })
  }
  const remove = (cid: number) =>
    void patch({ comic_ids: ids.filter((x) => x !== cid) })
  const start = order.next ?? comics[0]
  const started = order.pages_read > 0
  const allRead =
    order.comic_count > 0 && order.finished_count === order.comic_count

  const doDelete = async () => {
    try {
      await api.delete(`/api/comic-orders/${order.id}`)
      navigate('/comics', { replace: true })
    } catch {
      setConfirmDelete(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-12" data-testid="comic-order-page">
      <Link
        to="/comics"
        className="mb-5 inline-flex items-center gap-2 text-sm text-white/50 hover:text-white normal-case"
      >
        <ArrowLeft size={14} /> Comics
      </Link>
      <header className="mb-8">
        <OrderName name={order.name} onRename={(name) => patch({ name })} />
        <p className="mt-3 text-base font-medium text-white/40 normal-case">
          Reading order · {plural(order.comic_count, 'book')}
          {order.finished_count > 0 && ` · ${order.finished_count} read`}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {start && !allRead && (
            <Link
              to={`/comics/${start.id}/read?order=${order.id}`}
              data-testid="order-read"
              className="flex items-center gap-2 bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/80 normal-case"
            >
              <BookOpen size={15} />
              {started ? 'Continue' : 'Start reading'}
            </Link>
          )}
          <button
            onClick={() => setAdding(true)}
            data-testid="order-add"
            className="flex items-center gap-2 border border-white/20 px-3 py-2 text-sm font-semibold text-white/70 hover:border-white hover:text-white normal-case"
          >
            <ListPlus size={15} /> Add books
          </button>
          <button
            onClick={() => setConfirmDelete(true)}
            className="ml-auto p-2 text-white/30 hover:text-red-300"
            aria-label="Delete order"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </header>

      {comics.length === 0 ? (
        <p className="py-12 text-sm text-white/40 normal-case">
          Nothing in this order yet. Add books from any series, in the order you
          want to read them.
        </p>
      ) : (
        <ol className="max-w-3xl border-t border-white/[0.1]">
          {comics.map((c, i) => (
            <Row
              key={c.id}
              comic={c}
              index={i}
              last={i === comics.length - 1}
              nextId={order.next?.id}
              orderId={order.id}
              onMove={move}
              onRemove={remove}
            />
          ))}
        </ol>
      )}

      {adding && (
        <AddToOrderModal
          taken={ids}
          onClose={() => setAdding(false)}
          onAdd={(more) => {
            setAdding(false)
            void patch({ comic_ids: [...ids, ...more] })
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDelete(false)
          }}
        >
          <div className="w-full max-w-sm border border-white/10 bg-ink-900 p-5">
            <p className="text-sm text-white normal-case">
              Delete the reading order &ldquo;{order.name}&rdquo;? The books
              stay in your library.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(false)}
                className="px-3 py-2 text-sm text-white/60 hover:text-white normal-case"
              >
                Cancel
              </button>
              <button
                onClick={doDelete}
                className="bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-500 normal-case"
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
