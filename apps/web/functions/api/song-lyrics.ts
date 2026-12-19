import { requireAdmin, type AdminEnv } from "./_lib/admin"
import { cachedRpc, type RpcEnv } from "./_lib/cached-rpc"
import { json } from "./_lib/http"

/**
 * `GET /api/song-lyrics?id=<song id>[&fresh=1]` — the approved lyrics of one
 * song (`[{ t, text }]`, or `null` when there are none). Every listener asks
 * for this on every song, and it is the same for all of them, so it is
 * answered from Cloudflare's edge cache: the database is read once per song
 * per data center every few minutes, however many people listen.
 *
 * `fresh=1` skips the cached copy and replaces it. The app sends it right
 * after an admin approved, edited or deleted the lyrics, so everyone gets the
 * new version at once. Only an admin's token is believed: anyone else asking
 * for it would be skipping the cache the bill depends on, so it is ignored.
 */

const MAX_AGE_SECONDS = 10 * 60
/** The same shape the database accepts for a song id. */
const SONG_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

export const onRequestGet: PagesFunction<RpcEnv & AdminEnv> = async ({
  request,
  env,
  waitUntil,
}) => {
  // The edge copy is the cache; the client keeps its own.
  const noStore = { "Cache-Control": "no-store" }
  const params = new URL(request.url).searchParams
  const id = params.get("id") ?? ""
  if (!SONG_ID_RE.test(id)) {
    return json({ error: "Invalid song id." }, 400, noStore)
  }

  const fresh =
    params.get("fresh") === "1" && (await requireAdmin(request, env)).ok
  const result = await cachedRpc({
    request,
    env,
    waitUntil,
    rpc: "get_song_lyrics",
    args: { p_song_id: id },
    // Only the id: `fresh` and other junk must not mint cache entries.
    key: `id=${id}`,
    maxAgeSeconds: MAX_AGE_SECONDS,
    fresh,
  })
  return result.ok
    ? new Response(result.body, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ...noStore,
        },
      })
    : json({ error: result.error }, result.status, noStore)
}
