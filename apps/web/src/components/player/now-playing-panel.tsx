import * as React from "react"
import { ListMusic, Maximize2, TriangleAlert } from "lucide-react"
import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { FavoriteButton } from "@/components/library/favorite-button"
import { SongArtwork } from "@/components/library/song-artwork"
import { TrackArtwork } from "@/components/library/track-artwork"
import { useArtworkTint } from "@/hooks/useArtworkTint"
import { useAutoLyrics } from "@/hooks/useAutoLyrics"
import { useLyrics } from "@/hooks/useLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { useSongLyrics } from "@/hooks/useSongLyrics"
import { useTrackMetadata } from "@/hooks/useTrackMetadata"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { artistHref } from "@/lib/artists"
import { upcomingSongIds } from "@/lib/jam"
import { displayArtist, displayTitle } from "@/lib/song-display"
import { linesToText, lyricsKind } from "@/lib/synced-lyrics"
import type { Song } from "@/lib/types"

import { DownloadButton } from "./download-button"
import { InstrumentalSegments } from "./instrumental-button"
import { KaraokeView } from "./karaoke-view"
import { lyricsSurfaceStyle } from "./lyrics-surface"

/** How many of the songs coming next are listed. */
const NEXT_COUNT = 3

interface NowPlayingPanelProps {
  /** Opens the full lyrics in the centre column. */
  onOpenLyrics: () => void
  /** Opens the whole queue, to reorder or remove. */
  onOpenQueue: () => void
}

function NextRow({ song, onPlay }: { song: Song; onPlay: () => void }) {
  const { ref, meta } = useTrackVisuals<HTMLLIElement>(
    song.id,
    true,
    song.modifiedTime
  )
  const title = displayTitle(song, meta)
  return (
    <li ref={ref} className="w-full">
      <button
        type="button"
        onClick={onPlay}
        aria-label={`Reproduzir ${title}`}
        className="hover:bg-muted focus-visible:ring-ring/40 flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-150 focus-visible:ring-3 focus-visible:outline-none"
      >
        <TrackArtwork meta={meta} label={title} className="size-10" />
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-sm font-medium">
            {title}
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            {displayArtist(song, meta) ?? ""}
          </span>
        </span>
      </button>
    </li>
  )
}

/** The words of the song, in its cover's colour: karaoke when they are timed. */
function Lyrics({
  song,
  title,
  tint,
  onOpen,
}: {
  song: Song
  title: string
  tint: string | null
  onOpen: () => void
}) {
  const cancioneiro = useLyrics(title)
  const approved = useSongLyrics(song.id)
  // With no words anywhere, what the machine heard, marked as uncorrected.
  const draft = useAutoLyrics(
    approved === null && !cancioneiro ? song.id : undefined
  )
  const synced =
    approved && lyricsKind(approved) === "synced" ? approved : draft
  const text = approved ? linesToText(approved) : cancioneiro
  if (!synced && !text) return null
  return (
    <section
      aria-label="Letra"
      className={cn(
        "flex min-h-40 flex-1 flex-col overflow-hidden rounded-2xl text-white",
        !tint && "bg-primary"
      )}
      style={lyricsSurfaceStyle(tint)}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3">
        <h3 className="text-sm font-semibold">Letra</h3>
        <button
          type="button"
          onClick={onOpen}
          aria-label="Abrir letra completa"
          data-tour-id="player-lyrics"
          className="flex size-8 items-center justify-center rounded-full bg-black/20 transition-[background-color,transform] duration-150 hover:bg-black/30 focus-visible:ring-3 focus-visible:ring-white/40 focus-visible:outline-none active:scale-[0.94]"
        >
          <Maximize2 className="size-3.5" />
        </button>
      </div>
      {draft ? (
        <p
          role="note"
          className="mx-4 mt-2 flex shrink-0 items-start gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-xs leading-snug"
        >
          <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>Letra por corrigir: pode ter palavras erradas.</span>
        </p>
      ) : null}
      {synced ? (
        <div className="min-h-0 flex-1">
          <KaraokeView key={song.id} lines={synced} active variant="compact" />
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className="block min-h-0 flex-1 overflow-hidden px-4 pt-2 pb-3 text-left [mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
        >
          <span className="font-heading block text-lg leading-tight font-bold tracking-tight whitespace-pre-line">
            {text!.trim()}
          </span>
        </button>
      )}
    </section>
  )
}

