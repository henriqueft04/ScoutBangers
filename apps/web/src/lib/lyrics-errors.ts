/**
 * What the person is told when the database refuses. The keys are the exact
 * `raise exception` texts of supabase/migrations/0046_song_lyrics.sql and
 * 0048_lyrics_resync.sql (tests keep them in step). No imports: the tests run this file with plain Node.
 */
export const LYRICS_ERRORS: Record<string, string> = {
  "Too many suggestions waiting for approval":
    "Já tens 10 sugestões à espera de aprovação.",
  "Too many suggestions today": "Atingiste o limite de sugestões por hoje.",
  // Only from a database without 0048.
  "Lyrics already synced": "Esta música já tem a letra sincronizada.",
  "Only a synchronisation can be suggested":
    "Esta música já tem letra; só podes sugerir uma sincronização.",
  "Suggestion not found": "Esta sugestão já não está pendente.",
  "Would replace newer lyrics":
    "A música já tem uma versão mais recente. Rejeita esta sugestão.",
}

/** Someone else's version was approved meanwhile: the one we hold is out of date. */
export const OVERTAKEN = [
  "Lyrics already synced",
  "Only a synchronisation can be suggested",
]
