import { Link } from "react-router-dom"

import type { ListenerRow } from "@/hooks/useStats"
import { formatCount, playsWord } from "@/lib/format"
import { RankNumber } from "./rank-number"

interface TopListenersProps {
  rows: ListenerRow[] | null
  loading: boolean
}

/**
 * Leaderboard of top listeners with bar fills proportional to play count.
 * Avatars + names link out to public profiles. Privacy-respecting:
 * `share_activity = false` users are filtered out at the RPC level.
 */
export function TopListeners({ rows, loading }: TopListenersProps) {
  if (loading) {
    return (
      <ol className="flex flex-col gap-1">
        {Array.from({ length: 10 }).map((_, i) => (
          <li
            key={i}
            className="bg-muted h-13 animate-pulse rounded-md"
            aria-hidden
          />
        ))}
      </ol>
    )
  }

  if (!rows || rows.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-center text-sm">
        Sem ouvintes neste período.
      </p>
    )
  }

  const max = rows[0]?.play_count ?? 1

  return (
    <ol className="flex flex-col gap-1">
      {rows.map((row, index) => {
        const pct = (row.play_count / max) * 100
        const initials = (row.display_name ?? "?").charAt(0).toUpperCase()
        return (
          <li
            key={row.user_id}
            className="relative overflow-hidden rounded-lg"
          >
            <div
              aria-hidden
              className="bg-primary/[0.07] absolute inset-y-0 left-0 rounded-lg"
              style={{ width: `${pct}%` }}
            />
            <Link
              to={`/u/${row.user_id}`}
              className="relative flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/40"
            >
              <RankNumber rank={index + 1} />
              <span className="bg-primary text-primary-foreground inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold">
                {row.avatar_url ? (
                  <img
                    src={row.avatar_url}
                    alt=""
                    className="size-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  initials
                )}
              </span>
              <span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
                {row.display_name ?? "Alguém"}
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
