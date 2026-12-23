import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import { ChordedLine } from "@/components/player/chorded-lyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { usePlayerProgress } from "@/hooks/usePlayerProgress"
import { centerInBox } from "@/lib/center-in-box"
import type { ChordMark } from "@/lib/chord-sheet"
import { currentLineIndex, isSung, type LyricLine } from "@/lib/synced-lyrics"

/** How long following stays off after the person scrolls by hand. */
const MANUAL_SCROLL_PAUSE_MS = 4000

/** How far down the box the current line settles (about a third, as in Spotify). */
const ANCHOR = 0.33

// The scroll ends at the last line: the closing lines stay low in the box
// instead of climbing to the anchor over empty space.
const LOOK = {
  inline: { box: "px-8 pt-10 pb-10", text: "text-3xl xl:text-4xl", gap: "h-8" },
  sheet: { box: "px-5 pt-6 pb-8", text: "text-2xl sm:text-3xl", gap: "h-6" },
  compact: { box: "px-4 py-3", text: "text-lg", gap: "h-4" },
}

/**
 * Synced lyrics, karaoke style (as in Spotify): every line has the same size
 * and weight and only its tone changes: the one being sung is at full
 * contrast, the next ones softer, the ones already sung softest (never under 3:1: it is still text to read). It is kept
 * about a third down the box, and tapping a line jumps to it. `active` is
 * false when the sound isn't coming from here, so there is nothing to follow.
 */
export function KaraokeView({
  lines,
  active,
  variant = "sheet",
  chords,
}: {
  lines: LyricLine[]
  active: boolean
  variant?: keyof typeof LOOK
  chords?: Map<number, ChordMark[]>
}) {
  const look = LOOK[variant]
  const { seek } = usePlayer()
  const { position } = usePlayerProgress()
  const current = active ? currentLineIndex(lines, position) : -1
  const containerRef = React.useRef<HTMLDivElement>(null)
  const scrolledByHandAt = React.useRef(-Infinity)

  const pauseFollowing = () => {
    scrolledByHandAt.current = performance.now()
  }

  React.useEffect(() => {
    const container = containerRef.current
    const line = container?.querySelector('[aria-current="true"]')
    if (!container || !line) return
    if (performance.now() - scrolledByHandAt.current < MANUAL_SCROLL_PAUSE_MS) {
      return
    }
    centerInBox(container, line, ANCHOR)
  }, [current, lines])

  const tone = (i: number) =>
    i === current
      ? "text-white"
      : i < current
        ? "text-white/65"
        : "text-white/80"
  const lineClass = cn(
    "rounded-md px-2 py-1.5 text-left leading-tight font-bold tracking-tight break-words transition-colors duration-300 motion-reduce:transition-none",
    look.text
  )

  return (
    <div
      ref={containerRef}
      onWheel={pauseFollowing}
      onTouchStart={pauseFollowing}
      onPointerDown={pauseFollowing}
      className={cn("h-full overflow-y-auto", look.box)}
    >
      <div className="mx-auto flex max-w-3xl flex-col items-start gap-1 text-left">
        {lines.map((line, i) =>
          isSung(line) ? (
            <button
              key={i}
              type="button"
              data-karaoke-line
              aria-current={i === current ? "true" : undefined}
              onClick={() => {
                if (!active || line.t === null) return
                // Jumping somewhere means wanting to follow from there.
                scrolledByHandAt.current = -Infinity
                seek(line.t)
              }}
              className={cn(
                lineClass,
                "focus-visible:ring-white/60 outline-none focus-visible:ring-2",
                tone(i),
                i !== current && "hover:text-white/90"
              )}
            >
              <ChordedLine text={line.text} marks={chords?.get(i)} />
            </button>
          ) : line.t !== null ? (
            // Instrumental: no sung line is current while it lasts.
            <span
              key={i}
              role="img"
              aria-label="Instrumental"
              aria-current={i === current ? "true" : undefined}
              className={cn(lineClass, tone(i))}
            >
              ♪
            </span>
          ) : (
            <span key={i} aria-hidden className={look.gap} />
          )
        )}
      </div>
    </div>
  )
}
