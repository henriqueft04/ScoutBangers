import * as React from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { Check } from "lucide-react"

import { subscribeToast, type ToastMessage } from "@/lib/toast"

/**
 * Renders the current toast just above the player bar. A new toast
 * replaces the previous one in place (same slot), so adding five songs
 * to the queue in a row reads as one updating confirmation, not a stack.
 */
export function Toaster() {
  const [message, setMessage] = React.useState<ToastMessage | null>(null)
  const reduce = useReducedMotion()

  React.useEffect(() => subscribeToast(setMessage), [])

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] lg:bottom-28"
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
            className="bg-foreground text-background flex max-w-sm min-w-0 items-center gap-2.5 rounded-full py-2 pr-4 pl-2.5 text-sm shadow-[0_8px_24px_-8px_rgb(0_0_0/0.4)]"
          >
            <span className="bg-background/15 flex size-6 shrink-0 items-center justify-center rounded-full">
              <Check className="size-3.5" strokeWidth={2.5} />
            </span>
            <span className="min-w-0 truncate">
              <span className="font-medium">{message.title}</span>
              {message.description ? (
                <span className="opacity-70"> · {message.description}</span>
              ) : null}
            </span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
