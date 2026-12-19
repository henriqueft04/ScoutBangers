import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

interface PageTitleProps {
  children: React.ReactNode
  /** Quiet detail after the title, such as a count. */
  meta?: React.ReactNode
  className?: string
}

/** The h1 of a top-level page: one size and weight across the app. */
export function PageTitle({ children, meta, className }: PageTitleProps) {
  return (
    <h1
      className={cn(
        "text-foreground flex items-baseline gap-2 text-2xl font-semibold tracking-tight md:text-3xl",
        className
      )}
    >
      {children}
      {meta != null ? (
        <span className="text-muted-foreground text-sm font-normal tracking-normal tabular-nums">
          {meta}
        </span>
      ) : null}
    </h1>
  )
}
