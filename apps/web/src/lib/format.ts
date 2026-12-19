/**
 * Format a number of seconds as `m:ss` (or `h:mm:ss` if >= 1 hour).
 *
 * Returns `"-:--"` for non-finite or negative inputs so the UI never has to
 * special-case the "no song loaded" state.
 */
export function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return "-:--"
  }

  const seconds = Math.floor(totalSeconds % 60)
  const minutes = Math.floor((totalSeconds / 60) % 60)
  const hours = Math.floor(totalSeconds / 3600)

  const pad = (n: number) => n.toString().padStart(2, "0")

  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`
  }

  return `${minutes}:${pad(seconds)}`
}

const countFmt = new Intl.NumberFormat("pt-PT")
const gigabyteFmt = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2 })

/**
 * Format a byte count as KB/MB/GB the Portuguese way ("42 MB",
 * "1,15 GB"). A decimal point would read as a thousands separator.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB"
  if (bytes < 1024 * 1024) return `${countFmt.format(Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024)
    return `${countFmt.format(Math.round(bytes / (1024 * 1024)))} MB`
  return `${gigabyteFmt.format(bytes / (1024 * 1024 * 1024))} GB`
}

/**
 * Format a count the Portuguese way ("21 973"). Never use bare
 * `toLocaleString()`: it follows the browser language, so the same
 * screen showed "21,973" on an English desktop.
 */
export function formatCount(n: number): string {
  return countFmt.format(Math.round(n))
}
