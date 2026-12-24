import * as React from "react"
import { ListPlus, Pause, Play } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { usePlayer } from "@/hooks/usePlayer"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { formatCount, formatTime } from "@/lib/format"
import { displayArtist, displayTitle } from "@/lib/song-display"
import { toast } from "@/lib/toast"
import type { Song } from "@/lib/types"

import { FavoriteButton } from "./favorite-button"
import { TrackArtwork } from "./track-artwork"

interface SongTableProps {
  songs: Song[]
  /** Index into `songs` of the song loaded in the player, if it is listed. */
  currentIndex: number | null
  isPlaying: boolean
  onPlay: (index: number) => void
  /** All-time plays per song id; a song missing from it shows no number. */
  playCounts: ReadonlyMap<string, number>
}

const CELL = "border-border border-b px-3 py-1.5 align-middle"
const HEAD =
  "border-border text-muted-foreground border-b px-3 py-2.5 text-left text-xs font-medium"

function Row({
  song,
  index,
  isCurrent,
  isPlaying,
  onPlay,
  playCount,
}: {
  song: Song
  index: number
  isCurrent: boolean
  isPlaying: boolean
  onPlay: (index: number) => void
  playCount: number | undefined
}) {
  // Tags (cover, duration) are read once the row is near the screen.
  const { ref, meta } = useTrackVisuals<HTMLTableRowElement>(
    song.id,
    true,
    song.modifiedTime
  )
  const { queueAdd } = usePlayer()
  const title = displayTitle(song, meta)
  const artist = displayArtist(song, meta)
  const album = song.album ?? meta?.album
  const playing = isCurrent && isPlaying
  const Icon = playing ? Pause : Play
  return (
    <tr
      ref={ref}
      data-current={isCurrent || undefined}
      // Tour: the same demo row as the list (song-list.tsx).
      data-tour-id={index === 7 ? "song-list-demo" : undefined}
      data-song-id={song.id}
      onClick={() => onPlay(index)}
      className="group/row hover:bg-muted data-[current]:bg-accent cursor-pointer transition-colors duration-150"
    >
      <td
        className={cn(
          CELL,
          "text-muted-foreground w-12 text-right tabular-nums",
          isCurrent && "text-primary"
        )}
      >
        {index + 1}
      </td>
      <th scope="row" className={cn(CELL, "text-left font-normal")}>
        <div className="flex min-w-0 items-center gap-3">
          {/* The row's one play control for keyboards and screen readers;
              a click anywhere on the row does the same. */}
          <button
            type="button"
            aria-label={playing ? `Pausar ${title}` : `Reproduzir ${title}`}
            onClick={(event) => {
              event.stopPropagation()
              onPlay(index)
            }}
            className="focus-visible:ring-ring/40 shrink-0 rounded-md focus-visible:ring-3 focus-visible:outline-none"
          >
            <TrackArtwork
              meta={meta}
              label={title}
              className="size-10"
              overlay={
                <span
                  className={cn(
                    "pointer-events-none absolute inset-0 items-center justify-center rounded-md bg-black/45 text-white",
                    isCurrent ? "flex" : "hidden group-hover/row:flex"
                  )}
                >
                  <Icon className="size-4 fill-current" />
                </span>
              }
            />
          </button>
          <div className="min-w-0">
            <div
              className={cn(
                "truncate text-sm font-medium",
                isCurrent ? "text-primary" : "text-foreground"
              )}
            >
              {title}
            </div>
            {artist ? (
              <div className="text-muted-foreground truncate text-xs">
                {artist}
              </div>
            ) : null}
          </div>
        </div>
      </th>
      <td className={cn(CELL, "text-muted-foreground text-sm")}>
        <div className="truncate">{album || null}</div>
      </td>
      <td
        className={cn(
          CELL,
          "text-muted-foreground text-right text-sm tabular-nums"
        )}
      >
        {playCount !== undefined ? formatCount(playCount) : null}
      </td>
      <td
        className={cn(
          CELL,
          "text-muted-foreground text-right text-sm tabular-nums"
        )}
      >
        {meta?.duration ? formatTime(meta.duration) : null}
      </td>
      <td className={cn(CELL, "text-right")}>
        <div className="flex items-center justify-end gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Adicionar ${title} à fila`}
            onClick={(event) => {
              event.stopPropagation()
              queueAdd(song.id)
              toast("Adicionada à fila", title)
            }}
            className="text-muted-foreground hover:text-foreground"
          >
            <ListPlus className="size-4" />
          </Button>
          <FavoriteButton songId={song.id} songTitle={title} size="sm" />
        </div>
      </td>
    </tr>
  )
}

const MemoRow = React.memo(Row)

/**
 * The library as a table, for wide screens: the row's number, the song, its
 * album, how often it was played, how long it is. A click on a row plays it.
 */
export function SongTable({
  songs,
  currentIndex,
  isPlaying,
  onPlay,
  playCounts,
}: SongTableProps) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0">
      <thead>
        <tr>
          <th scope="col" className={cn(HEAD, "w-12 text-right")}>
            #
          </th>
          <th scope="col" className={HEAD}>
            Título
          </th>
          <th scope="col" className={cn(HEAD, "w-[22%]")}>
            Álbum
          </th>
          <th scope="col" className={cn(HEAD, "w-32 text-right")}>
            Reproduções
          </th>
          <th scope="col" className={cn(HEAD, "w-24 text-right")}>
            Duração
          </th>
          <th scope="col" className={cn(HEAD, "w-24")}>
            <span className="sr-only">Ações</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {songs.map((song, index) => (
          <MemoRow
            key={song.id}
            song={song}
            index={index}
            isCurrent={currentIndex === index}
            isPlaying={isPlaying}
            onPlay={onPlay}
            playCount={playCounts.get(song.id)}
          />
        ))}
      </tbody>
    </table>
  )
}
