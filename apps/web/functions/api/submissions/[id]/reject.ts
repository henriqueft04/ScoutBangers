import { bearerToken, verifyJwt, type JwtEnv } from "../../_lib/jwt"

interface Env extends JwtEnv {
  VITE_SUPABASE_URL: string
  VITE_SUPABASE_ANON_KEY: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  })
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const submissionId = params.id as string
  if (!submissionId) return json({ error: "Falta o identificador da submissão." }, 400)

  const token = bearerToken(request)
  if (!token) return json({ error: "Não autenticado" }, 401)

  const jwt = await verifyJwt(token, env)
  if (!jwt.ok) return json({ error: "Sessão expirada. Volta a iniciar sessão." }, 401)

  // Optional reason for the submitter, from a JSON body { reason }.
  let reason: string | null = null
  try {
    const body = (await request.json()) as { reason?: unknown }
    if (typeof body.reason === "string" && body.reason.trim()) {
      reason = body.reason.trim().slice(0, 300)
    }
  } catch {
    /* no body: no reason */
  }

  const supabaseUrl = env.VITE_SUPABASE_URL
  const patch = (fields: Record<string, unknown>) =>
    fetch(`${supabaseUrl}/rest/v1/song_submissions?id=eq.${submissionId}&status=eq.pending`, {
      method: "PATCH",
      headers: {
        "apikey": env.VITE_SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
        "Prefer": "return=representation"
      },
      body: JSON.stringify(fields)
    })
  let updateReq = await patch({ status: "rejected", reject_reason: reason })
  // Before migration 0044 there's no reject_reason column: reject anyway.
  if (!updateReq.ok) updateReq = await patch({ status: "rejected" })
  if (!updateReq.ok) return json({ error: "Não foi possível rejeitar a submissão." }, 500)
  const rejected = await updateReq.json() as any[]
  if (!rejected || rejected.length === 0) return json({ error: "Submissão não encontrada, já decidida, ou sem permissões." }, 404)

  return json({ success: true })
}
