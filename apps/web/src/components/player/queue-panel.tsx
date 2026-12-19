import * as React from "react"
import { GripVertical, X } from "lucide-react"
import {
  motion,
  Reorder,
  useDragControls,
  useMotionValue,
  useMotionValueEvent,
} from "framer-motion"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { TrackArtwork } from "@/components/library/track-artwork"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { toast } from "@/lib/toast"
import { usePlayer } from "@/hooks/usePlayer"
import { upcomingSongIds } from "@/lib/jam"
import { playbackCursorIndex } from "@/lib/playback-cursor"
import { displayArtist, displayTitle } from "@/lib/song-display"
import type { QueueItem, Song } from "@/lib/types"

interface QueuePanelProps {
  onClose?: () => void
  className?: string
}

/**
 * Up Next panel with two reorderable sections:
 *  - "Next in queue": user-injected items (drag, X to remove)
 *  - "Up next":       songs derived from the playback list (drag, X to drop)
 *
 * Drag is powered by framer-motion's Reorder.Group/Reorder.Item — the
 * entire row is the drag target. Each list passes Reorder a `values`
 * array of OBJECT references with a stable per-row identity (`key` for
 * the user queue, `id` for the upcoming derived list) so reordering
 * doesn't unmount items mid-drag.
 */
