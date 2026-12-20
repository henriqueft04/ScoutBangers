import { useApproved } from "@/hooks/useApproved"
import type { ChordEntry } from "@/lib/chord-sheet"
import { fetchApprovedChords, subscribeSongChords } from "@/lib/song-chords"

/** Approved chords of a song: null when there are none, undefined while loading or unreadable. */
export const useSongChords = (songId: string | undefined) =>
  useApproved<ChordEntry[]>(songId, fetchApprovedChords, subscribeSongChords)
