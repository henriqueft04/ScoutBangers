import * as React from "react"
import { friendlyError } from "@/lib/api-error"

/** The admin lists of suggestions: loads them and runs one decision at a time. */
export function usePendingList<T extends { id: string }>(
  fetchItems: () => Promise<T[]>
) {
  const [items, setItems] = React.useState<T[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [reload, setReload] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    fetchItems()
      .then((rows) => {
        if (!cancelled) setItems(rows)
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(
            friendlyError(reason, "Erro ao carregar.")
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [fetchItems, reload])

  // Reloads even after a failure: someone else may have decided meanwhile.
  const decide = async (id: string, action: () => Promise<void>) => {
    setBusyId(id)
    setError(null)
    try {
      await action()
    } catch (reason) {
      setError(friendlyError(reason, "Erro."))
    } finally {
      setBusyId(null)
      setReload((n) => n + 1)
    }
  }

  /** Loads the list again, e.g. after a suggestion was corrected. */
  const refresh = React.useCallback(() => setReload((n) => n + 1), [])

  return { items, error, busyId, decide, refresh }
}
