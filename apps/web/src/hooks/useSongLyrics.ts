import * as React from "react"

import { fetchApprovedLyrics, subscribeSongLyrics } from "@/lib/song-lyrics"
import type { LyricLine } from "@/lib/synced-lyrics"

/**
 * Approved lyrics of a song: null when there are none, undefined while
 * loading or when they can't be read.
 */
export function useSongLyrics(
  songId: string | undefined
): LyricLine[] | null | undefined {
  const [result, setResult] = React.useState<{
    songId: string
    lines: LyricLine[] | null | undefined
  }>()

  React.useEffect(() => {
    if (!songId) return
    let cancelled = false
    const load = () => {
      void fetchApprovedLyrics(songId).then((lines) => {
        if (!cancelled) setResult({ songId, lines })
      })
    }
    load()
    const unsubscribe = subscribeSongLyrics(load)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [songId])

  // Never show the previous song's lyrics while the next ones load.
  return result && result.songId === songId ? result.lines : undefined
}
