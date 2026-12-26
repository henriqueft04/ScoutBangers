/**
 * Client-side helpers for the admin-only Drive sync button.
 *
 * The list of admin emails lives in `VITE_ADMIN_EMAILS` (comma-
 * separated). It's only used to decide whether to render the button —
 * the real gate is server-side in `functions/api/sync.ts`, which
 * re-checks the same allowlist against the verified JWT's email claim.
 * Editing the client list does NOT grant access on its own.
 */

import { useAuth } from "@/hooks/useAuth"
import { apiError } from "./api-error"
import { getAccessToken } from "./auth-token"



export function useIsAdmin(): boolean {
  const { profile } = useAuth()
  return profile?.is_admin === true
}

export async function triggerDriveSync(): Promise<void> {
  const response = await fetch("/api/sync", {
    method: "POST",
    headers: { Authorization: `Bearer ${await getAccessToken()}` },
  })
  if (!response.ok) throw await apiError(response)
}
