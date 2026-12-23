import type * as React from "react"
import { motion, useReducedMotion } from "framer-motion"
import { MicOff } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

import { useConnect } from "@/hooks/useConnect"
import { setInstrumentalOn, useInstrumental } from "@/lib/instrumental"

/**
 * "Instrumental" with a switch, on the tinted lyrics panel beside its
 * Acordes switch: plays the song without the voices, from where it is, and
 * keeps doing so for the next songs that have one until it's switched off
 * (see lib/instrumental.ts). Renders nothing for a song that has none, or
 * while the music plays on another device, which this phone can't change.
 */
export function InstrumentalSwitch({ songId }: { songId: string }) {
  const { on, available } = useInstrumental(songId)
  const { outputElsewhere } = useConnect()
  if (!available || outputElsewhere) return null
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Instrumental, sem voz"
      onClick={() => setInstrumentalOn(!on)}
      className="touch-target relative inline-flex h-8 shrink-0 items-center gap-2 rounded-full bg-white/10 py-1 pr-1.5 pl-2.5 text-xs font-semibold text-white transition-colors duration-200 hover:bg-white/15 focus-visible:ring-3 focus-visible:ring-white/40 focus-visible:outline-none"
    >
      <MicOff className="size-4" aria-hidden />
      {/* The header is tight on a phone: the word joins the icon only
          where it fits beside the title. */}
      <span className="hidden min-[420px]:inline">Instrumental</span>
      <span
        aria-hidden
        className={cn(
          "relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200",
          on ? "bg-white" : "bg-white/25"
        )}
      >
        <span
          className={cn(
            "size-4 rounded-full shadow-sm transition-transform duration-200 ease-out",
            on ? "translate-x-[1.125rem] bg-[#7b2d26]" : "translate-x-0.5 bg-white"
          )}
        />
      </span>
    </button>
  )
}

/**
 * The full-screen player's header, for a song that has an instrumental:
 * "Com voz | Instrumental", where "A reproduzir" would be. The same
 * setting as InstrumentalSwitch.
 */
export function InstrumentalSegments({
  songId,
  thumbId = "instrumental-segment-thumb",
  tourId,
}: {
  songId: string
  /** Set where another group may be on screen at the same time. */
  thumbId?: string
  /** `data-tour-id`, for a tour step to point at the switch. */
  tourId?: string
}) {
  const { available } = useInstrumental(songId)
  if (!available) return null
  return <InstrumentalModeSegments thumbId={thumbId} tourId={tourId} />
}

/**
 * The same choice without a song in hand (the home page's card): it applies
 * to whatever plays next that has an instrumental. `thumbId` keeps this
 * group's sliding thumb apart from any other on screen.
 */
export function InstrumentalModeSegments({
  thumbId,
  tourId,
}: {
  thumbId: string
  tourId?: string
}) {
  const { on } = useInstrumental(undefined)
  return (
    <div
      role="radiogroup"
      aria-label="Versão"
      data-tour-id={tourId}
      className="bg-foreground/[0.08] inline-flex items-center rounded-full p-0.5 text-xs font-semibold"
    >
      <Segment
        thumbId={thumbId}
        active={!on}
        onSelect={() => setInstrumentalOn(false)}
      >
        Com voz
      </Segment>
      <Segment
        thumbId={thumbId}
        active={on}
        onSelect={() => setInstrumentalOn(true)}
      >
        Instrumental
      </Segment>
    </div>
  )
}

/**
 * One side of InstrumentalSegments. The selected side carries the thumb;
 * a shared layoutId makes it slide (and stretch, the labels aren't the
 * same width) from one side to the other, while the label colours fade
 * over the same time. With reduced motion it just moves.
 */
function Segment({
  thumbId,
  active,
  onSelect,
  children,
}: {
  thumbId: string
  active: boolean
  onSelect: () => void
  children: React.ReactNode
}) {
  const reduceMotion = useReducedMotion()
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={cn(
        "touch-manipulation relative isolate h-7 rounded-full px-3 transition-colors duration-300 ease-out focus-visible:ring-ring/50 focus-visible:ring-3 focus-visible:outline-none",
        active ? "text-background" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {active ? (
        <motion.span
          aria-hidden
          layoutId={thumbId}
          transition={
            reduceMotion ? { duration: 0 } : { type: "spring", duration: 0.35, bounce: 0.15 }
          }
          className="bg-foreground absolute inset-0 -z-10 rounded-full"
        />
      ) : null}
      {children}
    </button>
  )
}
