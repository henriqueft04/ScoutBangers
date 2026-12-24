import * as React from "react"
import { BarChart3, Play, RotateCw } from "lucide-react"
import { Link } from "react-router-dom"

import { cn } from "@workspace/ui/lib/utils"

import { usePlayer } from "@/hooks/usePlayer"
import { type FeedEntry, useRecentPlays } from "@/hooks/useRecentPlays"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { displayTitle } from "@/lib/song-display"
import { isLive, relativeTime } from "@/lib/relative-time"
import { supabaseConfigured } from "@/lib/supabase"
import type { Song } from "@/lib/types"

import { PeopleSearch } from "./people-search"

interface FriendsFeedProps {
  /**
   * `carousel` (default): 2-row horizontal scroller used inline on Home.
   * `rail`: single-column vertical list for the desktop right sidebar.
   */
  variant?: "carousel" | "rail"
  className?: string
}

/**
 * Recent plays from everyone. Default is a 2-row horizontal carousel
 * inline on Home; the `rail` variant stacks cards vertically for the
 * desktop right sidebar.
 */
export function FriendsFeed({ variant = "carousel", className }: FriendsFeedProps = {}) {
  const { songs, play } = usePlayer()
  const { entries, loading, failed, retry } = useRecentPlays(30)

  const songsById = React.useMemo(
    () => new Map(songs.map((song) => [song.id, song])),
    [songs]
  )

  if (!supabaseConfigured) return null

  const handlePlay = (songId: string) => {
    const indexInAll = songs.findIndex((s) => s.id === songId)
    if (indexInAll !== -1) play(indexInAll)
  }

  const isRail = variant === "rail"

  return (
    <section
      data-tour-id="home-friends"
      className={cn("flex flex-col gap-2", className)}
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="text-foreground text-lg font-semibold tracking-tight">
          Utilizadores
        </h2>
        {isRail ? (
          <p className="text-muted-foreground text-xs uppercase tracking-wider">
            Recente
          </p>
        ) : (
          <Link
            to="/estatisticas"
            data-tour-id="home-stats"
            className="text-primary hover:bg-muted touch-target inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium transition-colors touch-manipulation"
          >
            <BarChart3 className="size-3.5" aria-hidden />
            Ver estatísticas
          </Link>
        )}
      </header>

      <PeopleSearch />

      {loading ? (
        <FeedSkeleton isRail={isRail} />
      ) : failed ? (
        <div className="text-muted-foreground flex items-center justify-between gap-3 rounded-md border border-dashed px-3 py-3 text-sm">
          <span>Não foi possível carregar a atividade.</span>
          <button
            type="button"
            onClick={retry}
            className="text-foreground hover:bg-muted inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium touch-manipulation"
          >
            <RotateCw className="size-3.5" aria-hidden />
            Tentar de novo
          </button>
        </div>
      ) : !entries || entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Ainda não há atividade de outros utilizadores — convida uns amigos para ouvirem.
        </p>
      ) : isRail ? (
        <div role="list" className="flex flex-col gap-1">
          {entries.map((entry, index) => (
            <FeedRow
              key={`${entry.userId}-${entry.songId}-${entry.playedAt}-${index}`}
              entry={entry}
              song={songsById.get(entry.songId)}
              onPlay={handlePlay}
            />
          ))}
        </div>
      ) : (
        <div role="list" className={CAROUSEL}>
          {entries.map((entry, index) => (
            <FeedRow
              key={`${entry.userId}-${entry.songId}-${entry.playedAt}-${index}`}
              entry={entry}
              song={songsById.get(entry.songId)}
              onPlay={handlePlay}
            />
          ))}
        </div>
      )}
    </section>
  )
}

const CAROUSEL =
  "scrollbar-touch-hidden -mr-3 grid auto-cols-[16rem] grid-flow-col grid-rows-2 gap-2 overflow-x-auto pr-3 pb-2 snap-x snap-mandatory md:-mr-6 md:auto-cols-[18rem] md:pr-6"

/** Placeholder cards at the final size, so the page below doesn't jump
 *  when the feed arrives. */
function FeedSkeleton({ isRail }: { isRail: boolean }) {
  const card = "bg-muted h-[3.375rem] animate-pulse rounded-md"
  return (
    <div
      aria-busy
      aria-label="A carregar atividade"
      className={isRail ? "flex flex-col gap-1" : CAROUSEL}
    >
      {Array.from({ length: isRail ? 6 : 4 }, (_, i) => (
        <div key={i} className={card} />
      ))}
    </div>
  )
}

interface FeedRowProps {
  entry: FeedEntry
  song: Song | undefined
  onPlay: (songId: string) => void
}

function FeedRow({ entry, song, onPlay }: FeedRowProps) {
  const { ref, meta } = useTrackVisuals<HTMLDivElement>(
    entry.songId,
    Boolean(song),
    song?.modifiedTime
  )
  const title = song ? displayTitle(song, meta) : "Indisponível"
  const playable = Boolean(song)
  const initials = entry.displayName.charAt(0).toUpperCase()
  const live = isLive(entry.playedAt)

  return (
    // A list item with one stretched play button underneath and the
    // profile links on top: no link nested inside a button.
    <div
      ref={ref}
      role="listitem"
      className={cn(
        "group/feed border-border relative flex snap-start items-center gap-3 rounded-md border px-2 py-2 transition-colors",
        playable
          ? "hover:bg-muted has-[button:active]:bg-accent"
          : "opacity-60"
      )}
    >
      {playable ? (
        <button
          type="button"
          onClick={() => onPlay(entry.songId)}
          aria-label={`Reproduzir ${title}, ouvida por ${entry.displayName}`}
          className="focus-visible:ring-ring/40 absolute inset-0 cursor-pointer rounded-md touch-manipulation focus-visible:ring-3 focus-visible:outline-none"
        />
      ) : null}
      <Link
        to={`/u/${entry.userId}`}
        aria-label={`Abrir o perfil de ${entry.displayName}`}
        className="bg-primary text-primary-foreground relative inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
      >
        {entry.avatarUrl ? (
          <img
            src={entry.avatarUrl}
            alt=""
            className="size-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          initials
        )}
      </Link>
      <div className="pointer-events-none relative min-w-0 flex-1">
        <p className="text-foreground flex text-sm">
          <Link
            to={`/u/${entry.userId}`}
            className="pointer-events-auto min-w-0 truncate font-semibold hover:underline"
          >
            {entry.displayName}
          </Link>
          {live ? (
            // "Listening now": a dot and the word, not colour alone.
            <span className="text-foreground shrink-0 font-medium whitespace-pre">
              {" · "}
              <span
                aria-hidden
                className="bg-live mr-1 inline-block size-1.5 -translate-y-px rounded-full align-middle"
              />
              agora
            </span>
          ) : (
            // Only the name gives way: the time is always read whole.
            <span className="text-muted-foreground shrink-0 whitespace-pre">
              {" "}
              · {relativeTime(entry.playedAt)}
            </span>
          )}
        </p>
        <p className="text-muted-foreground truncate text-xs">
          <span className="text-foreground">{title}</span>
        </p>
      </div>
      {playable ? (
        <Play
          className="text-muted-foreground group-hover/feed:text-primary pointer-events-none relative size-4 shrink-0 fill-current opacity-0 group-hover/feed:opacity-100"
          aria-hidden
        />
      ) : null}
    </div>
  )
}
