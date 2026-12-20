import { requireAdmin, type AdminEnv } from "../_lib/admin"
import {
  checkBannerConfig,
  pendingKey,
  publicUrl,
  restHeaders,
  type BannerEnv,
  type Submission,
} from "../_lib/artist-banner"
import { json } from "../_lib/http"
import { bearerToken } from "../_lib/jwt"

const REJECTED_DAYS = 7

/**
 * `GET /api/artist-banners/rejected` (admins): suggestions turned down in the
 * last week, newest first, that can still be restored. Left out: those the
 * author replaced by suggesting again for the same artist (nothing was
 * decided there), and those whose image is gone (rejected before images
 * were kept).
 */
export const onRequestGet: PagesFunction<BannerEnv & AdminEnv> = async ({
  request,
  env,
}) => {
  const configError = checkBannerConfig(env)
  if (configError) return configError
  const admin = await requireAdmin(request, env)
  if (!admin.ok) return json({ error: admin.error }, admin.status)

  const since = new Date(
    Date.now() - REJECTED_DAYS * 24 * 60 * 60 * 1000
  ).toISOString()
  const res = await fetch(
    `${env.VITE_SUPABASE_URL}/rest/v1/artist_banner_submissions` +
      `?created_at=gte.${encodeURIComponent(since)}&select=*&order=created_at.desc`,
    { headers: restHeaders(env, bearerToken(request)!) }
  )
  if (!res.ok) return json({ error: "Não foi possível carregar." }, 502)
  const rows = (await res.json()) as Submission[]

  const latest = new Set<string>()
  const rejected = rows.filter((row) => {
    const key = `${row.user_id}:${row.artist_name.toLowerCase()}`
    const replaced = latest.has(key)
    latest.add(key)
    return row.status === "rejected" && !replaced
  })
  const kept = await Promise.all(
    rejected.map(async (row) =>
      (await env.AVATAR_BUCKET!.head(pendingKey(row.id))) ? row : null
    )
  )
  return json(
    kept
      .filter((row): row is Submission => row !== null)
      .map((row) => ({
        id: row.id,
        artistName: row.artist_name,
        createdAt: row.created_at,
        imageUrl: publicUrl(env, pendingKey(row.id)),
      }))
  )
}
