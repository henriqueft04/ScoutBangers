import * as React from "react"
import { X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { ModalSheet } from "./modal-sheet"

interface BottomSheetProps {
  open: boolean
  /** Accessible name of the dialog; also its visible heading. */
  title: string
  onClose: () => void
  /** Extra classes for the panel (e.g. a max height for scrolling lists). */
  className?: string
  children: React.ReactNode
}

/**
 * Titled sheet built on ModalSheet: slides up from the bottom on phones
 * (drag or flick down to dismiss), centres on desktop. Closes on Escape
 * or a tap outside the panel, and animates out instead of vanishing.
 */
export function BottomSheet({
  open,
  title,
  onClose,
  className,
  children,
}: BottomSheetProps) {
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      ariaLabel={title}
      className={cn("p-5", className)}
      style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Fechar"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {children}
    </ModalSheet>
  )
}
