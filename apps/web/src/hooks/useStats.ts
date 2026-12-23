import * as React from "react"

import { supabase, supabaseConfigured } from "@/lib/supabase"

/**
 * Stats hooks for the /estatisticas page. Each hook fetches a single
 * RPC and returns `{ data, loading, error }`. Refetches when the tab
 * regains focus so a friend who's been listening shows up promptly.
 */

export type StatsPeriod = "week" | "month" | "all"

export interface SummaryRow {
  total_plays: number
  unique_songs: number
  unique_artists: number
  biggest_day: string | null
  biggest_day_count: number | null
  total_seconds: number
  total_devices: number
  total_users: number
}

export interface ListenerRow {
  user_id: string
  display_name: string | null
  avatar_url: string | null
  play_count: number
}

export interface ArtistRow {
  artist: string
  play_count: number
}

export interface SongCountRow {
  song_id: string
  play_count: number
}

export interface DailyRow {
  day: string
  play_count: number
}

export interface RegionRow {
  regiao: string
  nucleo: string | null
  play_count: number
}

export interface RegionUserRow {
  regiao: string
  nucleo: string | null
  user_count: number
}

interface FetchState<T> {
  data: T | null
  loading: boolean
  error: string | null
}

/**
 * The last answer for each call (name and arguments), for this visit. Going
 * back to a period already seen ("Semana" → "Sempre" → "Semana") shows it at
 * once while it refreshes, instead of loading again from nothing.
 */
const lastAnswers = new Map<string, unknown>()

function useRpc<T>(
  enabled: boolean,
  key: string,
  fetcher: () => Promise<{ data: T | null; error: { message: string } | null }>,
  pollIntervalMs?: number
): FetchState<T> {
  const [state, setState] = React.useState<FetchState<T>>(() => {
    const known = lastAnswers.get(key) as T | undefined
    return { data: known ?? null, loading: enabled && !known, error: null }
  })
  const fetcherRef = React.useRef(fetcher)
  React.useEffect(() => {
    fetcherRef.current = fetcher
  }, [fetcher])

  React.useEffect(() => {
    if (!enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ data: null, loading: false, error: null })
      return
    }
    let cancelled = false
    const run = async (showLoading = true) => {
      if (showLoading) {
        const known = lastAnswers.get(key) as T | undefined
        // Known: show it while it refreshes, with no loading state.
        setState({ data: known ?? null, loading: !known, error: null })
      }
      const { data, error } = await fetcherRef.current()
      if (cancelled) return
      if (error) {
        setState({ data: null, loading: false, error: error.message })
        return
      }
      if (data !== null) lastAnswers.set(key, data)
      setState({ data, loading: false, error: null })
    }
    void run()
    const onVisibility = () => {
      if (document.visibilityState === "visible") void run()
    }
    document.addEventListener("visibilitychange", onVisibility)

    let intervalId: NodeJS.Timeout | undefined
    if (pollIntervalMs) {
      intervalId = setInterval(() => {
        if (document.visibilityState === "visible") {
          void run(false)
        }
      }, pollIntervalMs)
    }

    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVisibility)
      if (intervalId) clearInterval(intervalId)
    }
  }, [enabled, pollIntervalMs, key])

  return state
}

export function useStatsSummary(period: StatsPeriod) {
  return useRpc<SummaryRow>(
    supabaseConfigured,
    JSON.stringify(["stats_summary", period]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_summary", { period })
      if (error) return { data: null, error }
      return { data: (data?.[0] ?? null) as SummaryRow | null, error: null }
    },
    10000
  )
}

export function useTopListeners(period: StatsPeriod, lim = 10) {
  return useRpc<ListenerRow[]>(
    supabaseConfigured,
    JSON.stringify(["stats_top_listeners", period, lim]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_top_listeners", {
        period,
        lim,
      })
      if (error) return { data: null, error }
      return { data: (data ?? []) as ListenerRow[], error: null }
    }
  )
}

export function useTopArtists(days: number | null, lim = 10) {
  return useRpc<ArtistRow[]>(
    supabaseConfigured,
    JSON.stringify(["stats_top_artists", days, lim]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_top_artists", {
        days,
        lim,
      })
      if (error) return { data: null, error }
      return { data: (data ?? []) as ArtistRow[], error: null }
    }
  )
}

export function usePlaysPerDay(days: number | null = 30) {
  return useRpc<DailyRow[]>(
    supabaseConfigured,
    JSON.stringify(["stats_plays_per_day", days]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_plays_per_day", { days })
      if (error) return { data: null, error }
      return { data: (data ?? []) as DailyRow[], error: null }
    }
  )
}

export function useTopSongs(period: StatsPeriod, lim = 10) {
  return useRpc<SongCountRow[]>(
    supabaseConfigured,
    JSON.stringify(["stats_top_songs", period, lim]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_top_songs", {
        period,
        lim,
      })
      if (error) return { data: null, error }
      return { data: (data ?? []) as SongCountRow[], error: null }
    }
  )
}

export function useListenersByRegion(period: StatsPeriod, lim = 10) {
  return useRpc<RegionRow[]>(
    supabaseConfigured,
    JSON.stringify(["stats_listeners_by_region", period, lim]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_listeners_by_region", {
        period,
        lim,
      })
      if (error) return { data: null, error }
      return { data: (data ?? []) as RegionRow[], error: null }
    }
  )
}

export function useUsersByRegion(lim = 10) {
  return useRpc<RegionUserRow[]>(
    supabaseConfigured,
    JSON.stringify(["stats_users_by_region", lim]),
    async () => {
      if (!supabase) return { data: null, error: null }
      const { data, error } = await supabase.rpc("stats_users_by_region", { lim })
      if (error) return { data: null, error }
      return { data: (data ?? []) as RegionUserRow[], error: null }
    }
  )
}
