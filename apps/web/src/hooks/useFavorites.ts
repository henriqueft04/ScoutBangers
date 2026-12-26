import * as React from "react"

import { useAuth } from "./useAuth"
import { keepPlaylistsOffline } from "@/lib/offline-playlists"
import { FAVORITES_PLAYLIST_NAME } from "@/lib/playlist-saves"
import { getStaleCached, setCached } from "@/lib/storage"
import { supabase } from "@/lib/supabase"
import { toast } from "@/lib/toast"


/**
 * Module-scope state. Backed by a single per-user playlist named
 * "Favorites" (auto-created on first heart). Stored at module scope so
 * every consumer of `useFavorites` shares one cache — toggling on a
 * SongRow updates the heart in the fullscreen player simultaneously.
 *
 * `loadingPromise` serialises lookup/creation across all callers; without
 * it, multiple components calling `useFavorites()` on first mount each
 * fire the effect concurrently and each create a duplicate playlist.
 */
const favoriteIds = new Set<string>()
let favoritesPlaylistId: string | null = null
let version = 0
const subscribers = new Set<() => void>()
let loadedForUserId: string | null = null
let loadingPromise: Promise<void> | null = null
/** The account signed in now; an answer for any other arrived too late. */
let currentUserId: string | null = null

function notify(): void {
  version += 1
  for (const fn of subscribers) fn()
}

function subscribe(fn: () => void): () => void {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}

const cacheKey = (userId: string) => `scoutbangers:favorites:${userId}`
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

/** Shows `userId` the favorites this device last saw, until the server answers. */
function showSaved(userId: string): void {
  favoriteIds.clear()
  for (const id of getStaleCached<string[]>(cacheKey(userId)) ?? []) {
    favoriteIds.add(id)
  }
  notify()
}

function save(userId: string): void {
  setCached(cacheKey(userId), [...favoriteIds], CACHE_TTL_MS)
}

/** Loads the favorites of `userId`, or joins the load already under way. */
function ensureLoaded(userId: string): Promise<void> {
  if (loadingPromise && currentUserId === userId) return loadingPromise
  if (currentUserId !== userId) showSaved(userId)
  currentUserId = userId
  const load = loadFavoritesFor(userId).finally(() => {
    if (loadingPromise === load) loadingPromise = null
  })
  loadingPromise = load
  return load
}

async function loadFavoritesFor(userId: string): Promise<void> {
  if (!supabase) return
  const sb = supabase

  // Another account's: never show or edit them while (or if) this fails.
  if (loadedForUserId !== null && loadedForUserId !== userId) {
    favoritesPlaylistId = null
    loadedForUserId = null
  }

  const { data: existing, error } = await sb
    .from("playlists")
    .select("id, created_at")
    .eq("user_id", userId)
    .eq("name", FAVORITES_PLAYLIST_NAME)
    .order("created_at", { ascending: true })
  // Unreachable is not "has none": going on would create a second one.
  if (error || currentUserId !== userId) return

  let id: string | null = existing?.[0]?.id ?? null

  if (!id) {
    const { data: created } = await sb
      .from("playlists")
      .insert({
        user_id: userId,
        name: FAVORITES_PLAYLIST_NAME,
        is_public: false,
      })
      .select("id")
      .single()
    id = created?.id ?? null
  }
  if (!id) return

  const { data: rows, error: rowsError } = await sb
    .from("playlist_songs")
    .select("song_id")
    .eq("playlist_id", id)
  if (rowsError || currentUserId !== userId) return

  favoriteIds.clear()
  for (const row of rows ?? []) favoriteIds.add(row.song_id)
  favoritesPlaylistId = id
  loadedForUserId = userId
  save(userId)
  notify()
}

interface UseFavoritesResult {
  isFavorite: (songId: string) => boolean
  /** False when it could not be saved; the user has been told. */
  toggle: (songId: string) => Promise<boolean>
  /** True when no user is signed in or Supabase is not configured. */
  disabled: boolean
  /** ID of the underlying "Favorites" playlist, once loaded. */
  playlistId: string | null
}

export function useFavorites(): UseFavoritesResult {
  const { user } = useAuth()

  React.useSyncExternalStore(
    subscribe,
    () => version,
    () => version
  )

  React.useEffect(() => {
    if (!supabase || !user) {
      currentUserId = null
      loadingPromise = null
      if (loadedForUserId !== null || favoriteIds.size > 0) {
        favoriteIds.clear()
        favoritesPlaylistId = null
        loadedForUserId = null
        notify()
      }
      return
    }
    if (loadedForUserId === user.id) return
    void ensureLoaded(user.id)
  }, [user])

  const isFavorite = React.useCallback(
    (songId: string) => favoriteIds.has(songId),
    []
  )

  const toggle = React.useCallback(
    async (songId: string) => {
      if (!supabase || !user) return false
      const failed = () => {
        toast("Não foi possível alterar os Favoritos", undefined, {
          tone: "error",
        })
        return false
      }
      if (!navigator.onLine) return failed()
      const sb = supabase

      // If the playlist hasn't loaded yet, wait for it before toggling.
      if (!favoritesPlaylistId) await ensureLoaded(user.id)
      const playlistId = favoritesPlaylistId
      if (!playlistId || loadedForUserId !== user.id) return failed()

      const previouslyFav = favoriteIds.has(songId)

      if (previouslyFav) favoriteIds.delete(songId)
      else favoriteIds.add(songId)
      notify()

      const position = Math.floor(Date.now() / 1000)
      const result = previouslyFav
        ? await sb
            .from("playlist_songs")
            .delete()
            .match({ playlist_id: playlistId, song_id: songId })
        : await sb.from("playlist_songs").insert({
            playlist_id: playlistId,
            song_id: songId,
            position,
          })

      // Another account signed in meanwhile: the shared set is theirs.
      if (currentUserId !== user.id) return false

      if (result.error) {
        if (previouslyFav) favoriteIds.add(songId)
        else favoriteIds.delete(songId)
        notify()
        return failed()
      }
      save(user.id)
      keepPlaylistsOffline()
      return true
    },
    [user]
  )

  return {
    isFavorite,
    toggle,
    disabled: !supabase || !user,
    playlistId: favoritesPlaylistId,
  }
}
