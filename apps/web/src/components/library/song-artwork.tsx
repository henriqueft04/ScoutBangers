import * as React from "react"
import { Music } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

/** Three maroon tones so a run of cover-less songs doesn't read as one block. */
const TONES = [
  "var(--primary)",
  "color-mix(in srgb, var(--primary) 78%, black)",
  "color-mix(in srgb, var(--primary) 86%, white)",
]

function hash(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** "Ronda dos Quatro Caminhos" → "RQ"; ignores numbers and punctuation. */
function initialsOf(label: string): string {
  const words = label
    .normalize("NFC")
    .split(/[\s\-–—_/]+/)
    .map((w) => w.replace(/[^\p{L}]/gu, ""))
    .filter((w) => w.length > 2 || /^\p{Lu}/u.test(w))
  const letters = words.slice(0, 2).map((w) => w.charAt(0).toUpperCase())
  return letters.join("") || label.trim().charAt(0).toUpperCase()
}

/**
 * Default art for a song with no embedded cover: an emblem, like a badge
 * sewn on a scarf. The song's initials sit dead centre in heavy type,
 * ringed by a solid and a stitched circle once the tile is big enough to
 * carry them; a soft light falls from the top-left so it reads as a
 * surface, not a flat swatch. Each title always lands on the same tone,
 * so a cover-less song is still recognisable at a glance.
 *
 * With `ringText` (the artist, on the big fullscreen cover) the name runs
 * round the badge between the two rings, like the lettering on a patch.
 *
 * Without a `label` it falls back to the plain music glyph (e.g. when
 * nothing is playing). Size via `className` (`size-10`, `size-full`…).
 */
export function SongArtwork({
  className,
  label,
  ringText,
}: {
  className?: string
  label?: string
  ringText?: string
}) {
  const text = label?.trim()
  const initials = text ? initialsOf(text) : ""
  return (
    <div
      data-slot="song-artwork"
      aria-hidden
      className={cn(
        "bg-primary text-primary-foreground @container relative flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-md",
        className
      )}
      style={
        text
          ? {
              backgroundColor: TONES[hash(text) % TONES.length],
              backgroundImage:
                "radial-gradient(120% 90% at 18% 0%, rgb(255 255 255 / 0.16), transparent 60%), radial-gradient(90% 90% at 100% 100%, rgb(0 0 0 / 0.18), transparent 70%)",
            }
          : undefined
      }
    >
      {text ? (
        <>
          {ringText?.trim() ? (
            <RingLettering text={ringText.trim()} />
          ) : (
            <>
              <span className="border-primary-foreground/25 absolute inset-[13%] hidden rounded-full border-2 @[5rem]:block" />
              <span className="border-primary-foreground/35 absolute inset-[19%] hidden rounded-full border border-dashed @[5rem]:block" />
            </>
          )}
          <span
            className={cn(
              "relative leading-none font-extrabold tracking-[-0.04em] [text-shadow:0_1px_0_rgb(0_0_0/0.15)]",
              initials.length > 1
                ? cn("text-[34cqw]", ringText ? "@[5rem]:text-[21cqw]" : "@[5rem]:text-[26cqw]")
                : cn("text-[44cqw]", ringText ? "@[5rem]:text-[28cqw]" : "@[5rem]:text-[34cqw]")
            )}
          >
            {initials}
          </span>
        </>
      ) : (
        <Music className="size-1/2" />
      )}
    </div>
  )
}

/**
 * Outer ring, the name set on a circle, inner stitched ring. The name is
 * repeated with a dot between copies until it fills the circumference,
 * then `textLength` spreads it exactly once round with no gap at the seam.
 */
function RingLettering({ text }: { text: string }) {
  const id = React.useId()
  const r = 37
  const name = text.toUpperCase()
  // Non-breaking spaces: SVG collapses ordinary ones, which would close
  // up the gap where the last copy meets the first.
  const unit = `${name}\u00a0\u00a0•\u00a0\u00a0`
  const copies = Math.max(1, Math.round(54 / unit.length))
  const line = unit.repeat(copies)
  const circumference = 2 * Math.PI * r
  return (
    <svg
      viewBox="0 0 100 100"
      className="text-primary-foreground absolute inset-0 hidden size-full @[5rem]:block"
      aria-hidden
    >
      <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.2" />
      <circle cx="50" cy="50" r="29.5" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="0.6" strokeDasharray="1.6 1.4" />
      <path
        id={id}
        fill="none"
        d={`M 50,${50 - r} a ${r},${r} 0 1,1 0,${2 * r} a ${r},${r} 0 1,1 0,${-2 * r}`}
      />
      <text
        fill="currentColor"
        fillOpacity="0.85"
        fontSize="6.2"
        fontWeight="700"
        dominantBaseline="central"
        style={{ fontFamily: "inherit" }}
      >
        <textPath href={`#${id}`} textLength={circumference - 1} lengthAdjust="spacing">
          {line}
        </textPath>
      </text>
    </svg>
  )
}
