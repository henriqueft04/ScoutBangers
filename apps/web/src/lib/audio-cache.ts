/**
 * Audio cache: download songs into the browser's Cache API so the
 * service worker can serve them instantly (and offline) instead of
 * round-tripping to R2 on every play.
 *
 * Storage model:
 *   - Each cached song is stored under its real playback URL
 *     (`https://audio.scoutbangers.com/<id>`) — the exact URL the audio
 *     element fetches. The SW's intercept handler matches by URL, so
 *     cache key parity is critical: any drift between download key and
 *     playback URL means the SW silently misses and offline playback
 *     fails with "formato não suportado".
 *   - The original `modifiedTime` from `/api/songs` is stored as an
 *     `X-Modified-Time` response header on the cached entry. On every
 *     listing pass we compare it to the manifest's current value to
 *     evict stale entries (a song re-uploaded with new tags).
 *
 * The cache is populated only via {@link downloadSong}; we never auto-
 * cache streamed bytes (that would silently fill storage with partial
 * blobs as the user scrubs around).
 */

import { UserError } from "./api-error"
import {
  downloadedVersion,
  invalidateAllResolvedSrcs,
  invalidateResolvedSrc,
  preResolveAudioSrcs,
  resolveAudioSrc,
  streamUrl,
} from "./audio-url"
import { AUDIO_CACHE } from "./audio-cache-name"
import { firstBytes, sniffAudioMimeType } from "./audio-format"
import { evictTrackMetadata } from "./track-metadata"

export interface DownloadProgress {
  /** Bytes received so far. */
  received: number
  /** Bytes total — `0` when the upstream response didn't include a length. */
  total: number
}

export interface AudioCacheStats {
  /** Ids from the manifest that are in the cache. */
  cachedIds: Set<string>
  /** Map of stale ids → new modifiedTime so the caller can decide what to do. */
  staleIds: Map<string, string>
}

function streamPath(songId: string): string {
  return streamUrl(songId)
}

async function openAudioCache(): Promise<Cache | null> {
  if (typeof caches === "undefined") return null
  try {
    return await caches.open(AUDIO_CACHE)
  } catch {
    return null
  }
}

/**
 * Download a song into the audio cache. `onProgress` is called as bytes
 * stream in. Resolves once the full body is in the cache.
 *
 * Throws if the upstream proxy errors. If the file is already cached
 * with a matching `modifiedTime`, returns immediately without redoing
 * the network work.
 */
export async function downloadSong(
  songId: string,
  modifiedTime: string | undefined,
  onProgress?: (progress: DownloadProgress) => void
): Promise<void> {
  const cache = await openAudioCache()
  if (!cache) throw new UserError("Este browser não permite guardar músicas.")

  // Skip if already cached with the same modifiedTime.
  await resolveAudioSrc(songId)
  const existing = downloadedVersion(songId)
  if (existing !== undefined && (!modifiedTime || existing === modifiedTime)) {
    return
  }

  // The query string makes the service worker miss the copy being replaced.
  const version = encodeURIComponent(modifiedTime ?? "")
  const response = await fetch(`${streamPath(songId)}?v=${version}`)
  if (!response.ok || !response.body) {
    throw new Error(
      `Transferência falhou (${response.status} ${response.statusText})`
    )
  }

  const total = Number(response.headers.get("Content-Length") || 0)
  const declaredContentType =
    response.headers.get("Content-Type") || "audio/mpeg"

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      received += value.length
      onProgress?.({ received, total })
    }
  }

  // Trust the file's own magic bytes over the declared Content-Type.
  // Drive's download endpoint (relayed through R2) sometimes serves a
  // generic/wrong type; WebKit enforces a cached Blob's declared type
  // strictly, so a wrong type here reliably surfaces later as "formato
  // não suportado" even though the bytes are fine. Sniffing once at
  // download time means a downloaded song's local copy is correct
  // regardless of whether the server-side type ever gets fixed.
  const contentType =
    sniffAudioMimeType(firstBytes(chunks, 16)) ?? declaredContentType

  const blob = new Blob(chunks as BlobPart[], { type: contentType })
  // Build a fresh Response we control the headers of. Cache.put refuses
  // 206 / partial responses, so we synthesise a 200 with the full body.
  const cacheable = new Response(blob, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(blob.size),
      "Accept-Ranges": "bytes",
      "X-Modified-Time": modifiedTime ?? "",
      "X-Cached-At": String(Date.now()),
    },
  })
  try {
    await cache.put(streamPath(songId), cacheable)
  } catch (err) {
    if ((err as Error).name !== "QuotaExceededError") throw err
    throw new UserError("não há espaço livre no dispositivo.")
  }
  // The bytes just changed — drop any parsed-tags record so the next
  // metadata read re-parses from the new blob. Skipping this leaves an
  // empty-tag record stamped with the new modifiedTime, which then
  // looks "valid" forever and never gets re-parsed.
  await evictTrackMetadata(songId, modifiedTime).catch(() => undefined)
  // Invalidate any stale blob URL and pre-warm a fresh one so the player
  // can serve this song offline immediately without SW interception.
  invalidateResolvedSrc(songId)
  void resolveAudioSrc(songId)
}

