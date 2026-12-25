import { AUDIO_CACHE } from "./audio-cache-name"
import { wantsInstrumental } from "./instrumental"
import { instrumentalKey } from "./song-catalog"

const AUDIO_BASE_URL =
  (import.meta.env.VITE_AUDIO_BASE_URL as string | undefined) ??
  "https://audio.scoutbangers.com"

/**
 * Audio is served directly from a public R2 bucket on a custom domain.
 * Object key = Drive file ID, mirrored by the Drive→R2 sync Worker.
 * R2 supports Range natively, so HTML5 seeking works without a proxy.
 */
export function streamUrl(id: string): string {
  return `${AUDIO_BASE_URL}/${encodeURIComponent(id)}`
}

/** The version of a song without the voices (see song-catalog.ts). */
export function instrumentalUrl(id: string): string {
  return `${AUDIO_BASE_URL}/${instrumentalKey(encodeURIComponent(id))}`
}

/**
 * The network URL the player wants for a song: its instrumental while
 * instrumental mode is on (see instrumental.ts), the song otherwise.
 */
export function playbackUrl(id: string): string {
  return wantsInstrumental(id) ? instrumentalUrl(id) : streamUrl(id)
}

interface Download {
  /** Blob URL of the downloaded file. */
  src: string
  /** `modifiedTime` of the song when it was downloaded. */
  modifiedTime: string
}

/**
 * The downloaded songs found so far. Blob URLs, so playback works offline
 * without relying on SW fetch interception (iOS doesn't intercept
 * cross-origin media requests through the SW).
 */
const downloads = new Map<string, Download>()

/**
 * Songs being looked for in the audio cache, so that everyone who asks
 * shares one read: Safari loads the whole file on every `match` (and every
 * file on `keys`), which with the full catalogue is over 1 GB each time.
 */
const reading = new Map<string, Promise<void>>()

/** How often each song's stored copy changed: a read begun before is old. */
const changes = new Map<string, number>()

/**
 * Synchronous peek — returns the pre-resolved blob URL if available,
 * otherwise falls back to the R2 stream URL. Safe to call anywhere;
 * call `resolveAudioSrc` in the background to warm the map.
 */
export function peekResolvedSrc(songId: string): string {
  const downloaded = downloads.get(songId)?.src
  // Downloads are of the song itself, with the voices. Instrumental mode
  // streams instead, except offline, where the download is all there is.
  if (wantsInstrumental(songId) && !(downloaded && isOffline())) {
    return instrumentalUrl(songId)
  }
  return downloaded ?? streamUrl(songId)
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false
}

/** Whether a song would play right now: offline, only downloaded ones do. */
export function canPlayNow(songId: string): boolean {
  return !isOffline() || downloads.has(songId)
}

/** The `modifiedTime` a song was downloaded with, once it has been resolved. */
export function downloadedVersion(songId: string): string | undefined {
  return downloads.get(songId)?.modifiedTime
}

/**
 * Resolve the best src for a song: blob URL if the song is in the audio
 * cache (works offline and on iOS), R2 URL otherwise. A download is
 * remembered, so subsequent `peekResolvedSrc` calls are synchronous.
 */
export async function resolveAudioSrc(songId: string): Promise<string> {
  if (!downloads.has(songId)) {
    let read = reading.get(songId)
    if (!read) {
      read = openDownload(songId).finally(() => reading.delete(songId))
      reading.set(songId, read)
    }
    await read
  }
  return downloads.get(songId)?.src ?? streamUrl(songId)
}

async function openDownload(songId: string): Promise<void> {
  if (typeof caches === "undefined") return
  const before = changes.get(songId)
  try {
    const cache = await caches.open(AUDIO_CACHE)
    const cached = await cache.match(streamUrl(songId), { ignoreVary: true })
    const blob = await cached?.blob()
    if (changes.get(songId) !== before) return openDownload(songId)
    if (!cached || !blob) return
    downloads.set(songId, {
      src: URL.createObjectURL(blob),
      modifiedTime: cached.headers.get("X-Modified-Time") ?? "",
    })
  } catch {
    /* Cache API unavailable — fall through to R2 */
  }
}

/**
 * Pre-resolve blob URLs for a batch of songs in the background.
 * Call after the song list loads so `peekResolvedSrc` returns blob URLs
 * by the time the user hits play. One at a time, so that a song the user
 * taps meanwhile doesn't wait for all the others.
 */
export async function preResolveAudioSrcs(
  songIds: Iterable<string>
): Promise<void> {
  for (const id of songIds) await resolveAudioSrc(id)
}

/**
 * Invalidate the resolved src for a song (e.g., after evicting from
 * the audio cache). Revokes the blob URL to free memory.
 */
export function invalidateResolvedSrc(songId: string): void {
  const download = downloads.get(songId)
  if (download) URL.revokeObjectURL(download.src)
  downloads.delete(songId)
  changes.set(songId, (changes.get(songId) ?? 0) + 1)
}

/** The same for every song, after the whole audio cache was deleted. */
export function invalidateAllResolvedSrcs(): void {
  for (const id of [...downloads.keys(), ...reading.keys()]) {
    invalidateResolvedSrc(id)
  }
}

/**
 * Whether a song that failed to play should be streamed instead: its
 * downloaded copy doesn't decode, and there is a network to stream from.
 */
export function shouldStreamInstead(src: string, errorCode?: number): boolean {
  // MEDIA_ERR_DECODE, MEDIA_ERR_SRC_NOT_SUPPORTED
  const undecodable = errorCode === 3 || errorCode === 4
  return undecodable && src.startsWith("blob:") && !isOffline()
}
