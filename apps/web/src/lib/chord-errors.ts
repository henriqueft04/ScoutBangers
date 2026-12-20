/**
 * What the person is told when the database refuses chords. The keys are the
 * exact `raise exception` texts of supabase/migrations/0047_song_chords.sql
 * that lyrics-errors.ts does not already have (a test keeps them in step);
 * look a reason up in `{ ...LYRICS_ERRORS, ...CHORD_ERRORS }`. No imports: the
 * tests run this file with plain Node.
 */
export const CHORD_ERRORS: Record<string, string> = {
  "No lyrics for this song": "Esta música ainda não tem letra aprovada.",
  "Lyrics changed": "A letra mudou entretanto. Abre os acordes outra vez.",
}

/** The lyric changed meanwhile: the chords we hold were written for an old version. */
export const CHORD_OVERTAKEN = ["Lyrics changed"]
