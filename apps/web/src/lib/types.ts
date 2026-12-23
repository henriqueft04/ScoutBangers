/**
 * A single track from the Drive folder, as returned by `/api/songs`.
 *
 * The `id` is the Drive file ID and is the only required handle the app needs
 * to stream audio (via `streamUrl(id)`).
 */
export interface Song {
  id: string
  title: string
  /**
   * Artist and album tags from the server's catalog (see song-catalog.ts).
   * undefined: not in the catalog (yet), so the song's own loaded tags are
   * the only source. "": the catalog knows the song has none. The catalog is
   * refreshed whenever a song is edited, so it wins over tags cached on the
   * device, which can be from before the edit.
   */
  artist?: string
  album?: string
  /**
   * There is a version without the voices (see song-catalog.ts), played
   * instead of the song while instrumental mode is on.
   */
  instrumental?: boolean
  mimeType: string
  size: number
  /** Last edit (retag, new cover, re-upload). Not when it was added. */
  modifiedTime: string
  /**
   * When the song was added to the Drive folder. Optional because a
   * manifest cached before this field existed doesn't carry it — use
   * `addedAt()` rather than reading it directly.
   */
  createdTime?: string
}

export type RepeatMode = "off" | "all" | "one"

export type { SortMode } from "./sort"

/**
 * Snapshot of player state, exposed to consumers via {@link usePlayer}.
 *
 * NOTE: high-frequency progress fields (`position`, `duration`) are
 * NOT here — they live on a separate context to avoid re-rendering
 * every consumer of `usePlayer()` on every `timeupdate`. Read them via
 * the `usePlayerProgress()` hook.
 */
export interface PlayerState {
  songs: Song[]
  currentIndex: number | null
  isPlaying: boolean
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  search: string
  sort: import("./sort").SortMode
  loading: boolean
  error: string | null
  /** Surfaced from the `<audio>` element's error event. Cleared on play. */
  playbackError: string | null
  /**
   * User-injected upcoming entries. Each entry has a stable `key` so
   * the list can be reordered with framer-motion's Reorder even when
   * the same song id is queued multiple times.
   */
  userQueue: QueueItem[]
  /** Active playback order (sorted/shuffled) — what next() walks through. */
  playbackList: string[]
  /**
   * Song id of the natural-sequence "anchor" — the last song reached by
   * walking `playbackList` normally (next/prev/auto-advance), as opposed
   * to one played out of order from `userQueue`. `next()` and the "Up
   * Next" list are both computed relative to THIS, not `currentIndex` —
   * otherwise, the moment a queued song starts playing, its own
   * (unrelated) position in `playbackList` would silently become the new
   * "current position," skipping or duplicating whatever was actually
   * upcoming. Stays put while queued songs play; only moves on natural
   * advancement. `null` before anything has played from a list.
   */
  playbackCursorId: string | null
}

export interface QueueItem {
  /** Stable UUID — unique per insertion, even across duplicate songs. */
  key: string
  /** The song to play. */
  songId: string
  /** Who queued it, by display name. Only set for songs queued in a jam. */
  addedBy?: string
}

/**
 * What `queueSet` accepts per entry: a bare song id, or an item — whose
 * `key` is generated when absent.
 */
export type QueueInput = string | (Omit<QueueItem, "key"> & { key?: string })

/** Imperative actions available on the player. */
export interface PlayerActions {
  /**
   * Start playing a song. `index` is into `songs`.
   * `contextSongIds` (optional) provides the surrounding playback list:
   * the songs that should follow naturally. Pass it to make next/prev
   * walk through your tab's order instead of the library's.
   */
  play: (index: number, contextSongIds?: string[]) => void
  /**
   * Jump to a song already in the queue — a user-queued one (`queueIndex`
   * is its position there) or an upcoming one — without rebuilding or
   * reshuffling the playback list. Songs in between are skipped; the ones
   * after it stay as they were.
   */
  skipTo: (songId: string, queueIndex?: number) => void
  toggle: () => void
  next: () => void
  prev: () => void
  seek: (seconds: number) => void
  /** The playback position right now: `position` is only as fresh as the last `timeupdate` (up to 250 ms old). */
  getPosition: () => number
  setVolume: (volume: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  /** Jump straight to a repeat mode (a jam applies the room's mode). */
  setRepeat: (repeat: RepeatMode) => void
  /**
   * Replace the playback order, its cursor and the shuffle flag in one go,
   * without reshuffling (a jam applies the room's exact order).
   */
  adoptPlayback: (plan: {
    list: string[]
    cursorId: string | null
    shuffle: boolean
  }) => void
  setSearch: (search: string) => void
  setSort: (sort: import("./sort").SortMode) => void
  reload: () => void
  /** Append a song to the user queue. Duplicates allowed when explicit. */
  queueAdd: (songId: string) => void
  /** Append many songs (e.g. a whole playlist) to the user queue. */
  queueAddMany: (songIds: string[]) => void
  /** Remove the entry at this position in the user queue. */
  queueRemove: (index: number) => void
  /** Move an entry from `from` to `to` within the user queue. */
  queueMove: (from: number, to: number) => void
  /**
   * Replace the user queue entirely. Accepts either bare song ids (a
   * fresh insertion gets a generated key) or existing QueueItems with
   * their stable keys (used by drag reorder so keys stay attached).
   */
  queueSet: (input: QueueInput[]) => void
  /** Empty the user queue. */
  queueClear: () => void
  /**
   * Reorder the songs that come AFTER the current one in the playback
   * list. `newUpcoming` is the new ordering of those songs only — the
   * current song and everything before it stays put.
   */
  reorderUpcoming: (newUpcoming: string[]) => void
  /**
   * Drop a song from the upcoming portion of the playback list. No-op
   * if the song isn't there or is the currently playing one.
   */
  removeFromUpcoming: (songId: string) => void
  /** Hide the playback-error banner without restarting the song. */
  clearPlaybackError: () => void
}

export type PlayerContextValue = PlayerState & PlayerActions