export function QueuePanel({ onClose, className }: QueuePanelProps) {
  const {
    songs,
    currentIndex,
    isPlaying,
    userQueue,
    playbackList,
    playbackCursorId,
    queueRemove,
    queueSet,
    queueClear,
    reorderUpcoming,
    removeFromUpcoming,
    skipTo,
  } = usePlayer()

  const songsById = React.useMemo(
    () => new Map(songs.map((song) => [song.id, song])),
    [songs]
  )
  const currentSong = currentIndex !== null ? songs[currentIndex] : undefined

  // Clearing or removing is one tap away from a mistake: both put back
  // the queue as it was from the toast.
  const clearWithUndo = () => {
    const before = userQueue
    queueClear()
    toast(
      before.length === 1
        ? "1 música removida da fila"
        : `${before.length} músicas removidas da fila`,
      undefined,
      { action: { label: "Desfazer", onClick: () => queueSet(before) } }
    )
  }
  // "A seguir na lista": put the upcoming order back as it was, unless
  // playback has moved on since (then the old order no longer fits).
  const removeUpcomingWithUndo = (songId: string) => {
    const cursorId = playbackCursorId
    const here = playbackCursorIndex(playbackList, cursorId)
    const before = here === -1 ? null : playbackList.slice(here + 1)
    const song = songsById.get(songId)
    removeFromUpcoming(songId)
    if (!before) return
    toast("Removida da lista", song ? displayTitle(song) : undefined, {
      action: {
        label: "Desfazer",
        onClick: () => {
          if (latestCursorRef.current !== cursorId) return
          reorderUpcoming(before)
        },
      },
    })
  }
  const latestCursorRef = React.useRef(playbackCursorId)
  React.useEffect(() => {
    latestCursorRef.current = playbackCursorId
  }, [playbackCursorId])

  const removeWithUndo = (index: number) => {
    const before = userQueue
    const song = songsById.get(before[index]?.songId ?? "")
    queueRemove(index)
    toast("Removida da fila", song ? displayTitle(song) : undefined, {
      action: { label: "Desfazer", onClick: () => queueSet(before) },
    })
  }

  // Render data for the "Up next" section: each visible upcoming song,
  // wrapped so it has a stable identity for Reorder.
  const upcomingItems = React.useMemo(
    () =>
      upcomingSongIds(
        {
          currentSongId:
            currentIndex !== null ? songs[currentIndex]?.id ?? null : null,
          userQueue,
          playbackList,
          playbackCursorId,
        },
        50
      ).map((id) => ({ id })),
    [playbackList, playbackCursorId, currentIndex, songs, userQueue]
  )

  const handleQueueReorder = (next: QueueItem[]) => {
    if (
      next.length === userQueue.length &&
      next.every((item, i) => item.key === userQueue[i]?.key)
    ) {
      return
    }
    queueSet(next)
  }

  const handleUpcomingReorder = (next: { id: string }[]) => {
    if (
      next.length === upcomingItems.length &&
      next.every((item, i) => item.id === upcomingItems[i]?.id)
    ) {
      return
    }
    reorderUpcoming(next.map((item) => item.id))
  }

  return (
    <div
      className={cn(
        "bg-background text-foreground flex h-full flex-col overflow-hidden",
        className
      )}
    >
      <header className="border-border flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-foreground text-base font-semibold tracking-tight">
          Fila
        </h2>
        <div className="flex items-center gap-1">
          {userQueue.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearWithUndo}
              className="text-muted-foreground hover:text-foreground"
            >
              Limpar
            </Button>
          ) : null}
          {onClose ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Fechar fila"
              onClick={onClose}
            >
              <X />
            </Button>
          ) : null}
        </div>
      </header>

      {currentSong ? (
        // Pinned: what's playing stays in view while the list scrolls.
        <section className="border-border border-b px-2 py-2">
          <h3 className="text-muted-foreground px-2 pb-1 text-xs font-medium">
            A tocar
          </h3>
          <NowPlayingRow song={currentSong} isPlaying={isPlaying} />
        </section>
      ) : null}

      <div className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-2">
        {userQueue.length === 0 && upcomingItems.length === 0 ? (
          <div className="text-muted-foreground flex h-full items-center justify-center px-6 py-10 text-center text-sm">
            Nada na fila. Desliza uma música para a direita ou toca no botão da
            fila numa linha para a adicionares.
          </div>
        ) : (
          <>
            {userQueue.length > 0 ? (
              <section>
                <h3 className="text-muted-foreground px-2 pb-1 pt-2 text-xs font-medium">
                  Adicionadas por ti
                </h3>
                <Reorder.Group
                  axis="y"
                  values={userQueue}
                  onReorder={handleQueueReorder}
                  className="flex flex-col"
                >
                  {userQueue.map((item, index) => (
                    <ReorderableRow
                      key={item.key}
                      value={item}
                      song={songsById.get(item.songId)}
                      addedBy={item.addedBy}
                      onPlay={() => skipTo(item.songId, index)}
                      onRemove={() => removeWithUndo(index)}
                    />
                  ))}
                </Reorder.Group>
              </section>
            ) : null}
            {upcomingItems.length > 0 ? (
              <section>
                <h3 className="text-muted-foreground px-2 pb-1 pt-2 text-xs font-medium">
                  A seguir na lista
                </h3>
                <Reorder.Group
                  axis="y"
                  values={upcomingItems}
                  onReorder={handleUpcomingReorder}
                  className="flex flex-col"
                >
                  {upcomingItems.map((item) => (
                    <ReorderableRow
                      key={item.id}
                      value={item}
                      song={songsById.get(item.id)}
                      onPlay={() => skipTo(item.id)}
                      onRemove={() => removeUpcomingWithUndo(item.id)}
                    />
                  ))}
                </Reorder.Group>
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

/** The song playing now, at the top of the queue: not draggable or removable. */
function NowPlayingRow({ song, isPlaying }: { song: Song; isPlaying: boolean }) {
  const { ref, meta } = useTrackVisuals<HTMLDivElement>(
    song.id,
    true,
    song.modifiedTime
  )
  return (
    <div ref={ref} className="flex min-w-0 items-center gap-3 rounded-md px-2 py-1.5">
      <span className="w-4 shrink-0" aria-hidden />
      <TrackArtwork meta={meta} label={displayTitle(song, meta)} className="size-10" />
      <div className="min-w-0 flex-1">
        <p className="text-primary truncate text-sm font-medium">
          {displayTitle(song, meta)}
        </p>
        <p className="text-muted-foreground truncate text-xs">
          {displayArtist(song, meta) ?? ""}
          {isPlaying ? null : displayArtist(song, meta) ? " · em pausa" : "Em pausa"}
        </p>
      </div>
    </div>
  )
}

interface ReorderableRowProps<V> {
  value: V
  song: Song | undefined
  /** Who queued it, when it was queued in a jam. */
  addedBy?: string
  onPlay: () => void
  onRemove: () => void
}

/**
 * One draggable row inside a Reorder.Group. The whole row is the drag
 * target — framer-motion routes short pointer events to onClick (play)
 * and longer drags to reorder. The trash button stops propagation so
 * removing never starts a drag.
 *
 * Generic over V so the same row works for both `QueueItem` (user
 * queue) and `{ id: string }` (upcoming list) without sharing a value
 * shape.
 */
const SWIPE_REMOVE_THRESHOLD = 80
const SWIPE_REMOVE_MAX = 140

function ReorderableRow<V>({ value, song, addedBy, onPlay, onRemove }: ReorderableRowProps<V>) {
  const { ref, meta } = useTrackVisuals<HTMLDivElement>(
    song?.id,
    true,
    song?.modifiedTime
  )
  const title = song ? displayTitle(song, meta) : "Indisponível"
  const artist = song ? displayArtist(song, meta) : undefined

  // Two coexisting gestures:
  //   - Reorder.Item handles Y reorder, but only when the drag starts
  //     from the grip handle (`dragListener={false}` + dragControls so
  //     the rest of the row stays free for vertical scrolling).
  //   - Inner motion.div handles X swipe-left to remove. CSS
  //     `touch-action: pan-y` lets the browser keep vertical pan
  //     (queue scroll) while JS claims horizontal pan.
  const dragControls = useDragControls()
  const x = useMotionValue(0)
  const [showRemoveBg, setShowRemoveBg] = React.useState(false)

  useMotionValueEvent(x, "change", (latest) => {
    setShowRemoveBg(latest <= -8)
  })

  return (
    <Reorder.Item
      value={value}
      drag="y"
      dragListener={false}
      dragControls={dragControls}
      whileDrag={{
        scale: 1.02,
        boxShadow: "0 8px 24px rgba(0,0,0,0.15)",
        zIndex: 10,
      }}
      dragElastic={0}
      dragMomentum={false}
      className="relative"
    >
      {/* Red destructive background reveal during swipe */}
      <div
        aria-hidden
        className={cn(
          "bg-destructive/10 text-destructive pointer-events-none absolute inset-0 flex items-center justify-end rounded-md pr-4 transition-opacity",
          showRemoveBg ? "opacity-100" : "opacity-0"
        )}
      >
        <X className="size-5" />
        <span className="ml-2 text-xs font-medium uppercase tracking-wider">
          Remover
        </span>
      </div>

      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -SWIPE_REMOVE_MAX, right: 0 }}
        dragElastic={{ left: 0.4, right: 0 }}
        dragMomentum={false}
        dragSnapToOrigin
        style={{ x, touchAction: "pan-y" }}
        onDragEnd={(_, info) => {
          if (info.offset.x <= -SWIPE_REMOVE_THRESHOLD) onRemove()
        }}
        className="bg-background hover:bg-muted/60 relative flex min-w-0 items-center gap-2 rounded-md px-2 py-2"
      >
        {/* Drag handle — only this element initiates Y reorder. */}
        <span
          aria-label="Arrastar para reordenar"
          onPointerDown={(event) => {
            event.stopPropagation()
            dragControls.start(event)
          }}
          className="text-muted-foreground touch-none cursor-grab shrink-0 active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </span>
        <div
          ref={ref}
          onClick={(event) => {
            if (Math.abs(x.get()) > 4) {
              event.preventDefault()
              return
            }
            onPlay()
          }}
          className="flex min-w-0 flex-1 items-center gap-3"
        >
          <TrackArtwork meta={meta} label={song ? title : undefined} className="size-10" />
          <div className="min-w-0 flex-1">
            <p className="text-foreground truncate text-sm font-medium">
              {title}
            </p>
            {artist ? (
              <p className="text-muted-foreground truncate text-xs">{artist}</p>
            ) : null}
            {addedBy ? (
              <p className="text-primary truncate text-[11px]">
                Adicionada por {addedBy}
              </p>
            ) : null}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Remover da fila"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
          className="text-muted-foreground hover:text-destructive shrink-0"
        >
          <X className="size-4" />
        </Button>
      </motion.div>
    </Reorder.Item>
  )
}
