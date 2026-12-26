import {
  listSavedPlaylists,
  myPlaylistsOverview,
  savedPlaylistsCacheKey,
  type MyPlaylistOverview,
} from "./playlist-saves"
import { setCached } from "./storage"
import { supabase } from "./supabase"

const CACHE_TTL_MS = 5 * 60 * 1000

export const playlistsCacheKey = (userId: string) =>
  `scoutbangers:playlists:${userId}`
export const playlistDetailCacheKey = (id: string) =>
  `scoutbangers:playlist:${id}`

/** A playlist of the user's own list, as stored. */
export interface PlaylistListItem {
  id: string
  name: string
  is_public: boolean
  created_at: string
  song_count: number
  save_count: number
  cover_url: string | null
  preview_song_ids: string[]
  // Missing in caches written before collaborators existed.
  owner_name?: string
  is_collaborator?: boolean
}

export function toListItem(row: MyPlaylistOverview): PlaylistListItem {
  return {
    id: row.id,
    name: row.name,
    is_public: row.isPublic,
    created_at: row.createdAt,
    song_count: row.songCount,
    save_count: row.saveCount,
    cover_url: row.coverUrl,
    preview_song_ids: row.previewSongIds,
    owner_name: row.ownerName,
    is_collaborator: row.isCollaborator,
  }
}

/** A playlist and its songs in order, as stored. */
export interface StoredPlaylist {
  id: string
  name: string
  is_public: boolean
  cover_url: string | null
  owner_id: string
  song_ids: string[]
}

/** What to select from `playlists` for `toStoredPlaylist`. */
export const STORED_PLAYLIST_COLUMNS =
  "id, name, is_public, cover_url, user_id, playlist_songs(song_id, position)"

export function toStoredPlaylist(row: {
  id: string
  name: string
  is_public: boolean
  cover_url: string | null
  user_id: string
  playlist_songs: { song_id: string }[]
}): StoredPlaylist {
  return {
    id: row.id,
    name: row.name,
    is_public: row.is_public,
    cover_url: row.cover_url,
    owner_id: row.user_id,
    song_ids: row.playlist_songs.map((item) => item.song_id),
  }
}

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Store the user's playlists (own, shared with them and saved) and their
 * songs, so that all of them open offline and not only the ones already
 * opened on this device. Call it after any change to them; it waits for a
 * pause, so a burst of changes is read once.
 */
export function keepPlaylistsOffline(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    void storePlaylists().catch(() => undefined)
  }, 2000)
}

async function signedInUserId(): Promise<string | undefined> {
  const session = await supabase?.auth.getSession()
  return session?.data.session?.user.id
}

async function storePlaylists(): Promise<void> {
  const userId = await signedInUserId()
  if (!supabase || !userId) return
  const [own, saved] = await Promise.all([
    myPlaylistsOverview(userId),
    listSavedPlaylists(userId),
  ])
  const { data } = await supabase
    .from("playlists")
    .select(STORED_PLAYLIST_COLUMNS)
    .in("id", [...(own ?? []), ...(saved ?? [])].map(({ id }) => id))
    .order("position", { referencedTable: "playlist_songs" })
  // Signed out meanwhile: the next account isn't to see these.
  if ((await signedInUserId()) !== userId) return
  if (own) setCached(playlistsCacheKey(userId), own.map(toListItem), CACHE_TTL_MS)
  if (saved) setCached(savedPlaylistsCacheKey(userId), saved, CACHE_TTL_MS)
  for (const row of data ?? []) {
    setCached(playlistDetailCacheKey(row.id), toStoredPlaylist(row), CACHE_TTL_MS)
  }
}
