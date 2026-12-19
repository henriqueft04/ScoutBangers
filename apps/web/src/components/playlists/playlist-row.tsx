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
