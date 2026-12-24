import * as React from "react"
import { ListPlus, Pause, Play } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { usePlayer } from "@/hooks/usePlayer"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { displayArtist, displayTitle } from "@/lib/song-display"
import { formatCount } from "@/lib/format"
import { toast } from "@/lib/toast"
import type { Song } from "@/lib/types"

import { FavoriteButton } from "./favorite-button"
import { MarqueeText } from "./marquee-text"
import { TrackArtwork } from "./track-artwork"

interface SongRowProps {
  song: Song
  index: number
  isCurrent: boolean
  isPlaying: boolean
  onPlay: (index: number) => void
  /** When set, shown as a numeric badge on the left (e.g. for top-10 lists). */
  rank?: number
  /**
   * When set, renders the play count in the subtitle line. By default
   * it's appended to the artist as `Artist · N reproduções` (home
   * top-10 style); set `hideArtist` to suppress the artist half and
   * show only the count (used on the artist page where the artist
   * name is already in the header).
   */
  playCount?: number
  /**
   * When true, never include the artist in the subtitle. Useful on
   * the artist page where every row would otherwise repeat the same
   * artist name already shown in the page heading.
   */
  hideArtist?: boolean
}

const SWIPE_THRESHOLD_PX = 70
const SWIPE_MAX_PX = 120

/**
 * One row in the library list. Tap to play, swipe right to add to queue.
 *
 * The row itself isn't a button: one real <button> stretched under it plays
 * the song, and the queue and heart buttons sit on top of it, so no control
 * is nested inside another (which screen readers flatten into one).
 *
 * Embedded tags (artwork + artist + tag-title) load lazily once the
 * row scrolls into view. The marquee animation only runs on the
 * currently-playing row to keep big lists calm.
 */
