import * as React from "react"
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "framer-motion"
import {
  Check,
  ChevronDown,
  FileText,
  ImageUp,
  Loader2,
  PlusCircle,
  Share2,
} from "lucide-react"
import { useNavigate } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { AddToPlaylistDialog } from "@/components/library/add-to-playlist-dialog"
import { FavoriteButton } from "@/components/library/favorite-button"
import { MarqueeText } from "@/components/library/marquee-text"
import { SongArtwork } from "@/components/library/song-artwork"
import { sceneTint } from "@/lib/cover-scene"
import { useArtworkTint } from "@/hooks/useArtworkTint"
import { useAuth } from "@/hooks/useAuth"
import { useChords, useLyrics } from "@/hooks/useLyrics"
import { useSongLyrics } from "@/hooks/useSongLyrics"
import { writeChordsPreference } from "@/lib/lyrics"
import { useShareLink } from "@/hooks/useShareLink"
import { useTrackMetadata } from "@/hooks/useTrackMetadata"
import { useConnect } from "@/hooks/useConnect"
import { useJam } from "@/hooks/useJam"
import { usePlayer } from "@/hooks/usePlayer"
import { artistHref } from "@/lib/artists"
import { canShareImage, shareImage } from "@/lib/share"
import { displayArtist, displayTitle } from "@/lib/song-display"
import { linesToText } from "@/lib/synced-lyrics"

import { BottomSheet } from "./bottom-sheet"
import { DeviceButton } from "./device-button"
import { DownloadButton } from "./download-button"
import { JamButton } from "./jam-button"
import { OneTimeHint } from "@/components/common/one-time-hint"

import { JamStatus } from "./jam-status"
import { LyricsCard } from "./lyrics-card"
import { LyricsPanel } from "./lyrics-panel"
import { MainControls } from "./main-controls"
import { PlaybackErrorBanner } from "./playback-error-banner"
import { ProgressBar } from "./progress-bar"
import { QueuePanel } from "./queue-panel"
import { QueueToggleButton } from "./queue-toggle-button"
import { VolumeControl } from "./volume-control"

interface FullscreenPlayerProps {
  open: boolean
  onClose: () => void
  /**
   * When the sheet opens, auto-expand one of the inner panels. Used by the
   * desktop player-bar's queue/lyrics buttons so a single click jumps
   * straight to that view.
   */
  initialPanel?: "queue" | "lyrics" | null
}

/**
 * Spotify-style expanded "now playing" sheet. Slides up from the bottom and
 * covers the whole viewport with large artwork + full controls. Closes via
 * the chevron, the Escape key, or the OS back button (we push a history
 * entry on open so `popstate` collapses the sheet first).
 */
