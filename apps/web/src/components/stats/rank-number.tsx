import { cn } from "@workspace/ui/lib/utils"

const PODIUM = ["text-medal-gold", "text-medal-silver", "text-medal-bronze"]

/**
 * Leaderboard rank. The podium (1-3) is set larger in the medal colours
 * the profile badges use; everything below it stays quiet so the eye
 * lands on the top of the chart first.
 */
export function RankNumber({
  rank,
  className,
}: {
  rank: number
  className?: string
}) {
  const podium = rank <= 3
  return (
    <span
      aria-hidden
      className={cn(
        "font-heading w-6 shrink-0 text-center font-bold tabular-nums tracking-tight",
        podium
          ? cn("text-lg", PODIUM[rank - 1])
          : "text-muted-foreground text-sm",
        className
      )}
    >
      {rank}
    </span>
  )
}
