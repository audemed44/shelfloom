import { Link } from 'react-router-dom'
import { Check, Library, ListOrdered } from 'lucide-react'
import type {
  Comic,
  ComicMode,
  ComicOrder,
  ComicSeries,
} from '../../types/comics'
import { comicCoverUrl, comicNumber, comicProgress } from '../../comics/urls'

export const MODE_BADGE: Record<ComicMode, string | null> = {
  ltr: null,
  rtl: 'Manga',
  vertical: 'Webtoon',
}

function ProgressBar({ value }: { value: number }) {
  if (value <= 0) return null
  return (
    <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
      <div
        className={`h-full ${value >= 1 ? 'bg-white' : 'bg-primary'}`}
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  )
}

export function Cover({
  id,
  version,
  alt,
  className = '',
}: {
  id: number
  version: string
  alt: string
  className?: string
}) {
  return (
    <img
      src={comicCoverUrl(id, version)}
      alt={alt}
      loading="lazy"
      className={`h-full w-full object-cover ${className}`}
      onError={(e) => {
        e.currentTarget.style.visibility = 'hidden'
      }}
    />
  )
}

/** A series in the library grid. */
export function SeriesCard({ series }: { series: ComicSeries }) {
  const badge = MODE_BADGE[series.mode]
  const progress = series.page_total ? series.pages_read / series.page_total : 0
  return (
    <Link
      to={`/comics/series/${series.id}`}
      className="group block"
      data-testid={`comic-series-${series.id}`}
    >
      <div className="book-cover relative aspect-[2/3] overflow-hidden bg-white/5">
        <Library
          size={28}
          className="absolute left-1/2 top-1/2 -ml-[14px] -mt-[14px] text-white/10"
        />
        <Cover
          id={series.cover_comic_id}
          version={series.cover_version}
          alt={series.name}
          className="relative transition-transform duration-700 group-hover:scale-105"
        />
        {badge && (
          <span className="absolute right-2 top-2 bg-black px-1.5 py-0.5 text-[9px] font-semibold tracking-widest text-white/80">
            {badge}
          </span>
        )}
        {series.finished_count === series.comic_count && (
          <span className="absolute left-2 top-2 flex size-5 items-center justify-center bg-white text-black">
            <Check size={12} strokeWidth={3} />
          </span>
        )}
        <ProgressBar value={progress} />
      </div>
      <p
        className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-white normal-case"
        data-normal-case
      >
        {series.name}
      </p>
      <p className="mt-0.5 text-xs text-white/40">
        {series.comic_count} {series.comic_count === 1 ? 'book' : 'books'}
        {series.finished_count > 0 &&
          series.finished_count < series.comic_count &&
          ` · ${series.finished_count} read`}
      </p>
    </Link>
  )
}

/** A comic: in a series grid or the "carry on" row. */
export function ComicCard({
  comic,
  showSeries = false,
  menu,
}: {
  comic: Comic
  showSeries?: boolean
  menu?: React.ReactNode
}) {
  const progress = comicProgress(comic)
  const inProgress = progress > 0 && progress < 1
  const number = comicNumber(comic.number)
  return (
    <div className="group relative" data-testid={`comic-${comic.id}`}>
      <Link to={`/comics/${comic.id}/read`} className="block">
        <div className="book-cover relative aspect-[2/3] overflow-hidden bg-white/5">
          <Cover
            id={comic.id}
            version={comic.version}
            alt={comic.title}
            className="transition-transform duration-700 group-hover:scale-105"
          />
          {comic.finished_at && (
            <span className="absolute left-2 top-2 flex size-5 items-center justify-center bg-white text-black">
              <Check size={12} strokeWidth={3} />
            </span>
          )}
          <ProgressBar value={progress} />
        </div>
        {showSeries ? (
          <>
            <p
              className="mt-2 truncate text-sm font-semibold text-white normal-case"
              data-normal-case
            >
              {comic.series_name} {number}
            </p>
            <p className="mt-0.5 text-xs text-white/40">
              {inProgress
                ? `Page ${comic.current_page + 1} of ${comic.page_count}`
                : 'Up next'}
            </p>
          </>
        ) : (
          <>
            <p
              className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-white normal-case"
              data-normal-case
            >
              {comic.title}
            </p>
            <p className="mt-0.5 text-xs text-white/40">
              {inProgress
                ? `Page ${comic.current_page + 1} of ${comic.page_count}`
                : `${comic.page_count} pages`}
            </p>
          </>
        )}
      </Link>
      {menu}
    </div>
  )
}

/** A reading order: its next comic's cover, with the books after it peeking out. */
export function OrderCard({ order }: { order: ComicOrder }) {
  const progress = order.page_total ? order.pages_read / order.page_total : 0
  const done =
    order.comic_count > 0 && order.finished_count === order.comic_count
  const lead = order.next ?? order.covers[0]
  const next = order.next
  return (
    <Link
      to={`/comics/orders/${order.id}`}
      className="group block"
      data-testid={`comic-order-${order.id}`}
    >
      <div className="book-cover relative aspect-[2/3] overflow-hidden bg-white/5">
        <ListOrdered
          size={28}
          className="absolute left-1/2 top-1/2 -ml-[14px] -mt-[14px] text-white/10"
        />
        {lead && (
          <Cover
            id={lead.id}
            version={lead.version}
            alt={order.name}
            className="relative transition-transform duration-700 group-hover:scale-105"
          />
        )}
        <span className="absolute right-2 top-2 bg-black px-1.5 py-0.5 text-[9px] font-semibold tracking-widest text-white/80">
          Order
        </span>
        {done && (
          <span className="absolute left-2 top-2 flex size-5 items-center justify-center bg-white text-black">
            <Check size={12} strokeWidth={3} />
          </span>
        )}
        <ProgressBar value={progress} />
      </div>
      <p
        className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-white normal-case"
        data-normal-case
      >
        {order.name}
      </p>
      <p className="mt-0.5 truncate text-xs text-white/40 normal-case">
        {order.comic_count === 0
          ? 'Empty'
          : next
            ? `${order.finished_count}/${order.comic_count} · next: ${next.series_name} ${comicNumber(next.number)}`.trim()
            : `${order.comic_count} books · finished`}
      </p>
    </Link>
  )
}
