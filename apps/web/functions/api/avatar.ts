/**
 * Avatar upload endpoint. Stores user-uploaded profile pictures in the
 * `scoutbangers-avatars` R2 bucket and returns the public URL so the
 * caller can persist it on the Supabase `profiles.avatar_url` column.
 *
 * Auth: the client sends its Supabase access token in `Authorization:
 * Bearer <jwt>`. We verify the JWT signature against SUPABASE_JWT_SECRET
 * (HS256) and use the `sub` claim as the canonical user id — never
 * trust a user-supplied id field. This means a malicious client cannot
 * overwrite someone else's avatar.
 *
 * Sizing: the browser resizes to ~256×256 JPEG before upload. We hard-
 * cap at 1 MB just so a buggy/hostile client can't pour a multi-MB
 * file into R2.
 */

interface Env {
  AVATAR_BUCKET: R2Bucket
  /** Legacy HS256 secret. Optional once a project moves to asymmetric keys. */
  SUPABASE_JWT_SECRET?: string
  /** Supabase project URL, e.g. https://abc123.supabase.co. Used to fetch
   *  the JWKS for RS256/ES256 verification. */
  SUPABASE_URL?: string
  AVATAR_PUBLIC_BASE_URL: string
  /** Used to check, with the caller's own token, that they may edit a playlist. */
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_ANON_KEY?: string
}

// Avatars are tight (256² JPEG); banners are wider so we allow a
// larger payload. Both are still well under R2's per-object limits and
// the client resizes before sending — these caps are just a guard
// against a hostile/buggy uploader.
const MAX_BYTES_AVATAR = 1_000_000
const MAX_BYTES_BANNER = 2_500_000
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
])

type Kind = "avatar" | "banner" | "playlist"

function kindFromRequest(request: Request): Kind {
  const url = new URL(request.url)
  const kind = url.searchParams.get("kind")
  if (kind === "banner" || kind === "playlist") return kind
  return "avatar"
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Playlist covers are keyed by (user, playlist). The user part comes from
 * the verified JWT, so a caller can only ever write inside their own
 * namespace; the `playlists.cover_url` update itself is guarded by RLS.
 */
function playlistIdFromRequest(request: Request): string | undefined {
  const id = new URL(request.url).searchParams.get("id") ?? ""
  return UUID_RE.test(id) ? id.toLowerCase() : undefined
}

function maxBytesFor(kind: Kind): number {
  return kind === "avatar" ? MAX_BYTES_AVATAR : MAX_BYTES_BANNER
}

function keyPrefixFor(kind: Kind): string {
  return kind
}

/**
 * In `npm run dev` we don't have the Pages bindings (R2, secrets), so
 * the function would crash on first touch. Return a clear 503 instead
 * so the caller sees a useful message and can move testing to a
 * preview deploy.
 */
function checkConfig(env: Env): Response | null {
  // Need either the legacy HS256 secret or the project URL for JWKS.
  const hasAuthConfig = Boolean(env.SUPABASE_JWT_SECRET || env.SUPABASE_URL)
  if (!env.AVATAR_BUCKET || !hasAuthConfig || !env.AVATAR_PUBLIC_BASE_URL) {
    return json(
      {
        error:
          "Carregamento de imagens não disponível em desenvolvimento (faltam bindings R2 / secrets). Testa num preview deploy.",
      },
      503
    )
  }
  return null
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  })
}

import { bearerToken, verifyJwt } from "./_lib/jwt"

async function authenticate(
  request: Request,
  env: Env
): Promise<{ userId: string } | Response> {
  const token = bearerToken(request)
  if (!token) return json({ error: "Não autenticado" }, 401)
  const result = await verifyJwt(token, env)
  if (!result.ok) {
    console.warn("[avatar] token refused:", result.reason)
    return json({ error: "Sessão expirada. Volta a iniciar sessão." }, 401)
  }
  return { userId: result.sub }
}