export function FullscreenPlayer({ open, onClose, initialPanel = null }: FullscreenPlayerProps) {
  const { songs, currentIndex, next, prev } = usePlayer()
  const { outputElsewhere } = useConnect()
  const jam = useJam()
  // On a phone the hardware buttons set this device's volume; the
  // slider only earns its row when it reaches another device.
  const remoteVolume = outputElsewhere || jam.status !== "idle"
  const navigate = useNavigate()
  const song = currentIndex !== null ? songs[currentIndex] : undefined
  const meta = useTrackMetadata(song?.id, Boolean(song), song?.modifiedTime)
  const { copied, share } = useShareLink()
  const [storyBusy, setStoryBusy] = React.useState(false)
  const [queueOpenRaw, setQueueOpenRaw] = React.useState(false)
  const [lyricsOpenRaw, setLyricsOpenRaw] = React.useState(false)
  // Live vertical offset while the user swipes the sheet down. A motion
  // value, not state: the drag writes the transform directly instead of
  // re-rendering the whole player every frame.
  const dragY = useMotionValue(0)
  // Horizontal swipe on the sheet changes track: the artwork follows the
  // finger, tilts a touch, and is thrown off-screen on commit while the
  // next cover slides in from the other side.
  const artX = useMotionValue(0)
  const artRotate = useTransform(artX, [-240, 0, 240], [-5, 0, 5])
  const artOpacity = useTransform(artX, [-260, 0, 260], [0.4, 1, 0.4])
  const axis = React.useRef<"x" | "y" | null>(null)
  // The cover's colour washes down the top of the sheet; the posters are
  // vivid and a flat background wasted them. Thumb first: it's small.
  const tint = useArtworkTint(meta?.thumbUrl ?? meta?.pictureUrl)
  // Songs with a generated cover wash the sheet in the cover's own tone.
  const wash = tint
    ? `rgb(${tint})`
    : song && !meta?.pictureUrl
      ? sceneTint(displayTitle(song, meta))
      : null
  const cancioneiro = useLyrics(song ? displayTitle(song, meta) : undefined)
  // A version approved here (lib/song-lyrics.ts) comes before the Cancioneiro's.
  // Only while the sheet is open: the lyrics card is all that needs it.
  const approved = useSongLyrics(open ? song?.id : undefined)
  const lyrics = approved ? linesToText(approved) : cancioneiro
  // The Cancioneiro's chord sheet carries its own words, so it stays on offer
  // when a version approved here replaces the plain text.
  const chords = useChords(song ? displayTitle(song, meta) : undefined)
  // The sheet scrolls (player on top, lyrics card below). Pull-to-close
  // and wheel-to-close only act from the top, so they never fight a scroll.
  const scrollerRef = React.useRef<HTMLDivElement>(null)
  const atTop = React.useCallback(
    () => (scrollerRef.current?.scrollTop ?? 0) <= 0,
    []
  )

  // When the sheet opens with an `initialPanel` request, mirror it onto
  // the local raw state. Only fires on the open transition so the user
  // can still close the panel without it snapping back.
  const wasOpenRef = React.useRef(open)
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setQueueOpenRaw(initialPanel === "queue")
      setLyricsOpenRaw(initialPanel === "lyrics")
    }
    wasOpenRef.current = open
  }, [open, initialPanel])

  /**
   * Navigate from inside the fullscreen sheet to a route. Pops our
   * `{fullscreen: true}` history marker FIRST (so the existing
   * popstate handler also tears the sheet down), then pushes the
   * destination once the pop has completed. Without this the sheet
   * stays as a hidden middle entry in history and the user has to
   * press back twice to get to where they were.
   *
   * The replace-via-react-router approach doesn't work here: by the
   * time react-router sees `navigate(..., { replace: true })`, our
   * marker isn't necessarily the entry it ends up rewriting (and
   * the effect cleanup can't see the marker anymore either).
   */
  const handleInternalNavigate = React.useCallback(
    (to: string) => {
      const state = window.history.state
      const hasFullscreenMarker =
        state &&
        typeof state === "object" &&
        (state as { fullscreen?: boolean }).fullscreen === true

      // If we're already at the destination URL (e.g. user is on
      // /artist/foo, opens fullscreen, clicks the same artist),
      // pushing it again would create a duplicate entry — same URL,
      // requires two back-presses to actually leave the page.
      const currentPath = window.location.pathname + window.location.search
      const sameDestination = currentPath === to

      if (!hasFullscreenMarker) {
        onClose()
        if (!sameDestination) navigate(to)
        return
      }

      // Pop our fullscreen marker. The existing popstate listener
      // tears the sheet down; if we're going somewhere new we then
      // push the destination on top of the now-clean stack. If the
      // destination is where we already were, popping the marker is
      // all we needed — we're already there.
      const onPop = () => {
        window.removeEventListener("popstate", onPop)
        if (!sameDestination) navigate(to)
      }
      window.addEventListener("popstate", onPop)
      window.history.back()
    },
    [navigate, onClose]
  )

  // Derive queueOpen / lyricsOpen from `open` so they auto-reset
  // whenever the fullscreen sheet itself is closed — no effect
  // needed, no stale state on re-open.
  const queueOpen = open && queueOpenRaw
  const lyricsOpen = open && lyricsOpenRaw
  const setQueueOpen = React.useCallback(
    (next: React.SetStateAction<boolean>) => {
      setQueueOpenRaw((prev) => {
        const value = typeof next === "function" ? next(prev) : next
        if (value) setLyricsOpenRaw(false)
        return value
      })
    },
    []
  )
  const setLyricsOpen = React.useCallback(
    (next: React.SetStateAction<boolean>) => {
      setLyricsOpenRaw((prev) => {
        const value = typeof next === "function" ? next(prev) : next
        if (value) setQueueOpenRaw(false)
        return value
      })
    },
    []
  )

  // OS back button while the queue panel is open should close just the
  // queue, not the fullscreen sheet. Push a marker on open and listen
  // for popstate; ignore the navigation when state.queue is set.
  React.useEffect(() => {
    if (!open || !queueOpen) return
    const marker = { fullscreen: true, queue: true }
    window.history.pushState(marker, "")
    const onPop = (event: PopStateEvent) => {
      // Only close the queue if the new state is no longer the queue
      // marker. Without this guard the fullscreen popstate listener
      // would also fire and tear the whole sheet down.
      const state = event.state as { queue?: boolean } | null
      if (state?.queue) return
      setQueueOpen(false)
    }
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      if (
        typeof window.history.state === "object" &&
        window.history.state !== null &&
        (window.history.state as { queue?: boolean }).queue
      ) {
        window.history.back()
      }
    }
  }, [open, queueOpen, setQueueOpen])

  // Same back-button bookkeeping for the lyrics panel.
  React.useEffect(() => {
    if (!open || !lyricsOpen) return
    const marker = { fullscreen: true, lyrics: true }
    window.history.pushState(marker, "")
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { lyrics?: boolean } | null
      if (state?.lyrics) return
      setLyricsOpen(false)
    }
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      if (
        typeof window.history.state === "object" &&
        window.history.state !== null &&
        (window.history.state as { lyrics?: boolean }).lyrics
      ) {
        window.history.back()
      }
    }
  }, [open, lyricsOpen, setLyricsOpen])

  const handleShare = React.useCallback(async () => {
    if (!song) return
    const url = `${window.location.origin}/?song=${song.id}`
    await share(displayTitle(song, null), url)
  }, [song, share])

  const handleShareStory = React.useCallback(async () => {
    if (!song || storyBusy) return
    setStoryBusy(true)
    try {
      const url = `${window.location.origin}/?song=${song.id}`
      // Lazy-loaded so the qrcode bundle stays out of the initial payload.
      const { renderStoryCard } = await import("@/lib/story-card")
      const blob = await renderStoryCard({
        title: displayTitle(song, meta),
        artist: displayArtist(song, meta),
        artUrl: meta?.pictureUrl,
        url,
      })
      await shareImage(displayTitle(song, meta), blob, `${song.id}.png`)
    } catch {
      // Rendering or sharing failed — fall back to the link share.
      await handleShare()
    } finally {
      setStoryBusy(false)
    }
  }, [song, meta, storyBusy, handleShare])

  // Escape closes the top layer first: an open queue / lyrics sheet,
  // then the player itself.
  React.useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (queueOpen) setQueueOpen(false)
      else if (lyricsOpen) setLyricsOpen(false)
      else onClose()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [open, onClose, queueOpen, lyricsOpen, setQueueOpen, setLyricsOpen])

  // Push a history entry while open, so the OS/browser back button collapses
  // the sheet rather than navigating away. We pop it on close.
  React.useEffect(() => {
    if (!open) return
    const marker = { fullscreen: true }
    window.history.pushState(marker, "")
    const onPop = (event: PopStateEvent) => {
      // If the new state still belongs to the fullscreen sheet (e.g.
      // we just dropped from the deeper queue marker), stay open.
      const state = event.state as { fullscreen?: boolean } | null
      if (state?.fullscreen) return
      onClose()
    }
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      if (
        typeof window.history.state === "object" &&
        window.history.state !== null &&
        (window.history.state as { fullscreen?: boolean }).fullscreen
      ) {
        window.history.back()
      }
    }
  }, [open, onClose])

  // Lock body scroll while open.
  React.useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  // Reset any leftover drag offset whenever the sheet (re)opens.
  React.useEffect(() => {
    if (open) dragY.set(0)
  }, [open, dragY])

  // Swipe-down to dismiss (touch). Follows the finger downward only and
  // springs back if the pull wasn't meant: dismiss past ~110px *or* on a
  // quick flick (velocity), so a short confident swipe is enough.
  // Gestures that start on an interactive control are ignored so taps and
  // the progress/volume sliders keep working.
  const touchStart = React.useRef<{ x: number; y: number; t: number } | null>(null)
  // Whether the gesture began with the sheet scrolled to the top. Only then
  // can it pull the sheet down: a swipe that scrolls back up to the top
  // mid-gesture is a scroll, and counting it as a pull jumped the sheet
  // down and left a gap above it.
  const startedAtTop = React.useRef(false)
  const lastMove = React.useRef<{ x: number; y: number; t: number } | null>(null)
  const DISMISS_DISTANCE = 110
  const DISMISS_VELOCITY = 0.5 // px per ms
  const SWIPE_TRACK_DISTANCE = 80
  const WHEEL_GESTURE_GAP_MS = 400

  const handleTouchStart = React.useCallback((event: React.TouchEvent) => {
    const target = event.target as HTMLElement
    // Ignore gestures that belong to something else: controls; sliders
    // (seek, volume), which own drags anywhere on their track, not just on
    // the thumb; the lyrics card, which only scrolls; and the queue /
    // lyrics sheets, whose touches bubble up here through the React tree
    // (queue rows swipe sideways themselves).
    if (
      target.closest(
        "button, a, input, [role='slider'], [data-slot='slider'], [data-lyrics-card]"
      ) ||
      target.closest("[role='dialog']") !== event.currentTarget
    ) {
      touchStart.current = null
      return
    }
    const touch = event.touches[0]
    if (!touch) return
    touchStart.current = { x: touch.clientX, y: touch.clientY, t: event.timeStamp }
    lastMove.current = touchStart.current
    startedAtTop.current = atTop()
    axis.current = null
  }, [atTop])

  const handleTouchMove = React.useCallback(
    (event: React.TouchEvent) => {
      const start = touchStart.current
      const touch = event.touches[0]
      if (!start || !touch) return
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      // Lock to one axis once the gesture clearly picks a direction, so a
      // slightly diagonal swipe doesn't do both.
      if (!axis.current) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        axis.current = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
      }
      if (axis.current === "y") {
        // Scrolled down: this vertical gesture is a scroll, not a pull.
        dragY.set(startedAtTop.current && atTop() ? Math.max(0, dy) : 0)
      } else artX.set(dx)
      lastMove.current = { x: touch.clientX, y: touch.clientY, t: event.timeStamp }
    },
    [dragY, artX, atTop]
  )

  const handleTouchEnd = React.useCallback(
    (event: React.TouchEvent) => {
      const start = touchStart.current
      const last = lastMove.current
      touchStart.current = null
      if (!start || !last) return

      if (axis.current === "x") {
        const dx = artX.get()
        const vx = (last.x - start.x) / Math.max(1, event.timeStamp - start.t)
        const commit =
          songs.length > 0 &&
          (Math.abs(dx) > SWIPE_TRACK_DISTANCE ||
            (Math.abs(dx) > 24 && Math.abs(vx) > DISMISS_VELOCITY))
        if (!commit) {
          animate(artX, 0, { type: "spring", stiffness: 500, damping: 38 })
          return
        }
        const dir = dx < 0 ? -1 : 1 // left = next, right = previous
        navigator.vibrate?.(8)
        const width = typeof window !== "undefined" ? window.innerWidth : 400
        void animate(artX, dir * width, { duration: 0.18, ease: [0.4, 0, 1, 1] }).then(() => {
          if (dir < 0) next()
          else prev()
          artX.set(-dir * width * 0.5)
          animate(artX, 0, { type: "spring", stiffness: 420, damping: 36 })
        })
        return
      }

      const distance = dragY.get()
      // Velocity over the whole gesture; a flick is short and fast.
      const velocity = (last.y - start.y) / Math.max(1, event.timeStamp - start.t)
      if (distance > DISMISS_DISTANCE || (distance > 24 && velocity > DISMISS_VELOCITY)) {
        onClose()
        return
      }
      animate(dragY, 0, { type: "spring", stiffness: 500, damping: 40 })
    },
    [dragY, artX, songs.length, next, prev, onClose]
  )

  // The browser can take a touch over (its own scroll, a system gesture)
  // and cancel it without a touchend: settle back instead of leaving the
  // sheet wherever the finger was.
  const handleTouchCancel = React.useCallback(() => {
    touchStart.current = null
    axis.current = null
    animate(dragY, 0, { type: "spring", stiffness: 500, damping: 40 })
    animate(artX, 0, { type: "spring", stiffness: 500, damping: 38 })
  }, [dragY, artX])

  // Wheel / trackpad: scrolling up past the top closes, the same motion
  // as pulling the sheet down. Deltas are summed per gesture (trackpad
  // momentum emits 30+ events in one flick). A gesture only counts if it
  // starts at the top after the sheet has been still for a moment, so
  // scrolling back up from the lyrics (momentum, or a run of wheel
  // notches) stops at the top instead of closing the player.
  const lastScrollAt = React.useRef(0)
  const wheelGesture = React.useRef({ total: 0, last: 0, armed: false })
  const handleWheel = React.useCallback(
    (event: React.WheelEvent) => {
      const g = wheelGesture.current
      if (event.timeStamp - g.last > WHEEL_GESTURE_GAP_MS) {
        g.total = 0
        g.armed =
          atTop() && event.timeStamp - lastScrollAt.current > WHEEL_GESTURE_GAP_MS
      }
      g.last = event.timeStamp
      if (!g.armed || !atTop()) {
        g.armed = false
        return
      }
      g.total -= event.deltaY
      if (g.total > 140) {
        g.total = 0
        onClose()
      }
    },
    [onClose, atTop]
  )

  const title = song ? displayTitle(song, meta) : "Nada a tocar"
  const artist = song ? displayArtist(song, meta) : undefined

  return (
    <AnimatePresence>
    {open ? (
    <motion.div
      key="fullscreen-player"
      role="dialog"
      aria-modal="true"
      aria-label="A reproduzir agora"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onWheel={handleWheel}
      className="bg-background fixed inset-0 z-40 flex flex-col shadow-[0_-12px_40px_-12px_rgb(0_0_0/0.35)]"
      // Outer y = enter/exit travel; inner dragY = the finger. Kept
      // separate so a dismiss continues from wherever the drag let go.
      style={
        wash
          ? {
              backgroundImage: `linear-gradient(to bottom, color-mix(in srgb, ${wash} 38%, transparent) 0%, color-mix(in srgb, ${wash} 12%, transparent) 45%, transparent 75%)`,
            }
          : undefined
      }
      initial={{ y: "100%" }}
      animate={{ y: 0, transition: { duration: 0.4, ease: [0.32, 0.72, 0, 1] } }}
      exit={{ y: "100%", transition: { duration: 0.28, ease: [0.23, 1, 0.32, 1] } }}
    >
    <motion.div
      ref={scrollerRef}
      onScroll={(event) => {
        lastScrollAt.current = event.timeStamp
      }}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
      style={{ y: dragY }}
    >
      <header
        className="flex shrink-0 items-center justify-between px-3 py-3 md:px-6"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Recolher leitor"
          onClick={onClose}
          data-tour-id="fullscreen-close"
          className="touch-manipulation"
        >
          <ChevronDown />
        </Button>
        <JamStatus />
        {song ? (
          <div className="flex items-center gap-1">
            <DownloadButton key={song.id} song={song} showLabel />
          </div>
        ) : (
          <span className="size-10" aria-hidden />
        )}
      </header>

      <PlaybackErrorBanner />
      {song ? (
        <OneTimeHint
          id="fullscreen-gestures"
          touchOnly
          className="mx-6 mb-2 bg-white/10 text-current/80"
        >
          Desliza a capa para os lados para mudar de música, ou o ecrã para
          baixo para fechar.
        </OneTimeHint>
      ) : null}

      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-4 md:gap-8 md:pb-8",
          // Leave the top of the lyrics card peeking above the fold.
          lyrics && "min-h-[calc(100dvh-9rem)]"
        )}
      >
        <motion.div
          className="aspect-square w-full max-w-sm"
          style={{ x: artX, rotate: artRotate, opacity: artOpacity }}
        >
          {meta?.pictureUrl ? (
            <img
              src={meta.pictureUrl}
              alt=""
              decoding="async"
              className="size-full rounded-2xl object-cover shadow-lg"
            />
          ) : (
            <SongArtwork
              className="size-full rounded-2xl shadow-lg"
              label={song ? title : undefined}
              ringText={song ? artist : undefined}
            />
          )}
        </motion.div>

        <div className="flex w-full max-w-sm items-center gap-2 md:gap-3">
          <div className="min-w-0 flex-1 text-center">
            <h2 className="text-foreground text-xl font-semibold tracking-tight md:text-2xl">
              <MarqueeText className="w-full text-center">{title}</MarqueeText>
            </h2>
            {artist ? (
              <button
                type="button"
                onClick={() => handleInternalNavigate(artistHref(artist))}
                className="text-muted-foreground hover:text-foreground mt-1 inline-block max-w-full truncate text-sm hover:underline"
              >
                {artist}
              </button>
            ) : (
              song && (
                <span className="text-muted-foreground mt-1 block text-sm" />
              )
            )}
          </div>
          {song ? (
            <span data-tour-id="player-favorite" className="inline-flex">
              <FavoriteButton
                songId={song.id}
                size="lg"
                stopPropagation={false}
              />
            </span>
          ) : null}
        </div>

        <div className="flex w-full max-w-sm flex-col gap-4">
          <ProgressBar />
          <div data-tour-id="fullscreen-controls-wrap">
            <MainControls size="lg" />
          </div>
          {/* Mobile volume, only when playing on another device or in a
              jam: it's then the only way to set that device's level. */}
          {song && remoteVolume ? (
            <VolumeControl
              className="px-1 md:hidden"
              sliderClassName="w-auto min-w-0 flex-1"
            />
          ) : null}
          {/* Mobile actions row, each icon named underneath:
              share | device | jam | story | playlist | lyrics | queue */}
          {song ? (
            <div className="flex items-start px-1 md:hidden">
              <LabeledAction label="Partilhar">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Partilhar música"
                  onClick={handleShare}
                  data-tour-id="player-share"
                  className="touch-manipulation size-11"
                >
                  {copied ? (
                    <Check className="size-5" />
                  ) : (
                    <Share2 className="size-5" />
                  )}
                </Button>
              </LabeledAction>
              <LabeledAction label="Ouvir em">
                <DeviceButton className="touch-manipulation size-11" />
              </LabeledAction>
              <LabeledAction label="Jam">
                <JamButton className="touch-manipulation size-11" />
              </LabeledAction>
              {canShareImage() ? (
                <LabeledAction label="Stories">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Partilhar nas stories"
                    onClick={handleShareStory}
                    disabled={storyBusy}
                    className="touch-manipulation size-11"
                  >
                    {storyBusy ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <ImageUp className="size-5" />
                    )}
                  </Button>
                </LabeledAction>
              ) : null}
              <LabeledAction label="Playlist">
                <AddToPlaylistButton
                  songId={song.id}
                  className="touch-manipulation size-11"
                />
              </LabeledAction>
              <LabeledAction label="Letra">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={lyricsOpen ? "Fechar letra" : "Abrir letra"}
                  aria-pressed={lyricsOpen}
                  onClick={() => setLyricsOpen((v) => !v)}
                  data-tour-id="player-lyrics"
                  className={cn(
                    "touch-manipulation size-11",
                    lyricsOpen && "text-primary"
                  )}
                >
                  <FileText className="size-5" />
                </Button>
              </LabeledAction>
              <LabeledAction label="Fila">
                <span data-tour-id="player-queue" className="inline-flex">
                  <QueueToggleButton
                    open={queueOpen}
                    onClick={() => setQueueOpen((v) => !v)}
                    sizeClass="size-11"
                  />
                </span>
              </LabeledAction>
            </div>
          ) : null}
          {/* Desktop: share | device | jam | playlist, the volume slider in the middle, lyrics | queue */}
          {song ? (
            <div className="mt-2 hidden items-center gap-1 md:flex">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Partilhar música"
                onClick={handleShare}
                data-tour-id="player-share"
                className="touch-manipulation size-10"
              >
                {copied ? <Check className="size-5" /> : <Share2 className="size-5" />}
              </Button>
              <DeviceButton className="touch-manipulation size-10" />
              <JamButton className="touch-manipulation size-10" />
              <AddToPlaylistButton
                songId={song.id}
                className="touch-manipulation size-10"
              />
              <VolumeControl
                className="mx-2 min-w-0 flex-1"
                sliderClassName="w-auto min-w-0 flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={lyricsOpen ? "Fechar letra" : "Abrir letra"}
                aria-pressed={lyricsOpen}
                onClick={() => setLyricsOpen((v) => !v)}
                data-tour-id="player-lyrics"
                className={cn("size-10", lyricsOpen && "text-primary")}
              >
                <FileText className="size-5" />
              </Button>
              <span data-tour-id="player-queue" className="inline-flex">
                <QueueToggleButton
                  open={queueOpen}
                  onClick={() => setQueueOpen((v) => !v)}
                  sizeClass="size-10"
                />
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {lyrics ? (
        <div className="flex shrink-0 justify-center px-6 pb-8">
          <LyricsCard
            lyrics={lyrics}
            tint={tint}
            onExpand={() => setLyricsOpen(true)}
            onChords={
              chords
                ? () => {
                    writeChordsPreference(true)
                    setLyricsOpen(true)
                  }
                : undefined
            }
          />
        </div>
      ) : null}

      <div
        aria-hidden
        className="shrink-0"
        style={{ height: "env(safe-area-inset-bottom)" }}
      />

      <AnimatePresence>
        {queueOpen ? (
          <BottomSheet
            key="queue"
            open={queueOpen}
            onClose={() => setQueueOpen(false)}
            ariaLabel="Fila"
          >
            <QueuePanel onClose={() => setQueueOpen(false)} />
          </BottomSheet>
        ) : null}
        {lyricsOpen ? (
          // The lyrics card grown to fill the player, Spotify-style.
          <motion.div
            key="lyrics"
            role="dialog"
            aria-label="Letra"
            className="absolute inset-0 z-10"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.23, 1, 0.32, 1] } }}
            exit={{ opacity: 0, y: 16, transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
          >
            <LyricsPanel onClose={() => setLyricsOpen(false)} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
    </motion.div>
    ) : null}
    </AnimatePresence>
  )
}

/**
 * An icon action with its name underneath, for the phone action row
 * where seven bare icons were guesswork. Hides itself when the action
 * renders nothing (e.g. no second device to play on).
 */
function LabeledAction({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5 [&:not(:has(button))]:hidden">
      {children}
      <span
        aria-hidden
        className="text-muted-foreground max-w-full truncate text-[10.5px] leading-none"
      >
        {label}
      </span>
    </div>
  )
}

/**
 * Opens the playlist picker straight away. The heart only offers it after
 * liking, so a song already in Favoritos had no way in short of unliking it.
 */
function AddToPlaylistButton({
  songId,
  className,
}: {
  songId: string
  className?: string
}) {
  const { user } = useAuth()
  const [open, setOpen] = React.useState(false)
  const [signInOpen, setSignInOpen] = React.useState(false)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Adicionar a uma playlist"
        onClick={() => (user ? setOpen(true) : setSignInOpen(true))}
        className={className}
      >
        <PlusCircle className="size-5" />
      </Button>
      <AddToPlaylistDialog
        open={open}
        songId={songId}
        onClose={() => setOpen(false)}
      />
      <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
    </>
  )
}
