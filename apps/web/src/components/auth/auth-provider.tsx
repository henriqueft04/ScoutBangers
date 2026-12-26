import * as React from "react"
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js"

import {
  AuthContext,
  type AuthContextValue,
  type AuthState,
} from "@/hooks/auth-context"
import { clearPlaylistCaches, removeCached } from "@/lib/storage"
import { keepPlaylistsOffline } from "@/lib/offline-playlists"
import { readStoredSession } from "@/lib/stored-session"
import { authStorageKey, supabase } from "@/lib/supabase"
import { authErrorMessage } from "@/lib/auth-errors"

/**
 * Wraps the app so any descendant can read auth state via {@link useAuth}.
 * Subscribes to Supabase's `onAuthStateChange` so sign-in/out is reactive
 * across tabs.
 *
 * If Supabase is not configured (no env vars), the provider becomes a no-op
 * — anonymous-only mode. All actions resolve to a "Supabase not configured"
 * error so call sites can render disabled UI.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Start from the session saved on the device: with an expired token and no
  // network, supabase-js takes most of a minute to answer, and answers "none".
  const [state, setState] = React.useState<AuthState>(() => {
    const session = supabase ? readStoredSession(authStorageKey) : null
    return {
      session,
      user: session?.user ?? null,
      profile: null,
      loading: supabase !== null && !session,
    }
  })

  const loadProfile = React.useCallback(async (user: User) => {
    if (!supabase) return null
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle()
    // Unknown, not "none": callers keep the profile they have.
    if (error) return undefined
    return data ?? null
  }, [])

  React.useEffect(() => {
    if (!supabase) return
    let cancelled = false

    const handleSession = (event: AuthChangeEvent, session: Session | null) => {
      if (cancelled) return
      // "No session" while one is still saved means the refresh couldn't
      // reach the server, not that the user signed out.
      if (!session && event !== "SIGNED_OUT" && readStoredSession(authStorageKey)) {
        return
      }
      if (event === "SIGNED_OUT") clearPlaylistCaches()
      const user = session?.user ?? null
      // Render immediately with what we know — don't block UI on profile.
      setState((prev) => ({
        session,
        user,
        profile: user && prev.user?.id === user.id ? prev.profile : null,
        loading: false,
      }))
      if (user) {
        keepPlaylistsOffline()
        void loadProfile(user).then((profile) => {
          if (!cancelled && profile !== undefined) {
            setState((prev) =>
              prev.user?.id === user.id ? { ...prev, profile } : prev
            )
          }
        })
      }
    }

    void supabase.auth
      .getSession()
      .then(({ data }) => handleSession("INITIAL_SESSION", data.session))

    const { data: subscription } =
      supabase.auth.onAuthStateChange(handleSession)

    return () => {
      cancelled = true
      subscription.subscription.unsubscribe()
    }
  }, [loadProfile])

  const signInWithGoogle = React.useCallback(async () => {
    if (!supabase) throw new Error("Supabase não está configurado")
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    })
    if (error) throw error
  }, [])

  // Settles when the last sign-out is over: it ends by deleting whatever
  // session is saved, so a new one mustn't start before that.
  const signingOut = React.useRef<Promise<void>>(Promise.resolve())

  const signInWithEmail = React.useCallback(
    async (email: string, password: string) => {
      if (!supabase) return { error: "Supabase não está configurado" }
      await signingOut.current
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return {
        error: error
          ? authErrorMessage(error, "Não foi possível iniciar sessão. Tenta outra vez.")
          : null,
      }
    },
    []
  )

  const signUpWithEmail = React.useCallback(
    async (email: string, password: string, displayName?: string) => {
      if (!supabase) return { error: "Supabase não está configurado" }
      await signingOut.current
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: displayName ? { name: displayName } : undefined },
      })
      return {
        error: error
          ? authErrorMessage(error, "Não foi possível criar a conta. Tenta outra vez.")
          : null,
      }
    },
    []
  )

  const signOut = React.useCallback(async () => {
    if (!supabase) return
    const forgetSession = () => {
      removeCached(authStorageKey)
      clearPlaylistCaches()
      setState({ session: null, user: null, profile: null, loading: false })
    }
    // supabase-js keeps the session when it can't reach the server, and
    // can take most of a minute to find that out: don't hold the user to
    // it. It still runs in the background, to tell the other tabs.
    const timer = window.setTimeout(forgetSession, navigator.onLine ? 5000 : 0)
    signingOut.current = supabase.auth
      .signOut()
      .then(({ error }) => {
        if (error) forgetSession()
      }, forgetSession)
      .finally(() => window.clearTimeout(timer))
    await signingOut.current
  }, [])

  const refreshProfile = React.useCallback(async () => {
    if (!state.user) return
    const profile = await loadProfile(state.user)
    if (profile !== undefined) setState((prev) => ({ ...prev, profile }))
  }, [state.user, loadProfile])

  const value = React.useMemo<AuthContextValue>(
    () => ({
      ...state,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      refreshProfile,
    }),
    [state, signInWithGoogle, signInWithEmail, signUpWithEmail, signOut, refreshProfile]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
