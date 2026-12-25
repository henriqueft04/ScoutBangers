import { LYRICS_ERRORS, OVERTAKEN } from "./lyrics-errors"
import { createSongLayer, type Pending } from "./song-layer"
import { supabase } from "./supabase"
import { lyricsKind, type LyricLine } from "./synced-lyrics"
import { UserError } from "./api-error"

const layer = createSongLayer<LyricLine[], "lines">({
  name: "lyrics",
  column: "lines",
  errors: LYRICS_ERRORS,
  deleteError: "Não foi possível apagar a letra.",
})

export type PendingLyrics = Pending<"lines", LyricLine[]>

export const fetchApprovedLyrics = layer.fetchApproved
export const forgetApprovedLyrics = layer.forget
export const subscribeSongLyrics = layer.subscribe
export const hasPendingLyrics = layer.hasPending
export const saveApprovedLyrics = layer.save
export const deleteApprovedLyrics = layer.remove
export const fetchPendingLyrics = layer.fetchPending
export const fetchLyricsSuggestions = layer.fetchSuggestions
export const fetchPublishedLyrics = layer.fetchPublished
export const approveLyrics = layer.approve
export const amendLyrics = layer.amend
export const rejectLyrics = layer.reject
export const restoreLyrics = layer.restore

/** Sends a suggestion for an admin to approve. */
export async function submitLyrics(
  songId: string,
  lines: LyricLine[]
): Promise<void> {
  if (!supabase) throw new UserError("Sessão indisponível.")
  const { error } = await supabase.rpc("submit_song_lyrics", {
    p_song_id: songId,
    p_lines: lines,
  })
  if (!error) return
  console.warn("[lyrics] submit failed:", error)
  // Someone else's version was approved meanwhile: show it.
  if (OVERTAKEN.includes(error.message)) forgetApprovedLyrics(songId)
  throw new UserError(
    LYRICS_ERRORS[error.message] ??
      "Não foi possível enviar. O rascunho ficou guardado."
  )
}

/** One of the person's own lyrics suggestions, for "As tuas submissões". */
export interface MyLyricsSubmission {
  id: string
  songId: string
  synced: boolean
  status: string
  createdAt: string
}

/** The person's latest lyrics suggestion for each song, newest first. */
export async function fetchMyLyricsSubmissions(
  userId: string
): Promise<MyLyricsSubmission[]> {
  return (await layer.fetchMine(userId)).map(({ value, ...row }) => ({
    ...row,
    synced: lyricsKind(value) === "synced",
  }))
}
