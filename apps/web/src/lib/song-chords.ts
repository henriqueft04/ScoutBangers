import { CHORD_ERRORS, CHORD_OVERTAKEN } from "./chord-errors"
import type { ChordEntry } from "./chord-sheet"
import { LYRICS_ERRORS } from "./lyrics-errors"
import { createSongLayer, type Pending } from "./song-layer"
import { forgetApprovedLyrics } from "./song-lyrics"
import { supabase } from "./supabase"
import { UserError } from "./api-error"

/** Why the database refused, in words: the chord reasons on top of the lyric ones they share. */
const ERRORS = { ...LYRICS_ERRORS, ...CHORD_ERRORS }

const layer = createSongLayer<ChordEntry[], "chords">({
  name: "chords",
  column: "chords",
  errors: ERRORS,
  deleteError: "Não foi possível apagar os acordes.",
})

export type PendingChords = Pending<"chords", ChordEntry[]>

export const fetchApprovedChords = layer.fetchApproved
export const forgetApprovedChords = layer.forget
export const subscribeSongChords = layer.subscribe
export const hasPendingChords = layer.hasPending
export const saveApprovedChords = layer.save
export const deleteApprovedChords = layer.remove
export const fetchPendingChords = layer.fetchPending
export const approveChords = layer.approve
export const amendChords = layer.amend
export const rejectChords = layer.reject

/** Sends a suggestion for an admin to approve. */
export async function submitChords(
  songId: string,
  chords: ChordEntry[]
): Promise<void> {
  if (!supabase) throw new UserError("Sessão indisponível.")
  const { error } = await supabase.rpc("submit_song_chords", {
    p_song_id: songId,
    p_chords: chords,
  })
  if (!error) return
  console.warn("[chords] submit failed:", error)
  // The lyric changed meanwhile: read it and the chords again.
  if (CHORD_OVERTAKEN.includes(error.message)) {
    forgetApprovedLyrics(songId)
    forgetApprovedChords(songId)
  }
  throw new UserError(
    ERRORS[error.message] ??
      "Não foi possível enviar. O rascunho ficou guardado."
  )
}
