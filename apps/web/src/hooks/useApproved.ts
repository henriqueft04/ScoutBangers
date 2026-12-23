import * as React from "react"

/**
 * What an admin approved for a song (its lyrics or chords): null when there is
 * none, undefined while loading or when it can't be read. Reads again when the
 * store says it changed.
 */
export function useApproved<T>(
  songId: string | undefined,
  fetchApproved: (songId: string) => Promise<T | null | undefined>,
  subscribe: (listener: () => void) => () => void
): T | null | undefined {
  const [result, setResult] = React.useState<{
    songId: string
    value: T | null | undefined
  }>()

  React.useEffect(() => {
    if (!songId) return
    let cancelled = false
    const load = () => {
      void fetchApproved(songId).then((value) => {
        if (!cancelled) setResult({ songId, value })
      })
    }
    load()
    const unsubscribe = subscribe(load)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [songId, fetchApproved, subscribe])

  // Never show the previous song's data while the next one loads.
  return result && result.songId === songId ? result.value : undefined
}
