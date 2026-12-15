import { supabase } from "./supabase"
import type { LyricLine } from "./synced-lyrics"

/** The app stays open for days and others approve lyrics meanwhile: an answer is trusted this long. */
const CACHE_MS = 10 * 60 * 1000
const cache = new Map<string, { lines: LyricLine[] | null; at: number }>()
const listeners = new Set<() => void>()

/**
 * The approved lyrics of a song. null: there are none. undefined: we can't
 * tell (no Supabase, table not migrated, offline), so it is asked again.
 */
export async function fetchApprovedLyrics(
  songId: string
): Promise<LyricLine[] | null | undefined> {
  const known = cache.get(songId)
  if (known && Date.now() - known.at < CACHE_MS) return known.lines
  if (!supabase) return undefined
  const { data, error } = await supabase
    .from("song_lyrics")
    .select("lines")
    .eq("song_id", songId)
    .maybeSingle()
  if (error) return undefined
  const lines = data?.lines ?? null
  cache.set(songId, { lines, at: Date.now() })
  return lines
}

/** Call after the approved version changes, so it is read again (no id: every song's). */
export function forgetApprovedLyrics(songId?: string): void {
  if (songId === undefined) cache.clear()
  else cache.delete(songId)
  for (const listener of listeners) listener()
}

export function subscribeSongLyrics(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function hasPendingLyrics(
  songId: string,
  userId: string
): Promise<boolean> {
  if (!supabase) return false
  const { data } = await supabase
    .from("song_lyrics_submissions")
    .select("id")
    .eq("song_id", songId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .limit(1)
  return Boolean(data?.length)
}

/** Sends a suggestion for an admin to approve. */
export async function submitLyrics(
  songId: string,
  lines: LyricLine[]
): Promise<void> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { error } = await supabase.rpc("submit_song_lyrics", {
    p_song_id: songId,
    p_lines: lines,
  })
  if (!error) return
  console.warn("[lyrics] submit failed:", error)
  const reason = error.message
  const overtaken =
    reason.includes("already synced") ||
    reason.includes("Only a synchronisation")
  // Someone else's version was approved meanwhile: show it.
  if (overtaken) forgetApprovedLyrics(songId)
  throw new Error(
    reason.includes("waiting")
      ? "Já tens 10 sugestões à espera de aprovação."
      : reason.includes("today")
        ? "Atingiste o limite de sugestões por hoje."
        : reason.includes("already synced")
          ? "Esta música já tem a letra sincronizada."
          : overtaken
            ? "Esta música já tem letra; só podes sugerir a sincronização."
            : "Não foi possível enviar. O rascunho ficou guardado."
  )
}

/** Admins only (the database refuses anyone else). */
export async function saveApprovedLyrics(
  songId: string,
  lines: LyricLine[]
): Promise<void> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { error } = await supabase.from("song_lyrics").upsert({
    song_id: songId,
    lines,
    updated_at: new Date().toISOString(),
  })
  if (error) {
    console.warn("[lyrics] save failed:", error)
    throw new Error("Não foi possível guardar. O rascunho ficou guardado.")
  }
  forgetApprovedLyrics(songId)
}

/** Admins only (the database refuses anyone else). */
export async function deleteApprovedLyrics(songId: string): Promise<void> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { error } = await supabase
    .from("song_lyrics")
    .delete()
    .eq("song_id", songId)
  if (error) {
    console.warn("[lyrics] delete failed:", error)
    throw new Error("Não foi possível apagar a letra.")
  }
  forgetApprovedLyrics(songId)
}

export interface PendingLyrics {
  id: string
  songId: string
  lines: LyricLine[]
  createdAt: string
  author: string
}

/** Admin: suggestions waiting for a decision, oldest first. */
export async function fetchPendingLyrics(): Promise<PendingLyrics[]> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { data, error } = await supabase
    .from("song_lyrics_submissions")
    .select("id, song_id, user_id, lines, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
  if (error) {
    console.warn("[lyrics] list failed:", error)
    throw new Error("Não foi possível carregar as sugestões.")
  }
  if (data.length === 0) return []
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name")
    .in("id", [...new Set(data.map((row) => row.user_id))])
  const names = new Map(profiles?.map((p) => [p.id, p.display_name]))
  return data.map((row) => ({
    id: row.id,
    songId: row.song_id,
    lines: row.lines,
    createdAt: row.created_at,
    author: names.get(row.user_id) || "Sem nome",
  }))
}

const NOT_PENDING = "Esta sugestão já não está pendente."

/** Admin: publishes a suggestion. */
export async function approveLyrics(item: PendingLyrics): Promise<void> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { error } = await supabase.rpc("approve_song_lyrics", {
    p_id: item.id,
  })
  if (error) {
    console.warn("[lyrics] approve failed:", error)
    throw new Error(
      error.message.includes("not found")
        ? NOT_PENDING
        : error.message.includes("Would replace")
          ? "A música já tem uma versão mais recente. Rejeita esta sugestão."
          : "Não foi possível aprovar."
    )
  }
  forgetApprovedLyrics(item.songId)
}

/** Admin: turns a suggestion down, unless it was already decided. */
export async function rejectLyrics(id: string): Promise<void> {
  if (!supabase) throw new Error("Sessão indisponível.")
  const { data, error } = await supabase
    .from("song_lyrics_submissions")
    .update({ status: "rejected" })
    .eq("id", id)
    .eq("status", "pending")
    .select("id")
  if (error) {
    console.warn("[lyrics] reject failed:", error)
    throw new Error("Não foi possível rejeitar.")
  }
  if (data.length === 0) throw new Error(NOT_PENDING)
}
