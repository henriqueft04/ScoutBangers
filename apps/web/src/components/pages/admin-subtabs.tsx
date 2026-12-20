import { cn } from "@workspace/ui/lib/utils"

export type AdminView = "pending" | "rejected"

/**
 * Views inside an admin tab, e.g. waiting suggestions and the ones turned
 * down in the last week (the songs have their own "Rejeitados" tab instead).
 */
export function AdminSubtabs<T extends string>({
  view,
  onChange,
  options,
  label,
}: {
  view: T
  onChange: (view: T) => void
  options: { value: T; text: string }[]
  label: string
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="border-border flex gap-5 self-start border-b"
    >
      {options.map(({ value, text }) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={view === value}
          onClick={() => {
            if (value !== view) onChange(value)
          }}
          className={cn(
            "-mb-px border-b-2 pb-2 text-sm font-medium transition-colors",
            view === value
              ? "border-primary text-foreground"
              : "text-muted-foreground hover:text-foreground border-transparent"
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