/**
 * Which songs of the supplied manifest are downloaded and (separately) any
 * whose `modifiedTime` no longer matches it — those are stale and should be
 * re-downloaded if the user wants a fresh copy.
 */
export async function inspectCache(
  manifest: Map<string, string | undefined>
): Promise<AudioCacheStats> {
  await preResolveAudioSrcs(manifest.keys())
  const cachedIds = new Set<string>()
  const staleIds = new Map<string, string>()
  for (const [id, currentMtime] of manifest) {
    const cachedMtime = downloadedVersion(id)
    if (cachedMtime === undefined) continue
    cachedIds.add(id)
    if (currentMtime && cachedMtime && cachedMtime !== currentMtime) {
      staleIds.set(id, currentMtime)
    }
  }
  return { cachedIds, staleIds }
}

export async function evictSong(songId: string): Promise<void> {
  const cache = await openAudioCache()
  if (!cache) return
  await cache.delete(streamPath(songId), { ignoreVary: true })
  invalidateResolvedSrc(songId)
}

/**
 * Re-download any cached songs whose `modifiedTime` no longer matches
 * the manifest. Runs in the background after the listing loads so
 * users who'd previously hit "Transferir" see fresh tags / artwork
 * without having to touch the storage panel. Failures are swallowed —
 * the old copy stays put and we'll retry next time. `concurrency`
 * keeps us from saturating the connection if a big batch of files
 * changed at once.
 */
export async function refreshStaleDownloads(
  manifest: Map<string, string | undefined>,
  concurrency = 2
): Promise<void> {
  const { staleIds } = await inspectCache(manifest)
  if (staleIds.size === 0) return

  const entries = Array.from(staleIds.entries())
  let cursor = 0
  const worker = async () => {
    while (cursor < entries.length) {
      const index = cursor++
      const entry = entries[index]
      if (!entry) break
      const [songId, modifiedTime] = entry
      try {
        // Replaces the old copy only once the new one is complete, so
        // losing the connection midway never costs the user the song.
        await downloadSong(songId, modifiedTime)
      } catch {
        /* best-effort */
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, () => worker())
  )
}

export async function evictAll(): Promise<void> {
  if (typeof caches === "undefined") return
  try {
    await caches.delete(AUDIO_CACHE)
    invalidateAllResolvedSrcs()
  } catch {
    /* ignore */
  }
}

/**
 * Ask the browser to mark our origin's storage as persistent so the
 * audio cache isn't evicted under storage pressure. iOS Safari and
 * Chrome both honour this — the prompt the user sees varies (Safari
 * shows nothing, Chrome may ask explicitly past a size threshold).
 */
export async function requestPersistence(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) {
    return false
  }
  try {
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

/**
 * Best-effort total origin storage usage (bytes). Includes IDB +
 * shell cache + audio cache, but the audio files dominate so it's a
 * useful proxy for "how much room am I using".
 */
export async function originUsage(): Promise<{
  usage: number
  quota: number
} | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return null
  }
  try {
    const estimate = await navigator.storage.estimate()
    return {
      usage: estimate.usage ?? 0,
      quota: estimate.quota ?? 0,
    }
  } catch {
    return null
  }
}

const HAS_DOWNLOADED_KEY = "scoutbangers:offline:opted-in"

/**
 * Mark the user as having opted into offline downloads. Called once a
 * download succeeds; consumers (the new-songs banner) read it to
 * decide whether to bother nagging the user about uncached tracks.
 */
export function markOptedIntoOffline(): void {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(HAS_DOWNLOADED_KEY, "1")
  } catch {
    /* ignore quota errors */
  }
}

export function hasOptedIntoOffline(): boolean {
  if (typeof localStorage === "undefined") return false
  try {
    return localStorage.getItem(HAS_DOWNLOADED_KEY) === "1"
  } catch {
    return false
  }
}

interface NetworkConnection {
  type?: string
  effectiveType?: string
  saveData?: boolean
}

/**
 * Best-effort detection of whether the user is on cellular / metered
 * data. The Network Information API isn't supported in Safari, so we
 * fall back to a heuristic on `effectiveType` (slow types are usually
 * cellular). Used to gate large bulk downloads behind explicit
 * confirmation so we don't burn through someone's mobile data plan.
 */
export function isLikelyCellular(): boolean {
  if (typeof navigator === "undefined") return false
  const conn = (navigator as { connection?: NetworkConnection }).connection
  if (!conn) return false
  if (conn.type === "cellular") return true
  if (conn.saveData === true) return true
  if (
    conn.effectiveType &&
    ["slow-2g", "2g", "3g"].includes(conn.effectiveType)
  ) {
    return true
  }
  return false
}
