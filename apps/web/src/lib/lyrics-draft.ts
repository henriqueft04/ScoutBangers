import { createDraftStore } from "./draft-store.ts"
import type { LyricLine } from "./synced-lyrics"

/** Work in progress on a song's lyrics, kept on this device until it's sent. */
export interface LyricsDraft {
  text: string
  lines: LyricLine[] | null
  /** Fingerprint of the approved lyrics it started from (see `isStale`). */
  base?: string
  /** `lines` began as an automatic transcription, timed by the machine. */
  automatic?: boolean
}

/** A short fingerprint of a song's approved lyrics (null: none yet). */
export function fingerprint(lines: LyricLine[] | null): string {
  let hash = 5381
  for (const char of JSON.stringify(lines)) {
    hash = (Math.imul(hash, 33) ^ char.charCodeAt(0)) >>> 0
  }
  return hash.toString(36)
}

/** The approved lyrics changed since the draft was started. Drafts from before `base` existed count as current. */
export function isStale(draft: LyricsDraft, base: string): boolean {
  return draft.base !== undefined && draft.base !== base
}

const store = createDraftStore<LyricsDraft>("lyrics-draft", (stored) => {
  const draft = stored as LyricsDraft | null
  return typeof draft?.text === "string" &&
    (draft.lines === null ||
      (Array.isArray(draft.lines) &&
        draft.lines.every(
          (line) =>
            typeof line?.text === "string" &&
            (line.t === null || typeof line.t === "number")
        )))
    ? draft
    : null
})

export const loadDraft = store.load
export const saveDraft = store.save
export const clearDraft = store.clear
