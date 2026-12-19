import type { LyricLine } from "./synced-lyrics"

/** Work in progress on a song's lyrics, kept on this device until it's sent. */
export interface LyricsDraft {
  text: string
  lines: LyricLine[] | null
  /** Fingerprint of the approved lyrics it started from (see `isStale`). */
  base?: string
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

const key = (songId: string) => `scoutbangers:lyrics-draft:${songId}`

// Storage can be blocked or full (private mode): the editor still works, it
// just doesn't remember.

export function loadDraft(
  songId: string,
  storage?: Storage
): LyricsDraft | null {
  try {
    const raw = (storage ?? localStorage).getItem(key(songId))
    const draft = JSON.parse(raw ?? "null") as LyricsDraft | null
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
  } catch {
    return null
  }
}

export function saveDraft(
  songId: string,
  draft: LyricsDraft,
  storage?: Storage
): void {
  try {
    ;(storage ?? localStorage).setItem(key(songId), JSON.stringify(draft))
  } catch {
    /* not remembered */
  }
}

export function clearDraft(songId: string, storage?: Storage): void {
  try {
    ;(storage ?? localStorage).removeItem(key(songId))
  } catch {
    /* nothing to clear */
  }
}
