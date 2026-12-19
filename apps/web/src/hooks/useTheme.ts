import * as React from "react"

type Theme = "light" | "dark"

/** Keep in step with public/theme-boot.js, which applies it before paint. */
const STORAGE_KEY = "scoutbangers:theme"

function currentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light"
}

/**
 * Switches theme in one frame. Without this, every element with a colour
 * transition animates separately, so the page smears from one theme to
 * the other over ~150 ms instead of switching cleanly.
 */
function applyTheme(theme: Theme) {
  const root = document.documentElement
  const freeze = document.createElement("style")
  freeze.textContent = "*,*::before,*::after{transition:none!important}"
  document.head.appendChild(freeze)
  root.classList.toggle("dark", theme === "dark")
  // Force a style flush while transitions are off, then restore them.
  void getComputedStyle(root).color
  requestAnimationFrame(() => freeze.remove())
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  })
  return () => observer.disconnect()
}

export function useTheme() {
  // The class is already set before paint by theme-boot.js. Every user
  // of the hook (top bar, Definições) follows the class, so a switch in
  // one shows in the others.
  const theme = React.useSyncExternalStore(subscribe, currentTheme)

  const toggle = React.useCallback(() => {
    const next: Theme = currentTheme() === "light" ? "dark" : "light"
    applyTheme(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* storage unavailable: the choice lasts this session */
    }
  }, [])

  return { theme, toggle }
}
