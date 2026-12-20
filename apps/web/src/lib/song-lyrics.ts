import { LYRICS_ERRORS, OVERTAKEN } from "./lyrics-errors"
import { createSongLayer, type Pending } from "./song-layer"
import { supabase } from "./supabase"
import type { LyricLine } from "./synced-lyrics"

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
export const approveLyrics = layer.approve
export const rejectLyrics = layer.reject

/** Sends a suggestion for an admin to approve. */
export async function submitLyrics(
  songId: string,
  lines: LyricLine[]
): Promise<void> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { error } = await supabase.rpc("submit_song_lyrics", {
    p_song_id: songId,
    p_lines: lines,
  })
  if (!error) return
  console.warn("[lyrics] submit failed:", error)
  // Someone else's version was approved meanwhile: show it.
  if (OVERTAKEN.includes(error.message)) forgetApprovedLyrics(songId)
  throw new Error(
    LYRICS_ERRORS[error.message] ??
      "Não foi possível enviar. O rascunho ficou guardado."
  )
}
