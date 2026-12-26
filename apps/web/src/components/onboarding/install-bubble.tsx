import * as React from "react"
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "framer-motion"
import { Download, X } from "lucide-react"

import { InstallDialog } from "@/components/onboarding/install-prompt"
import { promptInstall, useInstall } from "@/lib/install"
import { subscribeToast } from "@/lib/toast"

/** Set once the big bubble is closed: from then on it's the small pill. */
const COMPACT_KEY = "scoutbangers:install-bubble-dismissed"

function startsCompact(): boolean {
  try {
    return localStorage.getItem(COMPACT_KEY) !== null
  } catch {
    return false
  }
}

// On-screen movement from one corner to the other: a soft spring, no
// visible bounce.
const MOVE = { type: "spring", duration: 0.55, bounce: 0.12 } as const
const ENTER = { duration: 0.25, ease: [0.23, 1, 0.32, 1] } as const

/**
 * Installing matters on a phone (no address bar, opens from the home
 * screen), so while the app runs in a browser tab there's always a way in:
 *
 * - first, a floating "Instalar a app" bubble above the player;
 * - its X doesn't remove it: the bubble flies up and shrinks into a small
 *   "Instalar" pill at the top left, under the logo row, and stays there.
 *
 * Both open the browser's install prompt where there is one, and the
 * step-by-step instructions otherwise. Gone once the app is installed.
 */
export function InstallBubble() {
  const { installed, canPrompt } = useInstall()
  const reduce = useReducedMotion()
  const [ready, setReady] = React.useState(false)
  const [compact, setCompact] = React.useState(startsCompact)
  const [toastUp, setToastUp] = React.useState(false)
  const [dialogOpen, setDialogOpen] = React.useState(false)

  // Let the page settle first, so the bubble doesn't arrive with the
  // first paint.
  React.useEffect(() => {
    const timer = setTimeout(() => setReady(true), 1500)
    return () => clearTimeout(timer)
  }, [])
  React.useEffect(
    () => subscribeToast((message) => setToastUp(message !== null)),
    []
  )

  const handleInstall = async () => {
    if (canPrompt && (await promptInstall())) return
    if (!canPrompt) setDialogOpen(true)
  }

  const shrink = () => {
    try {
      localStorage.setItem(COMPACT_KEY, String(Date.now()))
    } catch {
      /* private mode: back to the big bubble next visit */
    }
    setCompact(true)
  }

  // While the pill shows, <main> leaves its row free (globals.css,
  // html[data-install-pill]) so it never sits on a title or back link.
  const pillShown = compact && !installed
  React.useEffect(() => {
    const root = document.documentElement
    if (pillShown) root.dataset.installPill = ""
    else delete root.dataset.installPill
    return () => {
      delete root.dataset.installPill
    }
  }, [pillShown])

  if (installed) return null

  // With reduced motion the two just cross-fade instead of flying.
  const shared = reduce ? {} : { layoutId: "install-bubble" }
  // The big bubble shares the player's corner with toasts; the pill
  // doesn't, so it stays put.
  const showBubble = ready && !compact && !toastUp && !dialogOpen

  return (
    <LayoutGroup>
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 lg:hidden">
        <AnimatePresence>
          {showBubble ? (
            <motion.div
              key="bubble"
              {...shared}
              initial={
                reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ ...ENTER, layout: MOVE }}
              style={{ borderRadius: 999 }}
              className="bg-primary text-primary-foreground pointer-events-auto flex items-center shadow-[0_10px_30px_-10px_rgb(0_0_0/0.5)]"
            >
              <motion.button
                layout="position"
                type="button"
                onClick={() => void handleInstall()}
                className="flex items-center gap-2 rounded-full py-2.5 pr-2 pl-4 text-sm font-semibold whitespace-nowrap transition-transform duration-150 active:scale-[0.97]"
              >
                <Download className="size-4" />
                Instalar a app
                <span className="text-primary-foreground/90 text-xs font-normal max-[359px]:hidden">
                  · abre do ecrã principal
                </span>
              </motion.button>
              <motion.button
                layout="position"
                type="button"
                onClick={shrink}
                aria-label="Reduzir"
                className="touch-target text-primary-foreground/75 hover:text-primary-foreground relative mr-1.5 flex size-7 items-center justify-center rounded-full transition-colors"
              >
                <X className="size-4" />
              </motion.button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+3.75rem)] left-3 z-30 md:top-[calc(env(safe-area-inset-top)+4.25rem)] md:left-6 lg:hidden">
        <AnimatePresence>
          {compact ? (
            <motion.button
              key="pill"
              {...shared}
              type="button"
              onClick={() => void handleInstall()}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ ...ENTER, layout: MOVE }}
              style={{ borderRadius: 999 }}
              className="bg-primary text-primary-foreground pointer-events-auto flex items-center gap-1.5 py-1.5 pr-3 pl-2.5 text-xs font-semibold shadow-[0_6px_18px_-8px_rgb(0_0_0/0.5)] active:scale-[0.97]"
            >
              <motion.span
                layout="position"
                className="flex items-center gap-1.5"
              >
                <Download className="size-3.5" />
                Instalar
              </motion.span>
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>

      <InstallDialog
        open={dialogOpen && !installed}
        onClose={() => setDialogOpen(false)}
      />
    </LayoutGroup>
  )
}
