import * as React from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { AlertCircle, Check } from "lucide-react"

import { dismissToast, subscribeToast, type ToastMessage } from "@/lib/toast"

/**
 * Renders the current toast just above the player bar. A new toast
 * replaces the previous one in place (same slot), so adding five songs
 * to the queue in a row reads as one updating confirmation, not a stack.
 */
export function Toaster() {
  const [message, setMessage] = React.useState<ToastMessage | null>(null)
  const reduce = useReducedMotion()

  // Normally above the player bar. With a dialog open (fullscreen player,
  // queue, a sheet) that bar is covered, so the toast drops to the
  // bottom edge instead of floating mid-screen. Checked when each toast
  // arrives.
  const [overDialog, setOverDialog] = React.useState(false)
  React.useEffect(
    () =>
      subscribeToast((next) => {
        if (next) {
          setOverDialog(
            document.querySelector('[aria-modal="true"]') !== null
          )
        }
        setMessage(next)
      }),
    []
  )

  return (
    <div
      aria-live="polite"
      className={
        overDialog
          ? "pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4 bottom-[calc(1rem+env(safe-area-inset-bottom))]"
          : "pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] lg:bottom-28"
      }
    >
      <AnimatePresence mode="popLayout">
        {message ? (
          <motion.div
            key={message.id}
            role="status"
            initial={
              reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="bg-foreground text-background flex max-w-sm min-w-0 items-center gap-2.5 rounded-[1.25rem] py-2 pr-4 pl-2.5 text-sm shadow-[0_8px_24px_-8px_rgb(0_0_0/0.4)]"
          >
            <span className="bg-background/15 flex size-6 shrink-0 items-center justify-center rounded-full">
              {message.tone === "error" ? (
                <AlertCircle className="size-3.5" strokeWidth={2.5} />
              ) : (
                <Check className="size-3.5" strokeWidth={2.5} />
              )}
            </span>
            <span
              className={
                message.tone === "error" && !message.action
                  ? "min-w-0 py-0.5 leading-snug"
                  : "min-w-0 truncate"
              }
            >
              <span className="font-medium">{message.title}</span>
              {message.description ? (
                <span className="opacity-70"> · {message.description}</span>
              ) : null}
            </span>
            {message.action ? (
              <button
                type="button"
                onClick={() => {
                  message.action?.onClick()
                  dismissToast()
                }}
                className="pointer-events-auto -my-1 -mr-2 shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-background/60 focus-visible:outline-none"
              >
                {message.action.label}
              </button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
