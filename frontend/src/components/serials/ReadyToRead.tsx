import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookPlus, Check, Loader2, X } from 'lucide-react'
import { api } from '../../api/client'
import { useApi } from '../../hooks/useApi'
import type {
  NextVolumeBuild,
  SerialReadyEntry,
  SerialsReadyResponse,
} from '../../types/api'

// Serials whose last volume has been read to the end, with the chapters
// waiting past it and a button that builds them into the next volume.

export function fmtReadingTime(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, minutes)}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

function fmtWords(n: number): string {
  if (n >= 1000) return `${Math.round(n / 1000)}k words`
  return `${n} words`
}

function volumeLabel(entry: SerialReadyEntry): string {
  const v = entry.last_volume
  return v.name
    ? `Volume ${v.volume_number}: ${v.name}`
    : `Volume ${v.volume_number}`
}

export function useSerialsReady() {
  const [refreshKey, setRefreshKey] = useState(0)
  const [starting, setStarting] = useState<number | null>(null)
  const [startError, setStartError] = useState<{
    serialId: number
    message: string
  } | null>(null)
  const [dismissed, setDismissed] = useState<Set<number>>(new Set())
  const { data } = useApi<SerialsReadyResponse>(
    `/api/serials/ready?_k=${refreshKey}`
  )
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), [])

  const running = (data?.builds ?? []).some((b) => b.state === 'running')
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(refresh, 2000)
    return () => window.clearInterval(id)
  }, [running, refresh])

  const makeNext = useCallback(
    async (serialId: number) => {
      setStarting(serialId)
      setStartError(null)
      setDismissed((d) => {
        const next = new Set(d)
        next.delete(serialId)
        return next
      })
      try {
        await api.post(`/api/serials/${serialId}/volumes/next`)
      } catch (err) {
        const e = err as { data?: { detail?: string } }
        setStartError({
          serialId,
          message: e.data?.detail ?? 'Could not start the next volume',
        })
      } finally {
        setStarting(null)
        refresh()
      }
    },
    [refresh]
  )

  const dismiss = useCallback((serialId: number) => {
    setDismissed((d) => new Set(d).add(serialId))
  }, [])

  const builds = (data?.builds ?? []).filter((b) => !dismissed.has(b.serial_id))
  return {
    items: data?.items ?? [],
    builds,
    starting,
    startError,
    makeNext,
    dismiss,
  }
}

type ReadyState = ReturnType<typeof useSerialsReady>

function Cover({
  serialId,
  title,
}: {
  serialId: number
  title: string | null
}) {
  return (
    <div className="aspect-[2/3] w-14 shrink-0 overflow-hidden bg-white/5 sm:w-16">
      <img
        src={`/api/serials/${serialId}/cover`}
        alt={title ?? 'Serial'}
        loading="lazy"
        className="h-full w-full object-cover"
        onError={(e) => {
          e.currentTarget.style.visibility = 'hidden'
        }}
      />
    </div>
  )
}

function ReadyRow({
  entry,
  build,
  state,
}: {
  entry: SerialReadyEntry
  build: NextVolumeBuild | undefined
  state: ReadyState
}) {
  const busy = state.starting === entry.serial_id || build?.state === 'running'
  const error =
    state.startError?.serialId === entry.serial_id
      ? state.startError.message
      : build?.state === 'error'
        ? build.error
        : null
  const nextNumber = entry.last_volume.volume_number + 1
  return (
    <div
      className="flex gap-4 border border-white/[0.14] p-3 sm:p-4"
      data-testid="ready-row"
    >
      <Link to={`/serials/${entry.serial_id}`} className="shrink-0">
        <Cover serialId={entry.serial_id} title={entry.title} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link
          to={`/serials/${entry.serial_id}`}
          className="text-sm font-semibold leading-snug text-white line-clamp-2 hover:text-primary-300"
        >
          {entry.title}
        </Link>
        <p className="mt-0.5 truncate text-xs text-white/45">
          Finished {volumeLabel(entry)}
        </p>
        <p className="mt-2 text-sm tabular-nums text-white">
          <span className="font-bold text-primary-400">
            {entry.waiting_chapters}
          </span>{' '}
          new {entry.waiting_chapters === 1 ? 'chapter' : 'chapters'}
          <span className="text-white/45">
            {' '}
            · ~{fmtReadingTime(entry.estimated_minutes)}
          </span>
        </p>
        <p className="text-[11px] tabular-nums text-white/40">
          Ch. {entry.next_start}–{entry.next_end} ·{' '}
          {fmtWords(entry.waiting_words)}
        </p>
        {error && (
          <p className="mt-2 text-xs text-accent" role="alert">
            {error}
          </p>
        )}
        <div className="mt-auto pt-3">
          <button
            type="button"
            onClick={() => state.makeNext(entry.serial_id)}
            disabled={busy}
            className="flex items-center gap-2 bg-primary px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-600 disabled:opacity-60"
          >
            {busy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <BookPlus size={13} />
            )}
            {busy
              ? entry.waiting_chapters > entry.fetched_chapters
                ? 'Fetching chapters…'
                : 'Making volume…'
              : `Make Volume ${nextNumber}`}
          </button>
        </div>
      </div>
    </div>
  )
}

function DoneRow({
  build,
  onDismiss,
}: {
  build: NextVolumeBuild
  onDismiss: () => void
}) {
  return (
    <div
      className="flex items-center gap-4 border border-primary/60 p-3 sm:p-4"
      data-testid="ready-done"
    >
      <Cover serialId={build.serial_id} title={build.title} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-400">
          <Check size={13} /> Ready
        </p>
        <p className="mt-1 text-sm font-semibold leading-snug text-white line-clamp-2">
          {build.title} · Volume {build.volume_number}
        </p>
        <p className="text-[11px] tabular-nums text-white/40">
          Ch. {build.chapter_start}–{build.chapter_end}, on the same shelf as
          the last volume
        </p>
        {build.book_id && (
          <Link
            to={`/books/${build.book_id}`}
            className="mt-2 inline-block text-xs font-semibold text-primary-400 hover:text-white"
          >
            Open book
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="grid size-8 shrink-0 place-items-center text-white/40 hover:text-white"
      >
        <X size={14} />
      </button>
    </div>
  )
}

export default function ReadyToRead({ state }: { state: ReadyState }) {
  const buildFor = (id: number) => state.builds.find((b) => b.serial_id === id)
  const itemIds = new Set(state.items.map((i) => i.serial_id))
  // Builds that finished took their serial off the list; show them here so
  // it's clear where the new volume went.
  const done = state.builds.filter(
    (b) => b.state === 'done' && !itemIds.has(b.serial_id)
  )
  return (
    <div
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
      data-testid="ready-to-read"
    >
      {done.map((b) => (
        <DoneRow
          key={`done-${b.serial_id}`}
          build={b}
          onDismiss={() => state.dismiss(b.serial_id)}
        />
      ))}
      {state.items.map((e) => (
        <ReadyRow
          key={e.serial_id}
          entry={e}
          build={buildFor(e.serial_id)}
          state={state}
        />
      ))}
    </div>
  )
}

export function hasReadyContent(state: ReadyState): boolean {
  const itemIds = new Set(state.items.map((i) => i.serial_id))
  return (
    state.items.length > 0 ||
    state.builds.some((b) => b.state === 'done' && !itemIds.has(b.serial_id))
  )
}
