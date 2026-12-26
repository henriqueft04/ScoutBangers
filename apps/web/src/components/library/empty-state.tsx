import * as React from "react"
import { CircleAlert, Loader2, Music } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

interface EmptyStateProps {
  variant: "loading" | "empty" | "error"
  /**
   * Headline. Defaults only exist for loading and error; an empty state
   * always describes its own context, so without a title the message is
   * promoted to the headline instead of borrowing a library-specific one.
   */
  title?: string
  message?: string
  /** Icon override (e.g. a lock for "sign in", a user for "not found"). */
  icon?: React.ComponentType<{ className?: string }>
  /** Call to action, rendered inside the block so it reads as one unit. */
  action?: React.ReactNode
  /** When this is the whole page, the headline is its h1. */
  asPage?: boolean
  className?: string
}

const DEFAULTS: Record<
  EmptyStateProps["variant"],
  { title?: string; subtitle?: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  loading: { title: "A carregar…", Icon: Loader2 },
  empty: { Icon: Music },
  error: {
    title: "Algo correu mal",
    subtitle: "Verifica a tua ligação e tenta outra vez.",
    Icon: CircleAlert,
  },
}

export function EmptyState({
  variant,
  title,
  message,
  icon,
  action,
  asPage = false,
  className,
}: EmptyStateProps) {
  const defaults = DEFAULTS[variant]
  const Headline = asPage ? "h1" : "p"
  const Icon = icon ?? defaults.Icon
  const headline = title ?? defaults.title ?? message
  const body = title || defaults.title ? (message ?? defaults.subtitle) : undefined

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "loading" ? "polite" : undefined}
      className={cn(
        "flex flex-col items-center justify-center px-6 py-14 text-center",
        className
      )}
    >
      <Icon
        className={cn(
          "text-muted-foreground mb-4 size-7",
          variant === "loading" && "animate-spin",
          variant === "error" && "text-destructive"
        )}
      />
      {headline ? (
        <Headline className="text-foreground max-w-[32ch] text-sm font-medium text-balance">
          {headline}
        </Headline>
      ) : null}
      {body ? (
        <p className="text-muted-foreground mt-1 max-w-[40ch] text-sm text-pretty">
          {body}
        </p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  )
}
