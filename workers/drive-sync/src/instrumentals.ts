import {
  INSTRUMENTALS_FOLDER,
  INSTRUMENTALS_KEY,
  instrumentalKey,
  matchInstrumental,
  type Instrumentals,
} from "../../../apps/web/src/lib/song-catalog"

/** A file in the Drive "Instrumentais" folder. */
export interface InstrumentalFile {
  id: string
  name: string
  mimeType: string
  modifiedTime: string
  /** Set by tools/lyrics-align/publish.py. */
  appProperties?: { songId?: string }
}

export interface InstrumentalsResult {
  copied: string[]
  /** Files in the folder that belong to no song (or to two). */
  unmatched: string[]
  /** How many songs the published list names. */
  listed: number
}

/**
 * Brings the instrumentals in R2 up to date with the Drive folder:
 *  - each file is matched to its song (see matchInstrumental),
 *  - copied to `instrumental/<songId>` when new or changed, through `copy`,
 *    at most `budget` of them per run,
 *  - and the list the app reads is rewritten when it changed. It only names
 *    instrumentals whose copy in R2 is current, so the app never offers one
 *    that isn't there yet. Removing a file from Drive takes its song off the
 *    list (the R2 copy stays, unused, as the sync never deletes).
 */
export async function syncInstrumentals(
  bucket: R2Bucket,
  files: readonly InstrumentalFile[],
  songs: readonly { id: string; name: string }[],
  copy: (file: InstrumentalFile, key: string) => Promise<void>,
  budget: number
): Promise<InstrumentalsResult> {
  const result: InstrumentalsResult = { copied: [], unmatched: [], listed: 0 }
  const next: Instrumentals = {}
  // Newest first, so if two files claim one song the newer one wins.
  const ordered = [...files].sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))

  for (const file of ordered) {
    const songId = matchInstrumental(
      { name: file.name, songId: file.appProperties?.songId },
      songs
    )
    if (!songId) {
      result.unmatched.push(file.name)
      continue
    }
    if (songId in next) continue

    const key = instrumentalKey(songId)
    const existing = await bucket.head(key)
    const current =
      existing?.customMetadata?.driveId === file.id &&
      existing.customMetadata.driveModifiedTime === file.modifiedTime
    if (!current) {
      if (result.copied.length >= budget) continue
      try {
        await copy(file, key)
        result.copied.push(file.name)
      } catch (error) {
        console.error("instrumental copy failed", file.name, error)
        continue
      }
    }
    next[songId] = { modifiedTime: file.modifiedTime }
  }

  result.listed = Object.keys(next).length
  const stored = await bucket.get(INSTRUMENTALS_KEY)
  const before = stored ? await stored.text() : null
  // Sorted, so the same list always serialises the same and isn't rewritten.
  const after = JSON.stringify(
    Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)))
  )
  if (before !== after) {
    await bucket.put(INSTRUMENTALS_KEY, after, {
      httpMetadata: {
        contentType: "application/json; charset=utf-8",
        cacheControl: "public, max-age=60",
      },
    })
  }
  return result
}

/** Whether a Drive folder is the instrumentals one. */
export function isInstrumentalsFolder(name: string): boolean {
  return name.trim().toLowerCase() === INSTRUMENTALS_FOLDER
}
