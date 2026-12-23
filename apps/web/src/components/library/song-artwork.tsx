import * as React from "react"
import { Music } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

import { coverScene } from "@/lib/cover-scene"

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
 * Default art for a song with no embedded cover: a small outdoor scene
 * (lib/cover-scene.ts), different for every title and always the same for
 * the same one, with the song's initials set over it in heavy type.
 *
 * With `ringText` (the artist, on the big fullscreen cover) the name runs
 * round the initials, like the lettering on a patch.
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
    >
      {text ? (
        <>
          <Scene title={text} />
          {ringText?.trim() ? <RingLettering text={ringText.trim()} /> : null}
          <span
            className={cn(
              "relative leading-none font-extrabold tracking-[-0.04em] text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.35),0_0_18px_rgb(0_0_0/0.25)]",
              initials.length > 1
                ? cn(
                    "text-[34cqw]",
                    ringText ? "@[5rem]:text-[21cqw]" : "@[5rem]:text-[26cqw]"
                  )
                : cn(
                    "text-[44cqw]",
                    ringText ? "@[5rem]:text-[28cqw]" : "@[5rem]:text-[34cqw]"
                  )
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

/** The landscape behind the initials. Small tiles skip the stars and the camp. */
function Scene({ title }: { title: string }) {
  const scene = React.useMemo(() => coverScene(title), [title])
  const id = React.useId()
  const sky = `${id}-sky`
  const glow = `${id}-glow`
  const { orb } = scene
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
      aria-hidden
    >
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={scene.sky[0]} />
          <stop offset="0.75" stopColor={scene.sky[1]} />
        </linearGradient>
        <radialGradient id={glow}>
          <stop offset="0" stopColor={orb.glow} stopOpacity="0.55" />
          <stop offset="1" stopColor={orb.glow} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${sky})`} />
      <g className="hidden @[5rem]:inline">
        {scene.stars.map((star, i) => (
          <circle
            key={i}
            cx={star.x}
            cy={star.y}
            r={star.r}
            fill="#fff"
            fillOpacity="0.85"
          />
        ))}
      </g>
      <circle cx={orb.x} cy={orb.y} r={orb.r * 2.6} fill={`url(#${glow})`} />
      <circle cx={orb.x} cy={orb.y} r={orb.r} fill={orb.color} />
      {scene.moon ? (
        // A crescent: the sky's own colour bites the disc.
        <circle
          cx={orb.x + orb.r * 0.45}
          cy={orb.y - orb.r * 0.25}
          r={orb.r * 0.9}
          fill={scene.sky[0]}
        />
      ) : null}
      {scene.ridges.map((ridge, i) => (
        <React.Fragment key={i}>
          <path d={ridge.d} fill={ridge.color} />
          {scene.trees
            .filter((tree) => tree.layer === i)
            .map((tree, j) => (
              <path key={j} d={tree.d} fill={tree.color} />
            ))}
        </React.Fragment>
      ))}
      {scene.camp ? (
        <g className="hidden @[5rem]:inline">
          <g
            transform={`translate(${scene.camp.x} ${scene.camp.y}) scale(1.4) translate(${-scene.camp.x} ${-scene.camp.y})`}
          >
            <Camp kind={scene.camp.kind} x={scene.camp.x} y={scene.camp.y} />
          </g>
        </g>
      ) : null}
    </svg>
  )
}

function Camp({ kind, x, y }: { kind: "tent" | "fire"; x: number; y: number }) {
  if (kind === "tent") {
    return (
      <>
        <path
          d={`M${x - 6},${y}L${x},${y - 7}L${x + 6},${y}Z`}
          fill="#f3e3c8"
        />
        <path
          d={`M${x},${y - 7}L${x + 6},${y}L${x + 1.8},${y}Z`}
          fill="#d9bf98"
        />
        <path
          d={`M${x - 1.4},${y}L${x},${y - 3.6}L${x + 1.4},${y}Z`}
          fill="#3a1d1a"
        />
      </>
    )
  }
  return (
    <>
      <circle cx={x} cy={y - 2} r="6" fill="#ffb54d" fillOpacity="0.22" />
      <path
        d={`M${x - 3},${y}L${x + 3},${y - 1.2}M${x - 3},${y - 1.2}L${x + 3},${y}`}
        stroke="#3a1d1a"
        strokeWidth="0.9"
        strokeLinecap="round"
      />
      <path
        d={`M${x - 1.8},${y - 0.6}Q${x - 2},${y - 3} ${x},${y - 5.5}Q${x + 2},${y - 3} ${x + 1.8},${y - 0.6}Z`}
        fill="#ff8a3d"
      />
      <path
        d={`M${x - 0.9},${y - 0.6}Q${x - 1},${y - 2} ${x},${y - 3.6}Q${x + 1},${y - 2} ${x + 0.9},${y - 0.6}Z`}
        fill="#ffd36b"
      />
    </>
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
      className="absolute inset-0 hidden size-full text-white @[5rem]:block"
      aria-hidden
    >
      <circle
        cx="50"
        cy="50"
        r="45"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.3"
        strokeWidth="1.2"
      />
      <circle
        cx="50"
        cy="50"
        r="29.5"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="0.6"
        strokeDasharray="1.6 1.4"
      />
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
        <textPath
          href={`#${id}`}
          textLength={circumference - 1}
          lengthAdjust="spacing"
        >
          {line}
        </textPath>
      </text>
    </svg>
  )
}
