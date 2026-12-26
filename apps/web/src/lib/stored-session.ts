import type { Session } from "@supabase/supabase-js"

/** Where supabase-js keeps the session by default: `sb-<project>-auth-token`. */
export function sessionStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`
}

/**
 * The session saved on this device, even if its access token has expired.
 * Offline, an expired token can't be refreshed and supabase-js reports "no
 * session", yet keeps it saved: the user is still signed in. It deletes it
 * when they sign out or when the server rejects it.
 */
export function readStoredSession(key: string): Session | null {
  try {
    const session = JSON.parse(localStorage.getItem(key) ?? "null") as Session | null
    return session?.refresh_token && session.user?.id ? session : null
  } catch {
    return null
  }
}
