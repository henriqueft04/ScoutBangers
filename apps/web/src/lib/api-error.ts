/** An error whose message was written for the user; `friendlyError` shows it. */
export class UserError extends Error {}

/** The error of a failed `/api/*` response, with its message when it has one. */
export async function apiError(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: string }
    if (body.error) return new UserError(body.error)
  } catch {
    /* fall through */
  }
  return new Error(`${response.url} answered ${response.status}`)
}

/**
 * Turn a failed Supabase/fetch error into copy that is safe to show.
 * Raw messages ("invalid input syntax for type uuid…") are database
 * internals: they go to the console, the user gets `fallback`, or an
 * offline hint when the device has no network. A `UserError` is shown as is.
 */
export function friendlyError(err: unknown, fallback: string): string {
  if (err) console.warn("[scoutbangers]", err)
  if (err instanceof UserError) return err.message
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
