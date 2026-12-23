import * as React from "react"

import { fetchAutoLyrics } from "@/lib/auto-lyrics"
import type { LyricLine } from "@/lib/synced-lyrics"

/**
 * The automatic draft of a song's lyrics (lib/auto-lyrics.ts), or null when
 * there is none or it hasn't loaded. Pass undefined to ask for nothing.
 */
export function useAutoLyrics(songId: string | undefined): LyricLine[] | null {
  const [result, setResult] = React.useState<{
    songId: string
    lines: LyricLine[] | null
  }>()

  React.useEffect(() => {
    if (!songId) return
    let cancelled = false
    void fetchAutoLyrics(songId).then((lines) => {
      if (!cancelled) setResult({ songId, lines })
    })
    return () => {
      cancelled = true
    }
  }, [songId])

  // Never the previous song's draft while the next one loads.
  return result && result.songId === songId ? result.lines : null
}
