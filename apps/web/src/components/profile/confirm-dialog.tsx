import * as React from "react"

import { Button } from "@workspace/ui/components/button"
import { ModalSheet } from "@/components/common/modal-sheet"

interface ConfirmDialogProps {
  open: boolean
  title: string
  description?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Generic confirm dialog. Lighter-weight than a full sign-in-style
 * modal — used for one-off "are you sure?" prompts (cellular download
 * warning, evict-all confirmation, etc.).
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  React.useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [open, onCancel])


  return (
    <ModalSheet
      open={open}
      onClose={onCancel}
      ariaLabel={title}
      className="max-w-sm p-6"
      style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
    >
      <h2 className="text-foreground text-base font-semibold tracking-tight">
        {title}
      </h2>
      {description ? (
        <div className="text-muted-foreground mt-2 text-sm leading-relaxed">
          {description}
        </div>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          type="button"
          onClick={onConfirm}
          className={destructive ? "bg-destructive text-background hover:bg-destructive/90" : ""}
        >
          {confirmLabel}
        </Button>
      </div>
    </ModalSheet>
  )
}
