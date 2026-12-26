import { Link } from "react-router-dom"

import type { ArtistRow } from "@/hooks/useStats"
import { formatCount, playsWord } from "@/lib/format"
import { RankNumber } from "./rank-number"

interface TopArtistsProps {
  rows: ArtistRow[] | null
  loading: boolean
  emptyMessage?: string
  /** Rows to hold place for while loading: as many as were asked for. */
  placeholders?: number
}

export function TopArtists({
  rows,
  loading,
  emptyMessage = "Ainda sem dados de artistas.",
  placeholders = 10,
}: TopArtistsProps) {
  if (loading) {
    return (
      <ol className="flex flex-col gap-1">
        {Array.from({ length: placeholders }).map((_, i) => (
          <li
            key={i}
            className="bg-muted h-9 animate-pulse rounded-md"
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

  const max = rows[0]?.play_count ?? 1

  return (
    <ol className="flex flex-col gap-1">
      {rows.map((row, index) => {
        const pct = (row.play_count / max) * 100
        return (
          <li
            key={row.artist}
            className="relative overflow-hidden rounded-lg"
          >
            <div
              aria-hidden
              className="bg-primary/[0.07] absolute inset-y-0 left-0 rounded-lg"
              style={{ width: `${pct}%` }}
            />
            <Link
              to={`/artist/${encodeURIComponent(row.artist)}`}
              className="relative flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/40"
            >
              <RankNumber rank={index + 1} />
              <span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
                {row.artist}
              </span>
              <span className="text-foreground shrink-0 text-sm tabular-nums">
                {formatCount(row.play_count)}{" "}
                <span className="text-muted-foreground sr-only text-xs sm:not-sr-only">
                  {playsWord(row.play_count)}
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}
