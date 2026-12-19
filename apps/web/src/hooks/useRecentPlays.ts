import * as React from "react"

import { getStaleCached, setCached } from "@/lib/storage"
import { supabase, supabaseConfigured } from "@/lib/supabase"

/** The last feed, shown at once on the next open while a fresh one loads. */
const cacheKey = (limit: number) => `scoutbangers:recent-plays:${limit}`
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

export interface FeedEntry {
  songId: string
  userId: string
  displayName: string
  avatarUrl: string | null
  playedAt: string
}

export interface RecentPlays {
  entries: FeedEntry[] | null
  loading: boolean
  /** The first load failed (a failed background refresh keeps the list). */
  failed: boolean
  retry: () => void
}

/**
 * Everyone's latest play (one per user who shares their activity), newest
 * first, refreshed whenever the tab comes back into view. Used by the
 * Home carousel and the desktop rail.
 */
export function useRecentPlays(limit: number): RecentPlays {
  const [entries, setEntries] = React.useState<FeedEntry[] | null>(() =>
    getStaleCached<FeedEntry[]>(cacheKey(limit))
  )
  // Only a skeleton when there's nothing cached to show.
  const [loading, setLoading] = React.useState(
    () => supabaseConfigured && entries === null
  )
  const [failed, setFailed] = React.useState(false)
  const [attempt, setAttempt] = React.useState(0)

  // Read by the fetch below: an error only replaces the list if there
  // isn't one yet.
  const entriesRef = React.useRef(entries)
  React.useEffect(() => {
    entriesRef.current = entries
  }, [entries])

  React.useEffect(() => {
    if (!supabaseConfigured || !supabase) return
    let cancelled = false

    const fetchFeed = async () => {
      if (!supabase) return
      const { data, error } = await supabase.rpc("recent_plays", { lim: limit })
      if (cancelled) return
      if (error) {
        // The raw Postgres message ("canceling statement due to…") means
        // nothing to a listener; keep it for whoever opens the console.
        console.warn("recent_plays failed:", error.message)
        // Keep showing the last good list on a background refresh.
        setFailed((wasFailed) => wasFailed || entriesRef.current === null)
        setLoading(false)
        return
      }
      setFailed(false)
      const next = (data ?? []).map((row) => ({
        songId: row.song_id,
        userId: row.user_id,
        displayName: row.display_name ?? "Alguém",
        avatarUrl: row.avatar_url,
        playedAt: row.played_at,
      }))
      setEntries(next)
      setCached(cacheKey(limit), next, CACHE_TTL_MS)
      setLoading(false)
    }

    void fetchFeed()

    const onVisibility = () => {
      if (document.visibilityState === "visible") void fetchFeed()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [attempt, limit])

  const retry = React.useCallback(() => {
    setFailed(false)
    setLoading(true)
    setAttempt((n) => n + 1)
  }, [])

  return { entries, loading, failed, retry }
}
