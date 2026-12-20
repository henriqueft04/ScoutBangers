import type { SupabaseClient } from "@supabase/supabase-js"

import { supabase } from "./supabase"

/** The app stays open for days and others approve meanwhile: an answer is trusted this long. */
const CACHE_MS = 10 * 60 * 1000

/** A suggestion waiting for an admin; the suggested data sits under `column` (`lines` or `chords`). */
export type Pending<K extends string, T> = {
  id: string
  songId: string
  createdAt: string
  author: string
} & Record<K, T>

/**
 * What lyrics and chords share: a layer of data per song that anyone signed in
 * can suggest and an admin approves. Reads come from /api/song-<name>, which
 * the edge caches, not from Supabase itself; the tables are `song_<name>` and
 * `song_<name>_submissions`, the approval is the RPC `approve_song_<name>`.
 */
export function createSongLayer<T, K extends string>(config: {
  name: "lyrics" | "chords"
  column: K
  /** Why the database refused, in words, by its exception text. */
  errors: Record<string, string>
  deleteError: string
}) {
  const { name, column, errors } = config
  const table = `song_${name}`
  const submissions = `${table}_submissions`
  const tag = `[${name}]`
  const endpoint = (songId: string) =>
    `/api/song-${name}?id=${encodeURIComponent(songId)}`

  // Untyped on purpose: the table and column names are the only thing that differ.
  const db = (): SupabaseClient => {
    if (!supabase) throw new Error("Sessão indisponível.")
    return supabase as unknown as SupabaseClient
  }

  const cache = new Map<string, { value: T | null; at: number }>()
  const listeners = new Set<() => void>()
  /** Counts changes: a read that started before one must not store its (old) answer. */
  let generation = 0
  /** Two readers of one song (the panel and the player) share one request. */
  const reading = new Map<string, Promise<T | null | undefined>>()

  async function read(songId: string): Promise<T | null | undefined> {
    const startedAt = generation
    try {
      const response = await fetch(endpoint(songId))
      if (!response.ok) return undefined
      const value = ((await response.json()) as T | null) ?? null
      if (startedAt === generation) cache.set(songId, { value, at: Date.now() })
      return value
    } catch {
      return undefined
    }
  }

  /** The approved data of a song. null: there is none. undefined: we can't tell (no connection, table not migrated), so it is asked again. */
  function fetchApproved(songId: string): Promise<T | null | undefined> {
    const known = cache.get(songId)
    if (known && Date.now() - known.at < CACHE_MS) {
      return Promise.resolve(known.value)
    }
    const ongoing = reading.get(songId)
    if (ongoing) return ongoing
    const request = read(songId).finally(() => {
      reading.delete(songId)
    })
    reading.set(songId, request)
    return request
  }

  /** Call after the approved version changes, so it is read again (no id: every song's). */
  function forget(songId?: string): void {
    generation++
    reading.clear()
    if (songId === undefined) cache.clear()
    else cache.delete(songId)
    for (const listener of listeners) listener()
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  /**
   * After an admin changed a song: asks the edge again, as an admin, so the
   * copy every other listener gets is renewed now and not when it expires.
   * Best effort: without it the others see the change in a few minutes.
   */
  async function changed(songId: string): Promise<void> {
    const token = (await supabase?.auth.getSession())?.data.session
      ?.access_token
    if (token) {
      await fetch(`${endpoint(songId)}&fresh=1`, {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined)
    }
    forget(songId)
  }

  async function hasPending(songId: string, userId: string): Promise<boolean> {
    if (!supabase) return false
    const { data } = await db()
      .from(submissions)
      .select("id")
      .eq("song_id", songId)
      .eq("user_id", userId)
      .eq("status", "pending")
      .limit(1)
    return Boolean(data?.length)
  }

  /** Admins only (the database refuses anyone else). */
  async function save(songId: string, value: T): Promise<void> {
    const { error } = await db()
      .from(table)
      .upsert({
        song_id: songId,
        [column]: value,
        updated_at: new Date().toISOString(),
      })
    if (error) {
      console.warn(tag, "save failed:", error)
      throw new Error("Não foi possível guardar. O rascunho ficou guardado.")
    }
    await changed(songId)
  }

  /** Admins only (the database refuses anyone else). */
  async function remove(songId: string): Promise<void> {
    const { error } = await db().from(table).delete().eq("song_id", songId)
    if (error) {
      console.warn(tag, "delete failed:", error)
      throw new Error(config.deleteError)
    }
    await changed(songId)
  }

  /** Admin: suggestions waiting for a decision, oldest first. */
  async function fetchPending(): Promise<Pending<K, T>[]> {
    const client = db()
    const { data, error } = await client
      .from(submissions)
      .select(`id, song_id, user_id, ${column}, created_at`)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
    if (error) {
      console.warn(tag, "list failed:", error)
      throw new Error("Não foi possível carregar as sugestões.")
    }
    const rows = data as unknown as ({
      id: string
      song_id: string
      user_id: string
      created_at: string
    } & Record<K, T>)[]
    if (rows.length === 0) return []
    const { data: profiles } = await client
      .from("profiles")
      .select("id, display_name")
      .in("id", [...new Set(rows.map((row) => row.user_id))])
    const names = new Map<string, string>(
      profiles?.map((p) => [p.id, p.display_name])
    )
    return rows.map(
      (row) =>
        ({
          id: row.id,
          songId: row.song_id,
          createdAt: row.created_at,
          author: names.get(row.user_id) || "Sem nome",
          [column]: row[column],
        }) as Pending<K, T>
    )
  }

  /** Admin: publishes a suggestion. */
  async function approve(item: { id: string; songId: string }): Promise<void> {
    const { error } = await db().rpc(`approve_song_${name}`, { p_id: item.id })
    if (error) {
      console.warn(tag, "approve failed:", error)
      throw new Error(errors[error.message] ?? "Não foi possível aprovar.")
    }
    await changed(item.songId)
  }

  /** Admin: turns a suggestion down, unless it was already decided. */
  async function reject(id: string): Promise<void> {
    const { data, error } = await db()
      .from(submissions)
      .update({ status: "rejected" })
      .eq("id", id)
      .eq("status", "pending")
      .select("id")
    if (error) {
      console.warn(tag, "reject failed:", error)
      throw new Error("Não foi possível rejeitar.")
    }
    if (data.length === 0) throw new Error(errors["Suggestion not found"])
  }

  return {
    fetchApproved,
    forget,
    subscribe,
    hasPending,
    save,
    remove,
    fetchPending,
    approve,
    reject,
  }
}
