import { Clock, Music2 } from "lucide-react"

import type { UserListeningStats } from "@/hooks/useTopStats"
import { formatCount } from "@/lib/format"

interface ListeningStatsProps {
  stats: UserListeningStats | null
}

function breakdownTime(totalSeconds: number) {
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  return { days, hours, minutes }
}

export function ListeningStats({ stats }: ListeningStatsProps) {
  const { days, hours, minutes } = stats
    ? breakdownTime(stats.totalSeconds)
    : { days: 0, hours: 0, minutes: 0 }

  return (
    <div className="grid grid-cols-2 gap-3">
      {/* Tempo ouvido */}
      <div className="border-border bg-card rounded-lg border px-4 py-3">
        <div className="text-muted-foreground mb-2 flex items-center justify-center gap-1.5 text-xs">
          <Clock className="size-3.5" aria-hidden />
          <span>Tempo ouvido</span>
        </div>
        <div className="flex items-end justify-around gap-2">
          {[
            { value: days, label: days === 1 ? "dia" : "dias" },
            { value: hours, label: hours === 1 ? "hora" : "horas" },
            { value: minutes, label: "min" },
          ]
            // Leading zero units say nothing ("0 dias 19 horas"); a zero
            // between two real ones stays so the reading is unambiguous.
            .filter(
              ({ value }, i, all) =>
                value > 0 ||
                all.slice(0, i).some((unit) => unit.value > 0) ||
                i === all.length - 1
            )
            .map(({ value, label }) => (
            <div key={label} className="flex flex-col items-center gap-1">
              <span className="text-foreground text-2xl font-semibold tabular-nums leading-none">
                {formatCount(value)}
              </span>
              <span className="text-muted-foreground text-[11px] font-medium">
                {label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Músicas ouvidas */}
      <div className="border-border bg-card rounded-lg border px-4 py-3">
        <div className="text-muted-foreground mb-2 flex items-center justify-center gap-1.5 text-xs">
          <Music2 className="size-3.5" aria-hidden />
          <span>Músicas ouvidas</span>
        </div>
        <div className="flex items-end justify-around">
          <div className="flex flex-col items-center gap-1">
            <span className="text-foreground text-2xl font-semibold tabular-nums leading-none">
              {stats ? formatCount(stats.totalPlays) : "0"}
            </span>
            <span className="text-muted-foreground text-[11px] font-medium">
              total
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