/**
 * Whether the caller owns or collaborates on the playlist. Asked to
 * Supabase with the caller's own token, so `is_playlist_editor` (and RLS)
 * decide; any failure counts as "no" so uploads can't be spammed into R2.
 */
async function canEditPlaylist(
  env: Env,
  token: string,
  playlistId: string
): Promise<boolean> {
  if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) return false
  try {
    const res = await fetch(
      `${env.VITE_SUPABASE_URL}/rest/v1/rpc/is_playlist_editor`,
      {
        method: "POST",
        headers: {
          apikey: env.VITE_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ pid: playlistId }),
      }
    )
    return res.ok && (await res.json()) === true
  } catch {
    return false
  }
}

function extensionFor(contentType: string): string {
  if (contentType === "image/png") return "png"
  if (contentType === "image/webp") return "webp"
  return "jpg"
}

function objectKey(
  kind: Kind,
  userId: string,
  ext: string,
  playlistId?: string
): string {
  const owner = playlistId ? `${userId}-${playlistId}` : userId
  return `${keyPrefixFor(kind)}-${owner}.${ext}`
}

function publicUrl(env: Env, key: string): string {
  const base = env.AVATAR_PUBLIC_BASE_URL.replace(/\/+$/, "")
  return `${base}/${key}`
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const configError = checkConfig(env)
  if (configError) return configError
  const auth = await authenticate(request, env)
  if (auth instanceof Response) return auth
  const kind = kindFromRequest(request)
  const maxBytes = maxBytesFor(kind)
  const playlistId = kind === "playlist" ? playlistIdFromRequest(request) : undefined
  if (kind === "playlist" && !playlistId) {
    return json({ error: "Playlist inválida" }, 400)
  }
  if (
    playlistId &&
    !(await canEditPlaylist(env, bearerToken(request) ?? "", playlistId))
  ) {
    return json({ error: "Sem permissões nesta playlist." }, 403)
  }

  const contentType = (request.headers.get("Content-Type") || "").toLowerCase()
  const baseType = contentType.split(";")[0]?.trim() ?? ""
  if (!ALLOWED_TYPES.has(baseType)) {
    return json({ error: "Tipo de imagem não suportado" }, 415)
  }

  const length = Number(request.headers.get("Content-Length") || 0)
  if (length > maxBytes) {
    return json({ error: "Imagem demasiado grande." }, 413)
  }

  const buffer = await request.arrayBuffer()
  if (buffer.byteLength > maxBytes) {
    return json({ error: "Imagem demasiado grande." }, 413)
  }

  const ext = extensionFor(baseType)
  const key = objectKey(kind, auth.userId, ext, playlistId)
  // Bust other extensions so a user switching from PNG → JPG doesn't
  // leave a stale file orphaned in the bucket.
  for (const otherExt of ["jpg", "png", "webp"]) {
    if (otherExt !== ext) {
      await env.AVATAR_BUCKET.delete(
        objectKey(kind, auth.userId, otherExt, playlistId)
      ).catch(() => undefined)
    }
  }

  await env.AVATAR_BUCKET.put(key, buffer, {
    httpMetadata: {
      contentType: baseType,
      cacheControl: "public, max-age=31536000, immutable",
    },
  })

  // Add a short query string so clients picking up the URL get the
  // fresh image instead of a cached old one.
  const url = `${publicUrl(env, key)}?v=${Date.now()}`
  return json({ url })
}

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const configError = checkConfig(env)
  if (configError) return configError
  const auth = await authenticate(request, env)
  if (auth instanceof Response) return auth
  const kind = kindFromRequest(request)
  const playlistId = kind === "playlist" ? playlistIdFromRequest(request) : undefined
  if (kind === "playlist" && !playlistId) {
    return json({ error: "Playlist inválida" }, 400)
  }

  for (const ext of ["jpg", "png", "webp"]) {
    await env.AVATAR_BUCKET.delete(
      objectKey(kind, auth.userId, ext, playlistId)
    ).catch(() => undefined)
  }
  return json({ ok: true })
}
