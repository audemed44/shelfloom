import { createPortal } from 'react-dom'
import { useRef, useState } from 'react'
import { Check, FileUp, Loader2, Upload, X, AlertTriangle } from 'lucide-react'
import type { ComicSeries } from '../../types/comics'

interface Item {
  file: File
  state: 'waiting' | 'uploading' | 'done' | 'failed'
  progress: number
  error?: string
}

/** Sends one file, reporting upload progress (fetch can't). */
function send(
  file: File,
  folder: string,
  onProgress: (f: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    if (folder) form.append('folder', folder)
    form.append('file', file)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/comics')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else {
        let detail = `Upload failed (${xhr.status})`
        try {
          const body = JSON.parse(xhr.responseText) as { detail?: unknown }
          if (typeof body.detail === 'string') detail = body.detail
        } catch {
          // keep the generic message
        }
        reject(new Error(detail))
      }
    }
    xhr.onerror = () => reject(new Error('Network error'))
    xhr.send(form)
  })
}

const NEW = '__new__'

export default function UploadComicsModal({
  series,
  folder: fixedFolder,
  onClose,
  onUploaded,
}: {
  /** Series that have a folder to upload into. */
  series: ComicSeries[]
  /** Upload straight into this folder (from a series page). */
  folder?: string
  onClose: () => void
  onUploaded: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<Item[]>([])
  const [target, setTarget] = useState(fixedFolder ?? '')
  const [newName, setNewName] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const folders = series.filter((s) => s.folder)

  const add = (files: FileList | null) => {
    if (!files) return
    const picked = [...files].filter((f) => /\.(cbz|cbr)$/i.test(f.name))
    setItems((prev) => [
      ...prev,
      ...picked.map((file) => ({
        file,
        state: 'waiting' as const,
        progress: 0,
      })),
    ])
  }

  const update = (i: number, patch: Partial<Item>) =>
    setItems((prev) =>
      prev.map((it, k) => (k === i ? { ...it, ...patch } : it))
    )

  const start = async () => {
    const folder = target === NEW ? newName.trim() : target
    if (target === NEW && !folder) return
    setBusy(true)
    let anyDone = false
    for (let i = 0; i < items.length; i++) {
      if (items[i].state === 'done') continue
      update(i, { state: 'uploading', progress: 0, error: undefined })
      try {
        await send(items[i].file, folder, (p) => update(i, { progress: p }))
        update(i, { state: 'done', progress: 1 })
        anyDone = true
      } catch (e) {
        update(i, { state: 'failed', error: (e as Error).message })
      }
    }
    setBusy(false)
    if (anyDone) onUploaded()
  }

  const allDone = items.length > 0 && items.every((i) => i.state === 'done')

  // Portalled: the page sits under the phone tab bar, which would cover
  // the bottom sheet's buttons.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
      data-testid="upload-comics-modal"
    >
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col border border-white/10 bg-ink-900 animate-scale-in">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-7 items-center justify-center bg-primary text-white">
              <Upload size={14} />
            </div>
            <h3 className="text-sm font-black tracking-widest text-white">
              Add comics
            </h3>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="text-white/40 transition-colors hover:text-white disabled:opacity-30"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-5">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              add(e.dataTransfer.files)
            }}
            className={`flex w-full flex-col items-center gap-2 border border-dashed px-4 py-8 text-center transition-colors ${
              dragging
                ? 'border-primary bg-primary/10'
                : 'border-white/20 hover:border-white/50'
            }`}
          >
            <FileUp size={24} className="text-white/40" />
            <span className="text-sm font-semibold text-white normal-case">
              Choose files or drop them here
            </span>
            <span className="text-xs text-white/40 normal-case">
              .cbz and .cbr
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".cbz,.cbr"
            className="hidden"
            data-testid="comic-file-input"
            onChange={(e) => {
              add(e.target.files)
              e.target.value = ''
            }}
          />

          {fixedFolder == null && (
            <div className="space-y-1.5">
              <label className="block text-[10px] font-black tracking-widest text-white/40">
                Series
              </label>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="w-full border border-white/10 bg-black px-4 py-3 text-sm text-white normal-case focus:border-primary focus:outline-none"
              >
                <option value="">Work it out from the file names</option>
                {folders.map((s) => (
                  <option key={s.id} value={s.folder}>
                    {s.name}
                  </option>
                ))}
                <option value={NEW}>New series…</option>
              </select>
              {target === NEW && (
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Series name"
                  className="mt-2 w-full border border-white/10 bg-black px-4 py-3 text-sm text-white placeholder:text-white/20 focus:border-primary focus:outline-none"
                  autoFocus
                />
              )}
            </div>
          )}

          {items.length > 0 && (
            <ul className="divide-y divide-white/[0.06] border border-white/10">
              {items.map((it, i) => (
                <li key={i} className="px-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm text-white/80 normal-case">
                      {it.file.name}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-white/40">
                      {(it.file.size / 1048576).toFixed(1)} MB
                    </span>
                    {it.state === 'uploading' && (
                      <Loader2
                        size={14}
                        className="animate-spin text-primary-400"
                      />
                    )}
                    {it.state === 'done' && (
                      <Check size={14} className="text-primary-400" />
                    )}
                    {it.state === 'failed' && (
                      <AlertTriangle size={14} className="text-red-400" />
                    )}
                    {it.state === 'waiting' && !busy && (
                      <button
                        onClick={() =>
                          setItems((prev) => prev.filter((_, k) => k !== i))
                        }
                        aria-label={`Remove ${it.file.name}`}
                        className="text-white/30 hover:text-white"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  {it.state === 'uploading' && (
                    <div className="mt-2 h-0.5 bg-white/10">
                      <div
                        className="h-full bg-primary transition-[width]"
                        style={{ width: `${it.progress * 100}%` }}
                      />
                    </div>
                  )}
                  {it.error && (
                    <p className="mt-1 text-xs text-red-400 normal-case">
                      {it.error}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end gap-3 border-t border-white/10 px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 text-xs font-black tracking-widest text-white/50 transition-colors hover:text-white disabled:opacity-30"
          >
            {allDone ? 'Done' : 'Cancel'}
          </button>
          {!allDone && (
            <button
              type="button"
              onClick={start}
              disabled={
                busy ||
                items.length === 0 ||
                (target === NEW && !newName.trim())
              }
              data-testid="upload-comics-start"
              className="flex items-center gap-2 bg-primary px-4 py-2 text-xs font-black tracking-widest text-white transition-colors hover:bg-primary/80 disabled:opacity-40"
            >
              {busy && <Loader2 size={12} className="animate-spin" />}
              Upload {items.filter((i) => i.state !== 'done').length || ''}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
