import * as React from "react"

/** Tailwind's `2xl`: wide enough for the multi-column desktop layouts. */
const QUERY = "(min-width: 1536px)"

function subscribe(listener: () => void): () => void {
  const media = window.matchMedia(QUERY)
  media.addEventListener("change", listener)
  return () => media.removeEventListener("change", listener)
}

/**
 * Whether the screen is wide enough for the desktop layouts that fill the
 * centre column (a featured song, tables, cover grids). For where the two
 * layouts are different elements; plain restyling uses `2xl:` classes.
 */
export function useWideLayout(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  )
}
