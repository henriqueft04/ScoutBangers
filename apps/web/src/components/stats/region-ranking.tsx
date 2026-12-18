import { formatCount } from "@/lib/format"
import { RankNumber } from "./rank-number"

export interface RegionRankingRow {
  regiao: string
  nucleo: string | null
  value: number
}

interface RegionRankingProps {
  rows: RegionRankingRow[] | null
  loading: boolean
  /** Unit after each figure, singular and plural. */
  unit: [string, string]
  emptyMessage: string
}

/**
 * Ranked região · núcleo list with a bar behind each row scaled to the
 * leader. Used for both plays and registered users per região.
 */
export function RegionRanking({
  rows,
  loading,
  unit,
  emptyMessage,
}: RegionRankingProps) {
  if (loading) {
    return (
      <ol className="flex flex-col gap-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <li
            key={i}
            className="bg-muted h-10 animate-pulse rounded-md"
            aria-hidden
          />
        ))}
      </ol>
    )
  }

  if (!rows || rows.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-center text-sm">
        {emptyMessage}
      </p>
    )
  }

  const max = rows[0]?.value || 1

  return (
    <ol className="flex flex-col gap-1">
      {rows.map((row, index) => (
        <li
          key={`${row.regiao}-${row.nucleo ?? ""}`}
          className="relative overflow-hidden rounded-lg"
        >
          <div
            aria-hidden
            className="bg-primary/[0.07] absolute inset-y-0 left-0 rounded-lg"
            style={{ width: `${(row.value / max) * 100}%` }}
          />
          <div className="relative flex items-center gap-3 px-3 py-2">
            <RankNumber rank={index + 1} />
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className="text-foreground font-medium">{row.regiao}</span>
              {row.nucleo ? (
                <span className="text-muted-foreground"> · {row.nucleo}</span>
              ) : null}
            </span>
            <span className="text-foreground shrink-0 text-sm tabular-nums">
              {formatCount(row.value)}
              <span className="text-muted-foreground sr-only ml-1 text-xs sm:not-sr-only">
                {row.value === 1 ? unit[0] : unit[1]}
              </span>
            </span>
          </div>
        </li>
      ))}
    </ol>
  )
}
