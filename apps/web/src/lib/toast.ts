/**
 * Minimal toast store: one message at a time, newest replaces the last.
 * Call `toast()` from anywhere; <Toaster /> (mounted once in the app
 * shell) renders it.
 */
export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastOptions {
  /** One button in the toast, e.g. "Desfazer". Keeps it up longer. */
  action?: ToastAction
  /** "error" swaps the check for a warning mark. */
  tone?: "success" | "error"
}

export interface ToastMessage extends ToastOptions {
  id: number
  title: string
  description?: string
}

type Listener = (message: ToastMessage | null) => void

let current: ToastMessage | null = null
let nextId = 1
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<Listener>()

const DURATION_MS = 2200
/** Long enough to read the toast and reach its button. */
const ACTION_DURATION_MS = 5000

function emit() {
  for (const l of listeners) l(current)
}

export function toast(
  title: string,
  description?: string,
  options: ToastOptions = {}
) {
  current = { id: nextId++, title, description, ...options }
  emit()
  if (timer) clearTimeout(timer)
  timer = setTimeout(
    dismissToast,
    options.action || options.tone === "error"
      ? ACTION_DURATION_MS
      : DURATION_MS
  )
}

export function dismissToast() {
  if (timer) clearTimeout(timer)
  timer = null
  current = null
  emit()
}

export function subscribeToast(listener: Listener): () => void {
  listeners.add(listener)
  listener(current)
  return () => listeners.delete(listener)
}
