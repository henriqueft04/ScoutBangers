/**
 * The song catalog: the text tags of every song, read once on the server
 * (workers/drive-sync, while it mirrors Drive to R2) and published as one
 * small JSON object next to the audio. `/api/songs` merges it into the song
 * list, so every visitor knows each song's artist and album straight away,
 * instead of every browser reading them out of the audio files one by one.
 *
 * Shared by the sync worker (which writes it) and the Pages function (which
 * reads it).
 */

/** Object key of the catalog in the audio bucket. Drive ids never contain a dot. */
export const CATALOG_KEY = "_catalog.json"

export interface CatalogEntry {
  /** The Drive modifiedTime the tags were read at. */
  modifiedTime: string
  artist?: string
  album?: string
}

/** Entries by Drive file id. */
export type Catalog = Record<string, CatalogEntry>

/**
 * The instrumentals: versions of a song without the voices. They live on
 * Drive, in the "Instrumentais" folder inside the music folder, made by
 * tools/lyrics-align or dropped there by hand. The sync worker copies each
 * to `instrumentalKey(songId)` and publishes this list of the songs that
 * have one; `/api/songs` turns it into `Song.instrumental`.
 */
export const INSTRUMENTALS_KEY = "_instrumentals.json"

/** Name of the Drive folder, in the music folder, any capitalisation. */
export const INSTRUMENTALS_FOLDER = "instrumentais"

/** Object key of a song's instrumental. Drive ids never contain a slash. */
export function instrumentalKey(songId: string): string {
  return `instrumental/${songId}`
}

export interface InstrumentalEntry {
  /** Drive modifiedTime of the instrumental that was copied. */
  modifiedTime: string
}

/** Entries by the song's Drive file id. */
export type Instrumentals = Record<string, InstrumentalEntry>

/**
 * A file name reduced to what matching cares about: no extension, accents,
 * case, punctuation runs, or "(Instrumental)" / "- instrumental" at the end.
 */
export function instrumentalMatchName(fileName: string): string {
  return fileName
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/, "")
    .replace(/[\s\-_]*[([]?\s*instrumental\s*[)\]]?\s*$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

/**
 * Which song an instrumental belongs to. The song id the upload script
 * stores on the file wins (it survives renames); otherwise the file name,
 * as the song's own file name with or without "(Instrumental)". A name
 * that fits two songs matches neither.
 */
export function matchInstrumental(
  file: { name: string; songId?: string },
  songs: readonly { id: string; name: string }[]
): string | null {
  if (file.songId && songs.some((song) => song.id === file.songId)) return file.songId
  const wanted = instrumentalMatchName(file.name)
  if (!wanted) return null
  const hits = songs.filter((song) => instrumentalMatchName(song.name) === wanted)
  return hits.length === 1 ? hits[0]!.id : null
}
