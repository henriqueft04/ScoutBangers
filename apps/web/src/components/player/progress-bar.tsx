import * as React from "react"

import { Slider } from "@workspace/ui/components/slider"
import { cn } from "@workspace/ui/lib/utils"

import { usePlayer } from "@/hooks/usePlayer"
import { usePlayerProgress } from "@/hooks/usePlayerProgress"
import { formatTime } from "@/lib/format"

interface ProgressBarProps {
  className?: string
}

/** Same as the arrow-key shortcut; the slider's own step is 0.1 s. */
const SEEK_STEP_S = 5

/** Seekable progress slider with time labels. */
export function ProgressBar({ className }: ProgressBarProps) {
  const { seek, currentIndex } = usePlayer()
  const { position, duration } = usePlayerProgress()
  const max = duration > 0 ? duration : 0
  const value = max > 0 ? Math.min(position, max) : 0

  const handleKeyDown = (event: React.KeyboardEvent) => {
    const step = {
      ArrowRight: SEEK_STEP_S,
      ArrowUp: SEEK_STEP_S,
      ArrowLeft: -SEEK_STEP_S,
      ArrowDown: -SEEK_STEP_S,
    }[event.key]
    if (!step || max === 0) return
    event.preventDefault()
    seek(Math.max(0, Math.min(value + step, max)))
  }

  return (
    <div
      className={cn("flex items-center gap-2 text-xs tabular-nums", className)}
    >
      <span className="text-muted-foreground w-10 shrink-0 text-right">
        {formatTime(value)}
      </span>
      <Slider
        aria-label="Posição na música"
        aria-valuetext={`${formatTime(value)} de ${formatTime(max)}`}
        onKeyDown={handleKeyDown}
        value={[value]}
        max={max || 1}
        step={0.1}
        disabled={currentIndex === null || max === 0}
        onValueChange={(values) => {
          const next = values[0]
          if (typeof next === "number") seek(next)
        }}
        className="flex-1"
      />
      <span className="text-muted-foreground w-10 shrink-0 text-left">
        {formatTime(max)}
      </span>
    </div>
  )
}

/**
 * Hairline progress for the phone mini player. Display only: a seek
 * target this thin, right above the controls, was mostly grabbed by
 * accident. Seeking lives in the fullscreen player.
 */
export function ProgressLine({ className }: { className?: string }) {
  const { position, duration } = usePlayerProgress()
  const fraction = duration > 0 ? Math.min(position / duration, 1) : 0
  return (
    <div
      role="progressbar"
      aria-label="Progresso da música"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(position)}
      aria-valuetext={`${formatTime(position)} de ${formatTime(duration)}`}
      className={cn("bg-border h-0.5 w-full overflow-hidden", className)}
    >
      <div
        className="bg-primary h-full origin-left"
        style={{ transform: `scaleX(${fraction})` }}
      />
    </div>
  )
}
