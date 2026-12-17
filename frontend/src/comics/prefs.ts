import type { Fit } from './layout'

/** How pages are laid out; kept per device, since screens differ. */
export interface ComicPrefs {
  layout: 'auto' | 'single' | 'double'
  fit: Fit
  /** Column width in vertical mode. */
  width: 'narrow' | 'medium' | 'full'
  /** Tap the left or right of the screen to turn pages. */
  tapTurn: boolean
}

const KEY = 'shelfloom.comics.prefs'

export const DEFAULT_PREFS: ComicPrefs = {
  layout: 'auto',
  fit: 'screen',
  width: 'medium',
  tapTurn: true,
}

export function readPrefs(): ComicPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS
  } catch {
    return DEFAULT_PREFS
  }
}

export function writePrefs(prefs: ComicPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Storage unavailable: settings last for this visit.
  }
}

export const COLUMN_WIDTHS: Record<ComicPrefs['width'], number> = {
  narrow: 560,
  medium: 800,
  full: Infinity,
}

const shiftKey = (id: number) => `shelfloom.comics.shift.${id}`

/** Whether a book's spreads are shifted by a page (kept per book). */
export function readShift(id: number): boolean {
  try {
    return localStorage.getItem(shiftKey(id)) === '1'
  } catch {
    return false
  }
}

export function writeShift(id: number, on: boolean) {
  try {
    if (on) localStorage.setItem(shiftKey(id), '1')
    else localStorage.removeItem(shiftKey(id))
  } catch {
    // ignore
  }
}
