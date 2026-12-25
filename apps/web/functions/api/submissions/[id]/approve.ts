import { bearerToken, verifyJwt, type JwtEnv } from "../../_lib/jwt"
import { getDriveAccessToken } from "../../_lib/drive-auth"
import { ID3Writer } from "browser-id3-writer"

interface Env extends JwtEnv {
  VITE_SUPABASE_URL: string
  VITE_SUPABASE_ANON_KEY: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  GOOGLE_SERVICE_ACCOUNT_JSON?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_REFRESH_TOKEN?: string
  DRIVE_FOLDER_ID: string
  SYNC_WORKER_URL: string
  SYNC_WORKER_TOKEN: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context
  const submissionId = params.id as string
  if (!submissionId) return json({ error: "Falta o identificador da submissão." }, 400)

  const token = bearerToken(request)
  if (!token) return json({ error: "Não autenticado" }, 401)
  
  const supabaseUrl = env.VITE_SUPABASE_URL
  const anonKey = env.VITE_SUPABASE_ANON_KEY

  try {
    let overrides: Record<string, string> = {}
    try {
      overrides = await request.json()
    } catch (e) {
      // optional body
    }

    const jwt = await verifyJwt(token, env)
    if (!jwt.ok) return json({ error: "Sessão expirada. Volta a iniciar sessão." }, 401)

    const getSubReq = await fetch(`${supabaseUrl}/rest/v1/song_submissions?id=eq.${submissionId}&status=in.(pending,rejected)`, {
      method: "PATCH",
      headers: {
        "apikey": anonKey,
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
        "Prefer": "return=representation"
      },
      body: JSON.stringify({ status: "processing" })
    })
    if (!getSubReq.ok) return json({ error: "Não foi possível abrir a submissão." }, 500)
    const submissions = await getSubReq.json() as any[]
    if (!submissions || submissions.length === 0) return json({ error: "Submissão não encontrada, já a ser processada, ou sem permissões." }, 404)
    
    const sub = submissions[0]

    const mp3Req = await fetch(`${supabaseUrl}/storage/v1/object/authenticated/submissions/${sub.audio_path}`, {
      headers: { "Authorization": `Bearer ${token}` }
    })
    if (!mp3Req.ok) return json({ error: "Não foi possível ler o áudio da submissão." }, 500)
    const mp3Buffer = await mp3Req.arrayBuffer()

    let coverBuffer: ArrayBuffer | null = null
    if (sub.thumbnail_path) {
      const coverReq = await fetch(`${supabaseUrl}/storage/v1/object/authenticated/submissions/${sub.thumbnail_path}`, {
        headers: { "Authorization": `Bearer ${token}` }
      })
      if (coverReq.ok) {
        coverBuffer = await coverReq.arrayBuffer()
      }
    }

    const finalTitle = overrides.title || sub.title
    const finalArtist = overrides.artist || sub.artist
    const finalAlbum = overrides.album !== undefined ? overrides.album : sub.album
    const finalYear = overrides.year !== undefined ? overrides.year : sub.year
    const finalGenre = overrides.genre !== undefined ? overrides.genre : sub.genre

    const writer = new (ID3Writer as any)(mp3Buffer)
    writer.setFrame("TIT2", finalTitle)
    writer.setFrame("TPE1", [finalArtist])
    if (finalAlbum) writer.setFrame("TALB", finalAlbum)
    if (finalYear) writer.setFrame("TYER", parseInt(finalYear, 10))
    if (finalGenre) writer.setFrame("TCON", [finalGenre])
    if (coverBuffer) {
      // Sniff the real format: the file extension can lie (an .avif or .webp
      // renamed, or just not .png), and a wrongly-labelled cover is silently
      // unreadable by players and link-preview crawlers.
      const head = new Uint8Array(coverBuffer.slice(0, 4))
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e
      const isJpeg = head[0] === 0xff && head[1] === 0xd8
      if (isPng || isJpeg) {
        try {
          writer.setFrame("APIC", {
            type: 3,
            data: coverBuffer,
            description: "Cover",
            mimeType: isPng ? "image/png" : "image/jpeg",
            useUnicodeEncoding: false
          })
        } catch (e) {
          console.warn("Skipping cover image due to invalid/unsupported format:", e)
        }
      } else {
        console.warn("Skipping cover: not a JPEG or PNG (e.g. AVIF/WebP)")
      }
    }
    writer.addTag()
    const taggedMp3 = writer.arrayBuffer

    const driveToken = await getDriveAccessToken(env)
    
    const metadata = {
      name: `${finalTitle}.mp3`,
      parents: [env.DRIVE_FOLDER_ID],
      mimeType: "audio/mpeg"
    }
    
    const boundary = "-------314159265358979323846"
    const startBoundary = `--${boundary}\r\n`
    const midBoundary = `\r\n--${boundary}\r\n`
    const endBoundary = `\r\n--${boundary}--`

    const metaDataPart = 
      startBoundary +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` + 
      JSON.stringify(metadata)
    
    const fileDataPart = midBoundary + `Content-Type: audio/mpeg\r\n\r\n`

    const metaBuffer = new TextEncoder().encode(metaDataPart + fileDataPart)
    const closeBuffer = new TextEncoder().encode(endBoundary)

    const body = new Uint8Array(metaBuffer.byteLength + taggedMp3.byteLength + closeBuffer.byteLength)
    body.set(metaBuffer, 0)
    body.set(new Uint8Array(taggedMp3), metaBuffer.byteLength)
    body.set(closeBuffer, metaBuffer.byteLength + taggedMp3.byteLength)

    const uploadRes = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${driveToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body
    })

    if (!uploadRes.ok) {
      const details = await uploadRes.text()
      throw new Error(`Drive upload failed: ${details}`)
    }

    const updateReq = await fetch(`${supabaseUrl}/rest/v1/song_submissions?id=eq.${submissionId}`, {
      method: "PATCH",
      headers: {
        "apikey": anonKey,
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ 
        status: "approved",
        title: finalTitle,
        artist: finalArtist,
        album: finalAlbum,
        year: finalYear,
        genre: finalGenre
      })
    })
    if (!updateReq.ok) return json({ error: "A música foi enviada, mas o estado da submissão não ficou guardado." }, 500)

    await fetch(`${supabaseUrl}/storage/v1/object/submissions/remove`, {
      method: "POST",
      headers: {
        "apikey": anonKey,
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prefixes: [sub.audio_path, sub.thumbnail_path].filter(Boolean) })
    })

    if (env.SYNC_WORKER_URL && env.SYNC_WORKER_TOKEN) {
      const syncUrl = new URL(env.SYNC_WORKER_URL)
      syncUrl.searchParams.set("token", env.SYNC_WORKER_TOKEN)
      await fetch(syncUrl.toString(), { method: "GET" }).catch(console.error)
    }

    return json({ success: true })
  } catch (err) {
    console.error("Caught exception in approve.ts:", err)
    
    // Attempt to rollback if we crashed mid-flight
    if (supabaseUrl && token && anonKey && submissionId) {
      await fetch(`${supabaseUrl}/rest/v1/song_submissions?id=eq.${submissionId}`, {
        method: "PATCH",
        headers: {
          "apikey": anonKey,
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ status: "pending" })
      }).catch(() => {})
    }

    return json({ error: "Não foi possível aprovar a submissão." }, 500)
  }
}
