import * as React from "react"
import { motion, useDragControls, type PanInfo } from "framer-motion"

import { cn } from "@workspace/ui/lib/utils"

import { useDialogFocus } from "@/hooks/useDialogFocus"

interface BottomSheetProps {
  /** Render only when true; the parent owns mount lifecycle. */
  open: boolean
  onClose: () => void
  /** Accessible label for the dialog. */
  ariaLabel: string
  children: React.ReactNode
  className?: string
  /** Classes for the backdrop layer, e.g. `fixed z-50` to cover the page. */
  overlayClassName?: string
}

/**
 * Mobile-friendly bottom sheet:
 *
 *   - Tap the dim backdrop to close.
 *   - On mobile, drag the top "pill" handle downward to dismiss
 *     (drag is gated to the handle so the inner list still scrolls
 *     normally). Releasing past 25 % of the screen or with downward velocity
 *     above 500 px/s triggers close.
 *   - On desktop the pill is hidden — close via the X inside the
 *     panel or by clicking outside.
 *
 * Used by the queue and lyrics panels of the fullscreen player, and by
 * the queue opened over the page.
 * Animated open/close via framer-motion's spring + slide.
 *
 * The actual conditional `{open ? <BottomSheet /> : null}` rendering
 * lives in the parent so AnimatePresence can stagger exits across
 * mutually-exclusive sheets without each child needing to know.
 */
export function BottomSheet({
  open,
  onClose,
  ariaLabel,
  children,
  className,
  overlayClassName,
}: BottomSheetProps) {
  const dragControls = useDragControls()
  const dialogRef = useDialogFocus<HTMLDivElement>(open)

  if (!open) return null

  // Dismiss on a committed pull (a quarter of the viewport) or a
  // deliberate flick. 500px/s ignores a careless twitch but doesn't make
  // the thumb travel 40% of the screen, which the old rule required.
  const handleDragEnd = (_: unknown, info: PanInfo) => {
    const threshold =
      typeof window !== "undefined" ? window.innerHeight * 0.25 : 200
    if (info.offset.y > threshold || info.velocity.y > 500) onClose()
  }

  return (
    <motion.div
      key="sheet-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={cn(
        "absolute inset-0 z-10 flex items-end justify-center md:items-center md:p-6",
        overlayClassName
      )}
      onClick={onClose}
      onTouchStart={(event) => event.stopPropagation()}
      onTouchMove={(event) => event.stopPropagation()}
      onTouchEnd={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <div className="bg-background/60 absolute inset-0 backdrop-blur-sm" />
      <motion.div
        key="sheet"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(event) => event.stopPropagation()}
        drag="y"
        dragControls={dragControls}
        dragListener={false}
        // Top-only constraint with no elastic: the sheet refuses to be
        // dragged up past its rest position, but follows the finger
        // freely on the way down so the user can see how far they've
        // pulled. Drop is animated back to 0 by the spring transition.
        dragConstraints={{ top: 0 }}
        dragElastic={{ top: 0, bottom: 1 }}
        dragMomentum={false}
        onDragEnd={handleDragEnd}
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 35 }}
        // Exit faster than the entrance: the system is responding, not
        // presenting.
        exit={{ y: "100%", transition: { duration: 0.22, ease: [0.23, 1, 0.32, 1] } }}
        className={cn(
          "bg-card text-card-foreground border-border relative flex outline-none h-[78%] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border shadow-2xl md:h-[80vh] md:rounded-2xl",
          className
        )}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Drag handle — the pill. Only this region initiates drag,
            so taps and scrolls inside the body are unaffected.
            Hidden on desktop where the sheet is centered, not
            edge-anchored. */}
        <div
          className="flex cursor-grab justify-center pt-2 active:cursor-grabbing md:hidden"
          onPointerDown={(event) => dragControls.start(event)}
          style={{ touchAction: "none" }}
        >
          <span
            aria-hidden
            className="bg-muted-foreground/30 h-1 w-10 rounded-full"
          />
        </div>
        {children}
      </motion.div>
    </motion.div>
  )
}
