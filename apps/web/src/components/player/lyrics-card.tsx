import { Guitar, Maximize2, TriangleAlert } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

import { lyricsSurfaceStyle } from "./lyrics-surface"

interface LyricsCardProps {
  lyrics: string
  /** An automatic transcription nobody corrected yet: shown with a warning. */
  uncorrected?: boolean
  /** Cover colour as "r g b" (see useArtworkTint); maroon when null. */
  tint: string | null
  onExpand: () => void
  /** Opens the full lyrics with chords on; only for songs that have them. */
  onChords?: () => void
  className?: string
}

/**
 * Lyrics preview under the fullscreen player's controls, in the cover's
 * colour. Our lyrics aren't time-synced, so it shows the opening lines
 * in large type and fades out; tapping anywhere opens the full sheet.
 */
export function LyricsCard({
  lyrics,
  uncorrected = false,
  tint,
  onExpand,
  onChords,
  className,
}: LyricsCardProps) {
  return (
    <section
      aria-label="Letra"
      data-lyrics-card
      className={cn(
        "w-full max-w-sm rounded-2xl p-5 text-white",
        !tint && "bg-primary",
        className
      )}
      style={lyricsSurfaceStyle(tint)}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Letra</h2>
        <div className="flex items-center gap-2">
          {onChords ? (
            <button
              type="button"
              onClick={onChords}
              className="flex h-9 items-center gap-1.5 rounded-full bg-black/20 px-3 text-xs font-semibold transition-[background-color,transform] duration-150 hover:bg-black/30 active:scale-[0.96]"
            >
              <Guitar className="size-4" aria-hidden />
              Acordes
            </button>
          ) : null}
          <button
            type="button"
            onClick={onExpand}
            aria-label="Abrir letra completa"
            data-tour-id="player-lyrics"
            className="flex size-9 items-center justify-center rounded-full bg-black/20 transition-[background-color,transform] duration-150 hover:bg-black/30 active:scale-[0.94]"
          >
            <Maximize2 className="size-4" />
          </button>
        </div>
      </div>
      {uncorrected ? (
        <p
          role="note"
          className="mt-3 flex items-start gap-2 rounded-lg bg-black/25 px-3 py-2 text-xs leading-snug"
        >
          <TriangleAlert aria-hidden className="mt-px size-4 shrink-0" />
          <span>
            <strong className="font-semibold">Letra por corrigir.</strong> Foi
            ouvida por um modelo no meu computador e deve ter palavras erradas.
          </span>
        </p>
      ) : null}
      <button
        type="button"
        onClick={onExpand}
        className="mt-4 block max-h-[22rem] w-full overflow-hidden text-left [mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
      >
        <p className="mx-auto w-fit text-[1.6rem] leading-tight font-bold tracking-tight whitespace-pre-line">
          {lyrics.trim()}
        </p>
      </button>
    </section>
  )
}