export function SongRow({
  song,
  index,
  isCurrent,
  isPlaying,
  onPlay,
  rank,
  playCount,
  hideArtist = false,
}: SongRowProps) {
  const { ref, meta } = useTrackVisuals<HTMLDivElement>(
    song.id,
    true,
    song.modifiedTime
  )
  const { queueAdd } = usePlayer()

  const Icon = isCurrent && isPlaying ? Pause : Play
  const title = displayTitle(song, meta)
  const artist = displayArtist(song, meta)

  const handleActivate = React.useCallback(() => {
    onPlay(index)
  }, [onPlay, index])

  // Swipe-right to enqueue. Pointer-based so it works for touch, mouse,
  // and trackpad alike. If the user drags past SWIPE_THRESHOLD_PX
  // horizontally we add the song to the queue and snap back. Vertical
  // movement cancels (so list scrolling wins).
  const startXRef = React.useRef<number | null>(null)
  const startYRef = React.useRef<number | null>(null)
  const swipingRef = React.useRef(false)
  const pointerIdRef = React.useRef<number | null>(null)
  // Set when a horizontal swipe commits; read (and cleared) by onClick.
  // `offset` can't be used for this: it is reset to 0 on pointerup and
  // React re-renders before the click fires, so the click saw 0 and
  // started the song the user had just queued.
  const didSwipeRef = React.useRef(false)
  const crossedRef = React.useRef(false)
  const [offset, setOffset] = React.useState(0)
  const [enqueueFlash, setEnqueueFlash] = React.useState(false)

  const onPointerDown = (event: React.PointerEvent) => {
    // Only the primary pointer (not a right-click etc.).
    if (event.pointerType === "mouse" && event.button !== 0) return
    // Nor a drag inside "Guardar em", which bubbles here through its portal.
    if (!event.currentTarget.contains(event.target as Node)) return
    startXRef.current = event.clientX
    startYRef.current = event.clientY
    swipingRef.current = false
    didSwipeRef.current = false
    pointerIdRef.current = event.pointerId
  }

  const onPointerMove = (event: React.PointerEvent) => {
    if (
      pointerIdRef.current !== event.pointerId ||
      startXRef.current === null ||
      startYRef.current === null
    )
      return
    const dx = event.clientX - startXRef.current
    const dy = event.clientY - startYRef.current
    if (!swipingRef.current) {
      // Commit to a horizontal swipe once movement is clearly sideways.
      if (dx > 10 && dx > Math.abs(dy) * 1.5) {
        swipingRef.current = true
        // Capture the pointer so we keep getting events even if it
        // leaves the row's hit-area mid-drag.
        ;(event.target as Element).setPointerCapture?.(event.pointerId)
      } else if (Math.abs(dy) > 10) {
        startXRef.current = null
        startYRef.current = null
        pointerIdRef.current = null
        return
      }
    }
    if (swipingRef.current && dx > 0) {
      const next = Math.min(dx, SWIPE_MAX_PX)
      // One tick of haptic feedback the moment the swipe would count.
      const crossed = next >= SWIPE_THRESHOLD_PX
      if (crossed && !crossedRef.current) navigator.vibrate?.(8)
      crossedRef.current = crossed
      setOffset(next)
    }
  }

  const onPointerEnd = () => {
    if (swipingRef.current) didSwipeRef.current = true
    crossedRef.current = false
    if (swipingRef.current && offset >= SWIPE_THRESHOLD_PX) {
      queueAdd(song.id)
      toast("Adicionada à fila", title)
      setEnqueueFlash(true)
      window.setTimeout(() => setEnqueueFlash(false), 700)
    }
    setOffset(0)
    swipingRef.current = false
    startXRef.current = null
    startYRef.current = null
    pointerIdRef.current = null
  }

  return (
    <div ref={ref} className="relative">
      {/* Background reveal during swipe */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-y-0 left-0 flex items-center justify-start rounded-md pl-4 transition-[opacity,background-color] duration-150",
          offset >= SWIPE_THRESHOLD_PX || enqueueFlash
            ? "bg-primary/20 text-primary"
            : "bg-primary/10 text-primary",
          offset > 8 || enqueueFlash ? "opacity-100" : "opacity-0"
        )}
      >
        <ListPlus
          className={cn(
            "size-5 transition-transform duration-150 ease-[var(--ease-out)]",
            offset >= SWIPE_THRESHOLD_PX && "scale-[1.15]"
          )}
        />
        <span className="ml-2 text-xs font-medium uppercase tracking-wider">
          {enqueueFlash ? "Adicionada" : "Fila"}
        </span>
      </div>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        data-current={isCurrent || undefined}
        style={{
          transform: offset > 0 ? `translateX(${offset}px)` : undefined,
          transition:
            offset > 0
              ? "none"
              : "transform 240ms var(--ease-out), background-color 150ms ease",
        }}
        className={cn(
          "group/row bg-background relative flex w-full touch-pan-y cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left",
          "hover:bg-muted has-[>button:first-child:active]:bg-accent transition-colors",
          "has-[>button:first-child:focus-visible]:ring-ring/40 has-[>button:first-child:focus-visible]:ring-3",
          "data-[current]:bg-accent",
          "min-h-14 md:min-h-12"
        )}
      >
        <button
          type="button"
          onClick={(event) => {
            // Treat as a tap only when no real swipe happened.
            if (didSwipeRef.current || offset > 4) {
              didSwipeRef.current = false
              event.preventDefault()
              return
            }
            handleActivate()
          }}
          aria-label={
            isCurrent && isPlaying ? `Pausar ${title}` : `Reproduzir ${title}`
          }
          className="absolute inset-0 rounded-md focus-visible:outline-none"
        />
        {rank !== undefined ? (
          <span
            aria-hidden
            className={cn(
              "font-heading w-6 shrink-0 text-center font-bold tabular-nums tracking-tight md:w-7",
              // The podium reads heavier than the rest of the chart.
              rank <= 3 ? "text-xl text-foreground" : "text-base text-muted-foreground",
              isCurrent && "text-primary"
            )}
          >
            {rank}
          </span>
        ) : null}
        <TrackArtwork
          meta={meta}
          label={title}
          className="pointer-events-none size-10 md:size-11"
          overlay={
            <span
              className={cn(
                "pointer-events-none absolute inset-0 bg-black/45 text-white hidden items-center justify-center rounded-md",
                "group-hover/row:flex group-data-[current]/row:flex"
              )}
            >
              <Icon className="size-4 fill-current" />
            </span>
          }
        />
        {/* Click-through: taps on the cover and text reach the play button. */}
        <div className="pointer-events-none min-w-0 flex-1">
          <MarqueeText
            enabled={isCurrent}
            className={cn(
              "text-sm font-medium",
              isCurrent ? "text-primary" : "text-foreground"
            )}
          >
            {title}
          </MarqueeText>
          {(() => {
            // Compose the subtitle from artist + play count. Home
            // top-10 wants both (`Artist · 12 reproduções`); the
            // library wants just the artist; the artist page wants
            // just the play count (hideArtist=true) because the
            // artist name already lives in the page heading.
            const showArtist = !hideArtist && artist
            const showCount = playCount !== undefined
            if (!showArtist && !showCount) return null
            const countLabel =
              showCount
                ? `${formatCount(playCount!)} ${
                    playCount === 1 ? "reprodução" : "reproduções"
                  }`
                : null
            return (
              // Plain text — not a link. Stops accidental taps on the
              // artist line from navigating to the artist page when
              // the user meant to play the song. Artist navigation is
              // still available from the player bar / fullscreen
              // player.
              // The artist gives way to the count: a long name truncates,
              // the number never does.
              <p className="text-muted-foreground flex min-w-0 text-xs">
                {showArtist ? <span className="truncate">{artist}</span> : null}
                {countLabel ? (
                  <span className="shrink-0 whitespace-pre tabular-nums">
                    {showArtist ? " · " : null}
                    {countLabel}
                  </span>
                ) : null}
              </p>
            )
          })()}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Adicionar à fila"
          onClick={(event) => {
            event.stopPropagation()
            queueAdd(song.id)
            toast("Adicionada à fila", title)
          }}
          className="text-muted-foreground hover:text-foreground touch-target touch-manipulation"
        >
          <ListPlus className="size-4" />
        </Button>
        <FavoriteButton songId={song.id} size="sm" />
      </div>
    </div>
  )
}
