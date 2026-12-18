/**
 * Minimal toast store: one message at a time, newest replaces the last.
 * Call `toast()` from anywhere; <Toaster /> (mounted once in the app
 * shell) renders it.
 */
export interface ToastMessage {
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

function emit() {
  for (const l of listeners) l(current)
}

export function toast(title: string, description?: string) {
  current = { id: nextId++, title, description }
  emit()
  if (timer) clearTimeout(timer)
  timer = setTimeout(dismissToast, DURATION_MS)
}

function dismissToast() {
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
