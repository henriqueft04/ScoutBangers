import * as React from "react"
import { Link } from "react-router-dom"

import { PlaylistThumb } from "@/components/playlists/playlist-thumb"
import { playlistDisplayName } from "@/lib/playlist-saves"

interface PlaylistRowProps {
  id: string
  name: string
  /** Shown as "de {owner}" under the name. */
  ownerName?: string
  songCount: number
  saveCount?: number
  coverUrl?: string | null
  previewSongIds?: string[]
  /** Small icon next to the name (lock / globe / bookmark). */
  icon?: React.ReactNode
  /** What the icon means, in words: "Pública", "Privada", "Colaborativa". */
  kindLabel?: string
  /** Extra controls rendered after the link, e.g. a delete button. */
  action?: React.ReactNode
}

/** Columns of cover tiles for a wide screen; one of PlaylistRow below it. */
export const PLAYLIST_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-5 gap-y-7"

/**
 * The same playlist as a cover with its name under it, for the wide-screen
 * grids. Takes what PlaylistRow takes (`action` has no place here).
 */
export function PlaylistTile({
  id,
  name,
  ownerName,
  songCount,
  saveCount,
  coverUrl,
  previewSongIds,
  icon,
  kindLabel,
}: PlaylistRowProps) {
  const details = [
    ownerName ? `de ${ownerName}` : null,
    kindLabel ?? null,
    `${songCount} ${songCount === 1 ? "música" : "músicas"}`,
    saveCount
      ? `${saveCount} ${saveCount === 1 ? "guardou" : "guardaram"}`
      : null,
  ].filter(Boolean)
  return (
    <Link
      to={`/playlists/${id}`}
      className="group/tile focus-visible:ring-ring/40 flex min-w-0 flex-col gap-2.5 rounded-xl transition-transform duration-150 ease-[var(--ease-out)] focus-visible:ring-3 focus-visible:outline-none active:scale-[0.98]"
    >
      <PlaylistThumb
        seed={id}
        coverUrl={coverUrl}
        previewSongIds={previewSongIds}
        className="w-full rounded-xl transition-opacity duration-150 group-hover/tile:opacity-90"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-foreground flex min-w-0 items-center gap-1.5 text-sm font-semibold">
          {icon}
          <span className="truncate">{playlistDisplayName(name)}</span>
        </span>
        <span className="text-muted-foreground truncate text-xs">
          {details.join(" · ")}
        </span>
      </span>
    </Link>
  )
}

/** Shared row for the "As minhas", "Guardadas" and "Descobrir" lists. */
export function PlaylistRow({
  id,
  name,
  ownerName,
  songCount,
  saveCount,
  coverUrl,
  previewSongIds,
  icon,
  kindLabel,
  action,
}: PlaylistRowProps) {
  // Say it in words, not only glyphs: "de Ana · Pública · 7 guardaram".
  const details = [
    ownerName ? `de ${ownerName}` : null,
    kindLabel ?? null,
    saveCount
      ? `${saveCount} ${saveCount === 1 ? "guardou" : "guardaram"}`
      : null,
  ].filter(Boolean)
  return (
    <div className="hover:bg-accent/40 flex items-center gap-2 rounded-md pr-1 transition-colors">
      <Link
        to={`/playlists/${id}`}
        className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2.5"
      >
        <span className="text-foreground flex min-w-0 items-center gap-3 text-sm font-medium">
          <PlaylistThumb
            seed={id}
            coverUrl={coverUrl}
            previewSongIds={previewSongIds}
          />
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
              {icon}
              <span className="truncate">{playlistDisplayName(name)}</span>
            </span>
            {details.length > 0 ? (
              <span className="text-muted-foreground truncate text-xs">
                {details.join(" · ")}
              </span>
            ) : null}
          </span>
        </span>
        <span className="text-muted-foreground flex shrink-0 items-center gap-3 text-xs tabular-nums">
          <span>
            {songCount} {songCount === 1 ? "música" : "músicas"}
          </span>
        </span>
      </Link>
      {action}
    </div>
  )
}
