import { Check, ChevronUp, FileText, Share2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { usePlayer } from "@/hooks/usePlayer"
import { useShareLink } from "@/hooks/useShareLink"
import { displayTitle } from "@/lib/song-display"

import { DeviceButton } from "./device-button"
import { JamButton } from "./jam-button"
import { MainControls } from "./main-controls"
import { NowPlaying } from "./now-playing"
import { PlaybackErrorBanner } from "./playback-error-banner"
import { ProgressBar, ProgressLine } from "./progress-bar"
import { QueueToggleButton } from "./queue-toggle-button"
import { VolumeControl } from "./volume-control"

interface PlayerBarProps {
  className?: string
  onExpand: () => void
  /**
   * Desktop-only: opens the fullscreen sheet pre-focused on the queue
   * panel. Wired by AppShell so the sheet's `initialPanel` stays
   * authoritative.
   */
  onOpenQueue: () => void
  /** Same as onOpenQueue but for the lyrics panel. */
  onOpenLyrics: () => void
}

/**
 * Sticky bottom player bar.
 *
 * Layout:
 * - Mobile: a hairline progress line on top, then one row with
 *   `[NowPlaying] [shuffle play/pause repeat]`. Skipping, seeking and
 *   volume live in the fullscreen player, so the title keeps its room.
 * - `md+`: 3-column grid `[NowPlaying] [Controls + Progress stacked] [Actions]`.
 *   The actions column sizes to its content, and sheds its secondary buttons
 *   (jam, share, lyrics, volume slider) below `xl` so it never outgrows its
 *   space and spills over the playback controls. They all live in the
 *   fullscreen player too.
 *
 * Tapping the artwork/title region expands the fullscreen player (on
 * desktop an explicit chevron on the right does too). The artist name
 * within NowPlaying is a link, so clicks there navigate instead.
 */
export function PlayerBar({
  className,
  onExpand,
  onOpenQueue,
  onOpenLyrics,
}: PlayerBarProps) {
  const { currentIndex, songs } = usePlayer()
  const song = currentIndex !== null ? songs[currentIndex] : undefined
  const hasSong = Boolean(song)
  const { copied, share } = useShareLink()
  return (
    <div
      data-tour-id="player-bar"
      className={cn(
        "border-border bg-background/95 supports-[backdrop-filter]:bg-background/80 border-t backdrop-blur",
        className
      )}
    >
      <PlaybackErrorBanner />

      <ProgressLine className="md:hidden" />

      <div className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] md:gap-4 md:px-6 md:py-3">
        <NowPlaying onExpand={onExpand} />

        <div className="flex flex-col items-stretch gap-1">
          <MainControls minimalOnMobile />
          <ProgressBar className="hidden w-full md:flex" />
        </div>

        <div className="hidden items-center gap-2 justify-self-end md:flex">
          <DeviceButton className="touch-manipulation size-8" />
          {hasSong ? (
            <>
              <JamButton className="touch-manipulation hidden size-8 xl:inline-flex" />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Partilhar música"
                onClick={() =>
                  song &&
                  void share(
                    displayTitle(song, null),
                    `${window.location.origin}/?song=${song.id}`
                  )
                }
                className="touch-manipulation hidden xl:inline-flex"
              >
                {copied ? <Check /> : <Share2 />}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Abrir letra"
                onClick={onOpenLyrics}
                className="touch-manipulation hidden xl:inline-flex"
              >
                <FileText />
              </Button>
              <QueueToggleButton
                open={false}
                onClick={onOpenQueue}
                sizeClass="size-8"
                iconClass="size-4"
              />
            </>
          ) : null}
          {/* Not on phones: as in Spotify, the phone's own buttons set the
              volume there (an iPhone ignores a page's volume anyway). */}
          <VolumeControl
            className="hidden md:flex"
            sliderClassName="hidden xl:flex"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Abrir leitor em ecrã inteiro"
            onClick={onExpand}
            className="touch-target touch-manipulation"
          >
            <ChevronUp />
          </Button>
        </div>
      </div>
    </div>
  )
}
