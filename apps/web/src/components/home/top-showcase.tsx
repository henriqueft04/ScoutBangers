import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { ListPlus, Pause, Play } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { FavoriteButton } from "@/components/library/favorite-button"
import { SongArtwork } from "@/components/library/song-artwork"
import { SongRow } from "@/components/library/song-row"
import { usePlayer } from "@/hooks/usePlayer"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { formatCount, playsWord } from "@/lib/format"
import { displayArtist, displayTitle } from "@/lib/song-display"
import { toast } from "@/lib/toast"
import type { Song } from "@/lib/types"

export interface ShowcaseSong extends Song {
  playCount?: number
  rank?: number
}

interface TopShowcaseProps {
  /** In order; the first is featured. */
  songs: ShowcaseSong[]
  currentSongId: string | undefined
  isPlaying: boolean
  /** Index into `songs`. */
  onPlay: (index: number) => void
}

function plays(count: number | undefined): string | null {
  if (count === undefined) return null
  return `${formatCount(count)} ${playsWord(count)}`
}

/** The big cover: the full picture, since a thumbnail would blur at this size. */
function Cover({
  song,
  title,
  className,
}: {
  song: Song
  title: string
  className?: string
}) {
  const { ref, meta } = useTrackVisuals<HTMLDivElement>(
    song.id,
    true,
    song.modifiedTime
  )
  const src = meta?.pictureUrl ?? meta?.thumbUrl
  return (
    <div ref={ref} className={cn("overflow-hidden", className)}>
      {src ? (
        <img
          src={src}
          alt=""
          decoding="async"
          className="size-full object-cover"
        />
      ) : (
        <SongArtwork className="size-full rounded-none" label={title} />
      )}
    </div>
  )
}

function Featured({
  song,
  current,
  isPlaying,
  onPlay,
}: {
  song: ShowcaseSong
  current: boolean
  isPlaying: boolean
  onPlay: () => void
}) {
  const { queueAdd, toggle } = usePlayer()
  const title = displayTitle(song)
  const artist = displayArtist(song)
  const count = plays(song.playCount)
  const playing = current && isPlaying
  return (
    <article className="border-border bg-card flex min-w-0 gap-6 rounded-2xl border p-6">
      <Cover
        song={song}
        title={title}
        className="aspect-square w-52 shrink-0 self-start rounded-xl"
      />
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          {song.rank !== undefined ? (
            <span
              aria-hidden
              className="font-heading text-primary text-6xl leading-[0.9] font-bold tabular-nums"
            >
              {song.rank}
            </span>
          ) : null}
          <h3 className="font-heading text-foreground line-clamp-2 text-[1.75rem] leading-[1.1] font-bold tracking-tight text-balance">
            {title}
          </h3>
          <p className="text-muted-foreground truncate text-sm">
            {[artist, count].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="lg"
            onClick={current ? toggle : onPlay}
            className="mr-1 rounded-full px-5 transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.97]"
          >
            {playing ? (
              <Pause className="size-4 fill-current" />
            ) : (
              <Play className="size-4 fill-current" />
            )}
            {playing ? "Pausar" : "Ouvir"}
          </Button>
          <FavoriteButton songId={song.id} songTitle={title} size="md" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Adicionar ${title} à fila`}
            onClick={() => {
              queueAdd(song.id)
              toast("Adicionada à fila", title)
            }}
            className="text-muted-foreground hover:text-foreground"
          >
            <ListPlus className="size-5" />
          </Button>
        </div>
      </div>
    </article>
  )
}

function Tile({
  song,
  current,
  isPlaying,
  onPlay,
}: {
  song: ShowcaseSong
  current: boolean
  isPlaying: boolean
  onPlay: () => void
}) {
  const { toggle } = usePlayer()
  const title = displayTitle(song)
  const artist = displayArtist(song)
  const count = plays(song.playCount)
  const playing = current && isPlaying
  const Icon = playing ? Pause : Play
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={current ? toggle : onPlay}
        aria-label={playing ? `Pausar ${title}` : `Reproduzir ${title}`}
        className="group/tile focus-visible:ring-ring/40 flex w-full flex-col gap-2.5 rounded-xl text-left transition-transform duration-150 ease-[var(--ease-out)] focus-visible:ring-3 focus-visible:outline-none active:scale-[0.98]"
      >
        <span className="relative block">
          <Cover
            song={song}
            title={title}
            className="aspect-square w-full rounded-xl"
          />
          {song.rank !== undefined ? (
            <span
              aria-hidden
              className="bg-background text-foreground absolute top-2.5 left-2.5 flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm font-semibold tabular-nums"
            >
              {song.rank}
            </span>
          ) : null}
          <span
            aria-hidden
            className={cn(
              "bg-primary text-primary-foreground absolute right-2.5 bottom-2.5 flex size-10 items-center justify-center rounded-full shadow-md transition-opacity duration-150",
              current
                ? "opacity-100"
                : "opacity-0 group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
            )}
          >
            <Icon className="size-4 fill-current" />
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            className={cn(
              "truncate text-sm font-medium",
              current ? "text-primary" : "text-foreground"
            )}
          >
            {title}
          </span>
          <span className="text-muted-foreground truncate text-xs">
            {[artist, count].filter(Boolean).join(" · ")}
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * The home chart on a wide screen: the first song featured, the next four
 * as a list beside it, five more as cover tiles, and any beyond the tenth
 * as two columns of rows.
 */
export function TopShowcase({
  songs,
  currentSongId,
  isPlaying,
  onPlay,
}: TopShowcaseProps) {
  const reduceMotion = useReducedMotion()
  const first = songs[0]
  if (!first) return null
  const beside = songs.slice(1, 5)
  const tiles = songs.slice(5, 10)
  const rest = songs.slice(10)
  const songRow = (song: ShowcaseSong, index: number) => (
      <SongRow
        song={song}
        index={index}
        rank={song.rank}
        playCount={song.playCount}
        isCurrent={song.id === currentSongId}
        isPlaying={isPlaying}
        onPlay={onPlay}
      />
  )
  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-2 items-stretch gap-8">
        <Featured
          song={first}
          current={first.id === currentSongId}
          isPlaying={isPlaying}
          onPlay={() => onPlay(0)}
        />
        <ol role="list" className="flex flex-col justify-between">
          {beside.map((song, i) => (
            <li key={song.id}>{songRow(song, i + 1)}</li>
          ))}
        </ol>
      </div>
      {tiles.length > 0 ? (
        <ol role="list" className="grid grid-cols-5 gap-5">
          {tiles.map((song, i) => (
            <Tile
              key={song.id}
              song={song}
              current={song.id === currentSongId}
              isPlaying={isPlaying}
              onPlay={() => onPlay(i + 5)}
            />
          ))}
        </ol>
      ) : null}
      {/* "Mostrar mais" and "Mostrar menos": the rows open and close as
          they do in the phone list, instead of jumping the page. The gap
          above is theirs, so the closed list leaves none behind. */}
      <ol role="list" className="-mt-8 grid grid-cols-2 gap-x-8">
        <AnimatePresence initial={false}>
          {rest.map((song, i) => (
            <motion.li
              key={song.id}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{
                duration: reduceMotion ? 0 : 0.25,
                ease: [0.23, 1, 0.32, 1],
              }}
              className="overflow-hidden"
            >
              <div className={i < 2 ? "pt-8" : "pt-px"}>
                {songRow(song, i + 10)}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </div>
  )
}
