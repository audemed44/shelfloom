// Progress (0–100) at which a book counts as finished; matches the server.
// KOReader often stops at 99.x% on a book's last page.
export const FINISHED_PROGRESS = 99

export function isFinished(progress: number | null | undefined): boolean {
  return progress != null && progress >= FINISHED_PROGRESS
}

export function isInProgress(progress: number | null | undefined): boolean {
  return progress != null && progress > 0 && progress < FINISHED_PROGRESS
}
