import * as React from "react"

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]'

// A field with autoFocus takes the focus before any effect runs; this still
// knows what had it, so closing can give it back.
let lastBlurred: HTMLElement | null = null
if (typeof document !== "undefined") {
  document.addEventListener("focusout", (event) => {
    lastBlurred = event.target as HTMLElement
  })
}

/** The last one opened. A tour stands above them all, wherever it is. */
function isOnTop(dialog: HTMLElement | null): boolean {
  const tour = document.querySelector("[data-tour-overlay]")
  if (tour) return tour === dialog
  return [...document.querySelectorAll('[aria-modal="true"]')].at(-1) === dialog
}

/**
 * Keyboard focus for a modal dialog: goes in when it opens, stays in while
 * Tab moves around, and returns to what opened it when it closes. Put the
 * returned ref on the `role="dialog"` element, with `tabIndex={-1}` and
 * `outline-none`. `onEscape` closes this dialog only, not the ones under it.
 */
export function useDialogFocus<T extends HTMLElement>(
  open: boolean,
  onEscape?: () => void
): React.RefObject<T | null> {
  const ref = React.useRef<T>(null)

  React.useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const focused = document.activeElement as HTMLElement | null
    const opener = dialog.contains(focused) ? lastBlurred : focused
    if (!dialog.contains(focused)) dialog.focus({ preventScroll: true })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return
      if (!isOnTop(dialog)) return
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.tabIndex >= 0 && el.getClientRects().length > 0
      )
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!first || !last) {
        event.preventDefault()
      } else if (event.shiftKey ? active === first || active === dialog : active === last) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (!dialog.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      const active = document.activeElement
      if (
        opener?.isConnected &&
        (active === document.body || dialog.contains(active))
      ) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [open])

  React.useEffect(() => {
    if (!open || !onEscape) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isOnTop(ref.current)) return
      event.stopImmediatePropagation()
      onEscape()
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [open, onEscape])

  return ref
}
