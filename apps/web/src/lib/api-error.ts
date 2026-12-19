/** The `error` message of a failed `/api/*` response, or a generic one. */
export async function apiErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string }
    if (body.error) return body.error
  } catch {
    /* fall through */
  }
  return `Erro ${response.status}`
}

/**
 * Turn a failed Supabase/fetch error into copy that is safe to show.
 * Raw messages ("invalid input syntax for type uuid…") are database
 * internals: they go to the console, the user gets `fallback`, or an
 * offline hint when the device has no network.
 */
export function friendlyError(err: unknown, fallback: string): string {
  if (err) console.warn("[scoutbangers]", err)
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "Estás sem rede. Tenta outra vez quando voltares a ter ligação."
  }
  return fallback
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Cheap guard so malformed links never reach a uuid column. */
export function isUuid(value: string | undefined | null): value is string {
  return typeof value === "string" && UUID_RE.test(value)
}
