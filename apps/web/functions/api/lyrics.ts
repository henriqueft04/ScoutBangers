import { getDriveAccessToken } from "./_lib/drive-auth"
import { edgeCache } from "./_lib/edge-cache"
import { parseHtml } from "./_lib/lyrics-parse"

interface Env {
  LYRICS_DRIVE_FILE_ID: string
  GOOGLE_SERVICE_ACCOUNT_JSON: string
}

const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files"
const HTML_MIME = "text/html"

interface LyricsPayload {
  modifiedTime: string | null
  songs: Record<string, string>
  /** Songs with chords kept (see ParsedLyrics.chords). */
  chords: Record<string, string>
  anchors: Record<string, string>
  docUrl: string
  titles: string[]
}

/**
 * Bump when parseHtml's output changes, so the edge stops serving
 * payloads parsed the old way. Keep in step with the client's
 * STORAGE_KEY version in src/lib/lyrics.ts.
 */
const PAYLOAD_VERSION = 5

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  // The client keeps its own copy; the browser must not answer a later
  // check from its HTTP cache.
  "Cache-Control": "no-store",
}

/**
 * GET /api/lyrics[?since=<modifiedTime>]
 *
 * Asks Drive only for the Doc's last-edited time first (a tiny call).
 *   - `since` matches it: 204, nothing changed, no body.
 *   - Otherwise the parsed payload for that edit, from the edge cache if
 *     anyone already fetched it, else exported from Drive and parsed once,
 *     then cached under the edit time. So the Doc is only downloaded again
 *     after it has been edited.
 */
export const onRequestGet: PagesFunction<Env> = async ({
  request,
  env,
  waitUntil,
}) => {
  if (!env.LYRICS_DRIVE_FILE_ID) {
    return new Response(
      "Server misconfigured: LYRICS_DRIVE_FILE_ID is unset.",
      { status: 500 }
    )
  }

  let token: string
  try {
    token = await getDriveAccessToken(env)
  } catch (error) {
    return new Response(
      `Drive auth failed: ${error instanceof Error ? error.message : String(error)}`,
      { status: 500 }
    )
  }

  const fileId = env.LYRICS_DRIVE_FILE_ID
  const fileUrl = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`
  const headers = { Authorization: `Bearer ${token}` }

  // Null when the metadata call fails: then we can't tell whether the
  // Doc changed, so fall through to a fresh, uncached export.
  let modifiedTime: string | null = null
  try {
    const meta = await fetch(`${fileUrl}?fields=modifiedTime`, { headers })
    if (meta.ok) {
      modifiedTime =
        ((await meta.json()) as { modifiedTime?: string }).modifiedTime ?? null
    }
  } catch {
    /* treated as unknown below */
  }

  const since = new URL(request.url).searchParams.get("since")
  if (modifiedTime && since === modifiedTime) {
    return new Response(null, { status: 204, headers: JSON_HEADERS })
  }

  const cache = modifiedTime ? edgeCache() : undefined
  const cacheKey = new Request(
    `${new URL(request.url).origin}/api/lyrics?v=${PAYLOAD_VERSION}&modified=${encodeURIComponent(modifiedTime ?? "")}`
  )
  const hit = await cache?.match(cacheKey)
  if (hit) {
    return new Response(await hit.text(), { status: 200, headers: JSON_HEADERS })
  }

  let exportResponse: Response
  try {
    exportResponse = await fetch(
      `${fileUrl}/export?mimeType=${encodeURIComponent(HTML_MIME)}`,
      { headers }
    )
  } catch (error) {
    return new Response(
      `Drive fetch failed: ${error instanceof Error ? error.message : String(error)}`,
      { status: 502 }
    )
  }
  if (!exportResponse.ok) {
    const detail = await exportResponse.text()
    return new Response(
      `Drive returned ${exportResponse.status}: ${detail.slice(0, 400)}`,
      { status: 502 }
    )
  }

  const payload: LyricsPayload = {
    modifiedTime,
    docUrl: `https://docs.google.com/document/d/${encodeURIComponent(fileId)}/edit`,
    ...parseHtml(await exportResponse.text()),
  }
  const body = JSON.stringify(payload)

  if (cache) {
    waitUntil(
      cache.put(
        cacheKey,
        new Response(body, {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            // Keyed by edit time, so a copy never goes stale; a week just
            // lets old edits age out of the edge.
            "Cache-Control": "public, max-age=604800",
          },
        })
      )
    )
  }

  return new Response(body, { status: 200, headers: JSON_HEADERS })
}