/**
 * The song that is playing, for the desktop's right rail: its cover, the
 * choice between voice and instrumental, its lyrics following along, and
 * what comes next. On a wide screen this takes the place of the full-screen
 * player, which covers the page to show the same things.
 */
export function NowPlayingPanel({
  onOpenLyrics,
  onOpenQueue,
}: NowPlayingPanelProps) {
  const {
    songs,
    currentIndex,
    userQueue,
    playbackList,
    playbackCursorId,
    skipTo,
  } = usePlayer()
  const song = currentIndex !== null ? songs[currentIndex] : undefined
  const meta = useTrackMetadata(song?.id, Boolean(song), song?.modifiedTime)
  const tint = useArtworkTint(meta?.thumbUrl ?? meta?.pictureUrl)

  const byId = React.useMemo(
    () => new Map(songs.map((item) => [item.id, item])),
    [songs]
  )
  // The person's own queue plays first, then the list the song came from.
  const next = React.useMemo(() => {
    const queued = userQueue.map((item, queueIndex) => ({
      key: item.key,
      song: byId.get(item.songId),
      queueIndex: queueIndex as number | undefined,
    }))
    const after = upcomingSongIds(
      {
        currentSongId: song?.id ?? null,
        userQueue,
        playbackList,
        playbackCursorId,
      },
      NEXT_COUNT
    ).map((id) => ({ key: id, song: byId.get(id), queueIndex: undefined }))
    return [...queued, ...after]
      .filter((item): item is typeof item & { song: Song } =>
        Boolean(item.song)
      )
      .slice(0, NEXT_COUNT)
  }, [userQueue, playbackList, playbackCursorId, song?.id, byId])

  if (!song) {
    return (
      <p className="text-muted-foreground px-2 py-10 text-center text-sm text-pretty">
        Toca uma música para a veres aqui.
      </p>
    )
  }

  const title = displayTitle(song, meta)
  const artist = displayArtist(song, meta)
  return (
    // Fits the rail's height without scrolling: the cover gives way on
    // short windows and the lyrics take whatever is left.
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="mx-auto aspect-square w-full max-w-[min(100%,32svh)] shrink-0">
        {meta?.pictureUrl ? (
          <img
            src={meta.pictureUrl}
            alt=""
            decoding="async"
            className="size-full rounded-2xl object-cover"
          />
        ) : (
          <SongArtwork
            className="size-full rounded-2xl"
            label={title}
            ringText={artist ?? undefined}
          />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-foreground line-clamp-2 text-xl leading-tight font-bold tracking-tight text-balance">
            {title}
          </h2>
          {artist ? (
            <Link
              to={artistHref(artist)}
              className="text-muted-foreground hover:text-foreground mt-0.5 block truncate text-sm hover:underline"
            >
              {artist}
            </Link>
          ) : null}
        </div>
        <DownloadButton key={song.id} song={song} />
        <FavoriteButton songId={song.id} size="md" />
      </div>

      {/* Renders nothing for a song with no instrumental. */}
      <div className="flex shrink-0 justify-center empty:hidden">
        <InstrumentalSegments
          songId={song.id}
          thumbId="rail-instrumental-thumb"
          tourId="player-instrumental"
        />
      </div>

      <Lyrics
        key={song.id}
        song={song}
        title={title}
        tint={tint}
        onOpen={onOpenLyrics}
      />

      {next.length > 0 ? (
        // On a short window the list gives way to the lyrics, whole songs
        // at a time (those that don't fit wrap into a hidden second
        // column), and goes on a very short one: the queue is in the bar.
        <section className="flex min-h-0 flex-col gap-1 [@media(max-height:860px)]:hidden">
          <div className="flex shrink-0 items-center justify-between gap-2 pl-2">
            <h3 className="text-muted-foreground text-xs font-medium">
              A seguir
            </h3>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenQueue}
              className="text-muted-foreground hover:text-foreground"
            >
              <ListMusic className="size-3.5" />
              Ver fila
            </Button>
          </div>
          <ul
            role="list"
            className="flex min-h-0 flex-col flex-wrap overflow-hidden"
          >
            {next.map((item) => (
              <NextRow
                key={item.key}
                song={item.song}
                onPlay={() => skipTo(item.song.id, item.queueIndex)}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
