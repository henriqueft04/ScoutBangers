/**
 * Tiny JSON+TTL wrapper around `localStorage`. Returns `null` if the entry is
 * missing, expired, or unparseable. SSR-safe: silently no-ops when `window`
 * isn't available.
 */
export function getCached<T>(key: string): T | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { value: T; expiresAt: number }
    // Expired entries stay: `getStaleCached` serves them when offline.
    if (typeof parsed.expiresAt !== "number" || parsed.expiresAt < Date.now()) {
      return null
    }
    return parsed.value
  } catch {
    return null
  }
}

/**
 * Like `getCached` but ignores expiry — returns the stored value even if the
 * TTL has passed. Useful as an offline fallback so stale data is shown rather
 * than nothing at all.
 */
export function getStaleCached<T>(key: string): T | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { value: T }
    return parsed.value ?? null
  } catch {
    return null
  }
}

/** Persist `value` under `key` for `ttlMs` milliseconds. */
export function setCached<T>(key: string, value: T, ttlMs: number): void {
  if (typeof window === "undefined") return
  try {
    const payload = JSON.stringify({ value, expiresAt: Date.now() + ttlMs })
    if (tryWrite(key, payload)) return
    // Full: the entries kept as offline fallback make room, oldest first.
    const expired = entries()
      .filter((entry) => entry.expiresAt < Date.now())
      .sort((a, b) => a.expiresAt - b.expiresAt)
    for (const entry of expired) {
      window.localStorage.removeItem(entry.key)
      if (tryWrite(key, payload)) return
    }
  } catch {
    /* storage disabled, or a value that can't be stored — fail silently */
  }
}

function tryWrite(key: string, payload: string): boolean {
  try {
    window.localStorage.setItem(key, payload)
    return true
  } catch {
    return false
  }
}

/** What `setCached` has stored. */
function entries(): { key: string; expiresAt: number }[] {
  return Object.keys(window.localStorage).flatMap((key) => {
    if (!key.startsWith("scoutbangers:")) return []
    try {
      const { expiresAt } = JSON.parse(window.localStorage.getItem(key)!)
      return typeof expiresAt === "number" ? [{ key, expiresAt }] : []
    } catch {
      return []
    }
  })
}

/**
 * Forget every cached playlist and who takes part in it: they belong to the
 * account, and the next one to sign in on this device isn't to see them.
 */
export function clearPlaylistCaches(): void {
  if (typeof window === "undefined") return
  try {
    for (const { key } of entries()) {
      if (/^scoutbangers:((saved-)?playlist|favorites)/.test(key)) removeCached(key)
    }
  } catch {
    /* storage disabled — nothing to remove */
  }
}

/** Forget `key`. */
export function removeCached(key: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(key)
  } catch {
    /* storage disabled — nothing to remove */
  }
}
