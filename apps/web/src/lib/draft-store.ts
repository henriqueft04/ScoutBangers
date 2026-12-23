/**
 * Work in progress on a song, kept on this device until it's sent. Storage can
 * be blocked or full (private mode): the editors still work, they just don't
 * remember. `parse` turns what was stored into a draft, or null if it isn't one.
 */
export function createDraftStore<T>(
  prefix: string,
  parse: (stored: unknown) => T | null
) {
  const key = (songId: string) => `scoutbangers:${prefix}:${songId}`
  return {
    load(songId: string, storage?: Storage): T | null {
      try {
        const raw = (storage ?? localStorage).getItem(key(songId))
        return parse(JSON.parse(raw ?? "null"))
      } catch {
        return null
      }
    },
    save(songId: string, draft: T, storage?: Storage): void {
      try {
        ;(storage ?? localStorage).setItem(key(songId), JSON.stringify(draft))
      } catch {
        /* not remembered */
      }
    },
    clear(songId: string, storage?: Storage): void {
      try {
        ;(storage ?? localStorage).removeItem(key(songId))
      } catch {
        /* nothing to clear */
      }
    },
  }
}
