import * as React from "react"
import { Lightbulb, X } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

const KEY_PREFIX = "scoutbangers:hint:"

function seen(id: string): boolean {
  try {
    return localStorage.getItem(KEY_PREFIX + id) === "1"
  } catch {
    return true
  }
}

interface OneTimeHintProps {
  /** Stable id: once dismissed, a hint with this id never shows again. */
  id: string
  children: React.ReactNode
  /** Only on touch screens, for gesture hints. */
  touchOnly?: boolean
  className?: string
}

/**
 * A small inline tip shown until the user closes it. For gestures the UI
 * can't show (swipes): one line, in place, no tour.
 */
export function OneTimeHint({
  id,
  children,
  touchOnly = false,
  className,
}: OneTimeHintProps) {
  const [visible, setVisible] = React.useState(
    () =>
      !seen(id) &&
      (!touchOnly || window.matchMedia("(pointer: coarse)").matches)
  )

  if (!visible) return null

  const dismiss = () => {
    try {
      localStorage.setItem(KEY_PREFIX + id, "1")
    } catch {
      /* private mode: it just shows again next time */
    }
    setVisible(false)
  }

  return (
    <div
      role="note"
      className={cn(
        "bg-muted/60 text-muted-foreground flex items-center gap-2 rounded-lg py-1.5 pr-1 pl-3 text-xs",
        className
      )}
    >
      <Lightbulb className="size-3.5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 text-pretty">{children}</p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Fechar dica"
        className="hover:text-foreground touch-target relative flex size-7 shrink-0 items-center justify-center rounded-md transition-colors"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}
