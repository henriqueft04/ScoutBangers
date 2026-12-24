import { playbackCursorIndex } from "./playback-cursor.ts"

interface Sequence {
  /** The order being played, by song id. */
  list: readonly string[]
  /** Last song reached in that order (see `playbackCursorIndex`). */
  cursorId: string | null
  queue: readonly { songId: string }[]
  repeatAll: boolean
}

/**
 * The song that comes `direction` of where playback is, passing over those
 * `canPlay` refuses (offline: the ones not downloaded). Going forward, the
 * user's queue comes before the list. Null when nothing is left to play.
 */
export function nextSong(
  { list, cursorId, queue, repeatAll }: Sequence,
  direction: 1 | -1,
  canPlay: (songId: string) => boolean
): { songId: string; fromQueue?: boolean } | null {
  if (direction === 1) {
    const queued = queue.find((item) => canPlay(item.songId))
    if (queued) return { songId: queued.songId, fromQueue: true }
  }

  let at = playbackCursorIndex(list, cursorId)
  // Once around the list at most, so repeat can't loop looking forever.
  for (let step = 0; step < list.length; step++) {
    at += direction
    if (at >= list.length) {
      if (!repeatAll) return null
      at = 0
    } else if (at < 0) {
      at = list.length - 1
    }
    const songId = list[at]!
    if (canPlay(songId)) return { songId }
  }
  return null
}
