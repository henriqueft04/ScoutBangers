import * as React from "react"
import { createPortal } from "react-dom"
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion,
  type PanInfo,
} from "framer-motion"

import { cn } from "@workspace/ui/lib/utils"

/** iOS-style drawer curve; same value as --ease-drawer in globals.css. */
const EASE_DRAWER = [0.32, 0.72, 0, 1] as const
const EASE_OUT = [0.23, 1, 0.32, 1] as const

const DISMISS_DISTANCE_PX = 120
const DISMISS_VELOCITY = 500 // px/s — a deliberate flick, not a twitch

function useIsDesktop(): boolean {
  const query = "(min-width: 768px)"
  const [desktop, setDesktop] = React.useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches
  )
  React.useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setDesktop(mql.matches)
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [])
  return desktop
}

interface ModalSheetProps {
  open: boolean
  onClose: () => void
  ariaLabel: string
  /** Panel classes: width, padding, max height, flex layout. */
  className?: string
  style?: React.CSSProperties
  /** Overlay stacking (some sheets open above the fullscreen player). */
  zIndexClass?: string
  children: React.ReactNode
}

/**
 * The one modal surface for the app: a bottom sheet on phones, a
 * centred dialog from md up.
 *
 *   - Enters on the drawer curve, exits faster than it came in.
 *   - Phones: drag the top edge down to dismiss — past ~120px *or*
 *     with a quick flick. The body keeps scrolling normally because
 *     only the grab strip starts a drag.
 *   - Desktop: fades and scales from 0.96 (never from nothing), centred.
 *   - Escape and a tap on the backdrop close it.
 *
 * Keeps itself mounted through the exit animation, so callers just
 * pass `open` and must not early-return null themselves.
 */
export function ModalSheet({
  open,
  onClose,
  ariaLabel,
  className,
  style,
  zIndexClass = "z-50",
  children,
}: ModalSheetProps) {
  const desktop = useIsDesktop()
  const reduce = useReducedMotion()
  const dragControls = useDragControls()

  React.useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [open, onClose])

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    if (
      info.offset.y > DISMISS_DISTANCE_PX ||
      info.velocity.y > DISMISS_VELOCITY
    ) {
      onClose()
    }
  }

  const hidden = reduce
    ? { opacity: 0 }
    : desktop
      ? { opacity: 0, scale: 0.96 }
      : { y: "100%" }
  const shown = desktop || reduce ? { opacity: 1, scale: 1 } : { y: 0 }

  if (typeof document === "undefined") return null

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="modal-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          className={cn(
            "fixed inset-0 flex items-end justify-center p-0 md:items-center md:p-4",
            zIndexClass
          )}
          onClick={(event) => {
            // React bubbles portal events to the component that opened
            // the sheet: without this, closing one opened from a song
            // row also "clicks" the row and starts the song.
            event.stopPropagation()
            onClose()
          }}
        >
          <motion.div
            aria-hidden
            className="bg-background/70 absolute inset-0 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{
              opacity: 1,
              transition: { duration: 0.24, ease: EASE_OUT },
            }}
            exit={{
              opacity: 0,
              transition: { duration: 0.18, ease: EASE_OUT },
            }}
          />
          <motion.div
            className={cn(
              "bg-card text-card-foreground border-border relative w-full max-w-md rounded-t-2xl border shadow-[0_-8px_40px_-12px_rgb(0_0_0/0.25)] md:rounded-2xl md:shadow-[0_24px_60px_-16px_rgb(0_0_0/0.3)]",
              className
            )}
            style={style}
            onClick={(event) => event.stopPropagation()}
            initial={hidden}
            animate={{
              ...shown,
              transition: { duration: 0.34, ease: EASE_DRAWER },
            }}
            exit={{ ...hidden, transition: { duration: 0.22, ease: EASE_OUT } }}
            drag={desktop || reduce ? false : "y"}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            // Resists upward pulls, follows the finger downward.
            dragElastic={{ top: 0.05, bottom: 1 }}
            onDragEnd={handleDragEnd}
          >
            {!desktop ? (
              <div
                aria-hidden
                className="absolute inset-x-0 top-0 z-10 flex h-5 cursor-grab touch-none justify-center pt-2 active:cursor-grabbing"
                onPointerDown={(event) => dragControls.start(event)}
              >
                <span className="bg-muted-foreground/30 h-1 w-10 rounded-full" />
              </div>
            ) : null}
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  )
}
