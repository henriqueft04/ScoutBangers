import { createDraftStore } from "./draft-store.ts"

/**
 * A chord sheet being written. It survives a change to the lyric: the editor
 * reads it against the current lines, so the lines that changed show as not
 * matching. Also reads the older `{ sheet, base }` drafts.
 */
const store = createDraftStore<{ sheet: string }>("chord-draft", (stored) => {
  const sheet = (stored as { sheet?: unknown } | null)?.sheet
  return typeof sheet === "string" ? { sheet } : null
})

export const loadChordDraft = (songId: string, storage?: Storage) =>
  store.load(songId, storage)?.sheet ?? null
export const saveChordDraft = (songId: string, sheet: string, storage?: Storage) =>
  store.save(songId, { sheet }, storage)
export const clearChordDraft = store.clear
