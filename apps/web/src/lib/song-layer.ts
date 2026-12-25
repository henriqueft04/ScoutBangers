import type { SupabaseClient } from "@supabase/supabase-js"

import { supabase } from "./supabase"
import { UserError } from "./api-error"

/** The app stays open for days and others approve meanwhile: an answer is trusted this long. */
const CACHE_MS = 10 * 60 * 1000

/** A suggestion waiting for an admin; the suggested data sits under `column` (`lines` or `chords`). */
export type Pending<K extends string, T> = {
  id: string
  songId: string
  createdAt: string
  /** Empty for published data: it doesn't keep who sent it. */
  author: string
  /** A suggestion for a song that already has one published: approving replaces it. */
  replaces?: boolean
} & Record<K, T>

/** One of the person's own suggestions, for "As tuas submissões". */
export interface MySuggestion<T> {
  id: string
  songId: string
  value: T
  status: string
  createdAt: string
}

/** How long a rejection stays in the admin's "Rejeitadas" list, as for songs. */
const REJECTED_DAYS = 7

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
    if (!supabase) throw new UserError("Sessão indisponível.")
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
      throw new UserError("Não foi possível guardar. O rascunho ficou guardado.")
    }
    await changed(songId)
  }

  /** Admins only (the database refuses anyone else). */
  async function remove(songId: string): Promise<void> {
    const { error } = await db().from(table).delete().eq("song_id", songId)
    if (error) {
      console.warn(tag, "delete failed:", error)
      throw new UserError(config.deleteError)
    }
    await changed(songId)
  }

  type Row = {
    id: string
    song_id: string
    user_id: string
    status: string
    created_at: string
  } & Record<K, T>

  /**
   * Admin: suggestions waiting for a decision (oldest first), or those turned
   * down in the last week (newest first). A rejection the author replaced by
   * sending a newer one is left out: nothing was decided there.
   */
  async function fetchSuggestions(
    status: "pending" | "rejected"
  ): Promise<Pending<K, T>[]> {
    const client = db()
    const query = client
      .from(submissions)
      .select(`id, song_id, user_id, ${column}, status, created_at`)
    const since = new Date(
      Date.now() - REJECTED_DAYS * 24 * 60 * 60 * 1000
    ).toISOString()
    const { data, error } =
      status === "pending"
        ? await query
            .eq("status", "pending")
            .order("created_at", { ascending: true })
        : await query
            .gte("created_at", since)
            .order("created_at", { ascending: false })
    if (error) {
      console.warn(tag, "list failed:", error)
      throw new UserError("Não foi possível carregar as sugestões.")
    }
    let rows = data as unknown as Row[]
    if (status === "rejected") {
      const seen = new Set<string>()
      rows = rows.filter((row) => {
        const key = `${row.user_id}:${row.song_id}`
        const replaced = seen.has(key)
        seen.add(key)
        return row.status === "rejected" && !replaced
      })
    }
    if (rows.length === 0) return []
    const songIds = [...new Set(rows.map((row) => row.song_id))]
    const [{ data: profiles }, { data: published }] = await Promise.all([
      client
        .from("profiles")
        .select("id, display_name")
        .in("id", [...new Set(rows.map((row) => row.user_id))]),
      client.from(table).select("song_id").in("song_id", songIds),
    ])
    const names = new Map<string, string>(
      profiles?.map((p) => [p.id, p.display_name])
    )
    const up = new Set(
      (published as { song_id: string }[] | null)?.map((row) => row.song_id)
    )
    return rows.map(
      (row) =>
        ({
          id: row.id,
          songId: row.song_id,
          createdAt: row.created_at,
          author: names.get(row.user_id) || "Sem nome",
          replaces: up.has(row.song_id),
          [column]: row[column],
        }) as Pending<K, T>
    )
  }

  /** Admin: suggestions waiting for a decision, oldest first. */
  const fetchPending = () => fetchSuggestions("pending")

  /** Admin: what is published for every song, most recently changed first. */
  async function fetchPublished(): Promise<Pending<K, T>[]> {
    const { data, error } = await db()
      .from(table)
      .select(`song_id, ${column}, updated_at`)
      .order("updated_at", { ascending: false })
    if (error) {
      console.warn(tag, "published list failed:", error)
      throw new UserError("Não foi possível carregar o que está publicado.")
    }
    const rows = data as unknown as ({
      song_id: string
      updated_at: string
    } & Record<K, T>)[]
    return rows.map(
      (row) =>
        ({
          id: row.song_id,
          songId: row.song_id,
          createdAt: row.updated_at,
          author: "",
          [column]: row[column],
        }) as Pending<K, T>
    )
  }

  /** Admin: puts a rejected suggestion back among those waiting. */
  async function restore(id: string): Promise<void> {
    const { data, error } = await db()
      .from(submissions)
      .update({ status: "pending" })
      .eq("id", id)
      .eq("status", "rejected")
      .select("id")
    if (error) {
      console.warn(tag, "restore failed:", error)
      throw new UserError("Não foi possível repor.")
    }
    if (data.length === 0) throw new UserError("Esta sugestão já foi reposta.")
  }

  /**
   * The person's latest suggestions, one per song: sending a new one marks
   * the previous one rejected, which isn't a decision worth showing. Empty
   * when it can't tell (no connection, table not migrated).
   */
  async function fetchMine(userId: string): Promise<MySuggestion<T>[]> {
    if (!supabase) return []
    const { data, error } = await db()
      .from(submissions)
      .select(`id, song_id, ${column}, status, created_at`)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30)
    if (error) return []
    const seen = new Set<string>()
    const mine: MySuggestion<T>[] = []
    for (const row of data as unknown as Row[]) {
      if (seen.has(row.song_id)) continue
      seen.add(row.song_id)
      mine.push({
        id: row.id,
        songId: row.song_id,
        value: row[column],
        status: row.status,
        createdAt: row.created_at,
      })
    }
    return mine
  }

  /** Admin: publishes a suggestion. */
  async function approve(item: { id: string; songId: string }): Promise<void> {
    const { error } = await db().rpc(`approve_song_${name}`, { p_id: item.id })
    if (error) {
      console.warn(tag, "approve failed:", error)
      throw new UserError(errors[error.message] ?? "Não foi possível aprovar.")
    }
    await changed(item.songId)
  }

  /** Admin: turns a suggestion down, unless it was already decided. */
  /**
   * An admin's correction to a suggestion still waiting (a typo, a misplaced
   * chord), so it can be approved as fixed instead of rejected and redone.
   * The database checks the new value as it did the one sent.
   */
  async function amend(id: string, value: T): Promise<void> {
    const { data, error } = await db()
      .from(submissions)
      .update({ [column]: value })
      .eq("id", id)
      .eq("status", "pending")
      .select("id")
    if (error) {
      console.warn(tag, "amend failed:", error)
      throw new UserError("Não foi possível guardar a correção.")
    }
    if (data.length === 0) throw new UserError(errors["Suggestion not found"])
  }
  async function reject(id: string): Promise<void> {
    const { data, error } = await db()
      .from(submissions)
      .update({ status: "rejected" })
      .eq("id", id)
      .eq("status", "pending")
      .select("id")
    if (error) {
      console.warn(tag, "reject failed:", error)
      throw new UserError("Não foi possível rejeitar.")
    }
    if (data.length === 0) throw new UserError(errors["Suggestion not found"])
  }

  return {
    fetchApproved,
    forget,
    subscribe,
    hasPending,
    save,
    remove,
    fetchPending,
    fetchSuggestions,
    fetchPublished,
    fetchMine,
    approve,
    amend,
    reject,
    restore,
  }
}
