import { useApproved } from "@/hooks/useApproved"
import { fetchApprovedLyrics, subscribeSongLyrics } from "@/lib/song-lyrics"
import type { LyricLine } from "@/lib/synced-lyrics"

/** Approved lyrics of a song: null when there are none, undefined while loading or unreadable. */
export const useSongLyrics = (songId: string | undefined) =>
  useApproved<LyricLine[]>(songId, fetchApprovedLyrics, subscribeSongLyrics)
