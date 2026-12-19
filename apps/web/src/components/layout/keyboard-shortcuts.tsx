import * as React from "react"
import { useLocation, useNavigate } from "react-router-dom"

import { useFavorites } from "@/hooks/useFavorites"
import { usePlayer } from "@/hooks/usePlayer"
import { usePlayerProgress } from "@/hooks/usePlayerProgress"
import { toast } from "@/lib/toast"

const SEEK_STEP_S = 5
const SEARCH_SELECTOR = 'input[aria-label="Pesquisar músicas"]'
const OTHER_MODAL = '[aria-modal="true"]:not([aria-label="A reproduzir agora"])'

interface KeyboardShortcutsProps {
  onOpenQueue: () => void
}

/** True when the key belongs to whatever has focus, not to the app. */
function isOwnedByFocus(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null
  if (!target) return false
  const tag = target.tagName
  if (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  )
    return true
  // Buttons and sliders use Space and the arrows themselves.
  if (event.key === " " && (tag === "BUTTON" || tag === "A")) return true
  if (event.key.startsWith("Arrow") && target.getAttribute("role") === "slider")
    return true
  return false
}

/**
 * Desktop keyboard shortcuts, the ones music apps share:
 *   Space play/pause · ←/→ seek 5 s · Shift+←/→ previous/next
 *   L like · Q queue · / search
 * Renders nothing; it's its own component so the progress updates it
 * needs (≈4 Hz) re-render only this, not the app shell. Ignored while a
 * modal is open: those own the keyboard.
 */
export function KeyboardShortcuts({ onOpenQueue }: KeyboardShortcutsProps) {
  const { songs, currentIndex, toggle, next, prev, seek } = usePlayer()
  const { position, duration } = usePlayerProgress()
  const favorites = useFavorites()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  // Read inside the listener through a ref, so it isn't re-attached on
  // every progress tick.
  const latest = React.useRef({
    songs,
    currentIndex,
    toggle,
    next,
    prev,
    seek,
    position,
    duration,
    favorites,
    navigate,
    pathname,
    onOpenQueue,
  })
  React.useEffect(() => {
    latest.current = {
      songs,
      currentIndex,
      toggle,
      next,
      prev,
      seek,
      position,
      duration,
      favorites,
      navigate,
      pathname,
      onOpenQueue,
    }
  })

  React.useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)")

    const onKeyDown = (event: KeyboardEvent) => {
      if (!desktop.matches) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.defaultPrevented || isOwnedByFocus(event)) return
      // The fullscreen player is a dialog too, but playback keys belong
      // there; any other open dialog owns the keyboard.
      if (document.querySelector(OTHER_MODAL)) return

      const s = latest.current
      const song = s.currentIndex !== null ? s.songs[s.currentIndex] : undefined

      switch (event.key) {
        case " ":
          event.preventDefault()
          s.toggle()
          return
        case "/": {
          event.preventDefault()
          const focusSearch = () =>
            document.querySelector<HTMLInputElement>(SEARCH_SELECTOR)?.focus()
          if (s.pathname === "/music") {
            focusSearch()
          } else {
            s.navigate("/music")
            requestAnimationFrame(() => requestAnimationFrame(focusSearch))
          }
          return
        }
        case "ArrowLeft":
        case "ArrowRight": {
          if (!song) return
          event.preventDefault()
          const forward = event.key === "ArrowRight"
          if (event.shiftKey) {
            if (forward) s.next()
            else s.prev()
            return
          }
          const target = s.position + (forward ? SEEK_STEP_S : -SEEK_STEP_S)
          s.seek(Math.max(0, Math.min(target, s.duration || target)))
          return
        }
        case "l":
        case "L": {
          if (!song || s.favorites.disabled) return
          event.preventDefault()
          const liked = s.favorites.isFavorite(song.id)
          void s.favorites.toggle(song.id)
          toast(liked ? "Removida dos Favoritos" : "Guardada em Favoritos")
          return
        }
        case "q":
        case "Q":
          if (!song) return
          event.preventDefault()
          s.onOpenQueue()
          return
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  return null
}
