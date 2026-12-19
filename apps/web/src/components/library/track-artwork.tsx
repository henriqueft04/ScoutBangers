import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import type { TrackMetadata } from "@/lib/track-metadata"

import { SongArtwork } from "./song-artwork"

interface TrackArtworkProps {
  meta: TrackMetadata | null | undefined
  className?: string
  /** Optional element rendered absolutely on top — e.g. a hover play overlay. */
  overlay?: React.ReactNode
  alt?: string
  /** Song title for the generated cover when there's no picture. */
  label?: string
}

/**
 * Picture-or-fallback artwork tile, used by every row that shows a song
 * thumbnail. Uses the small thumbnail (never the full-size cover: a list of
 * those decodes to hundreds of MB and gets the page killed on a phone), and
 * otherwise falls back to the brand placeholder. The wrapper is `relative` so
 * callers can drop an `overlay` (e.g. play/pause icon) on top.
 */
export function TrackArtwork({
  meta,
  className,
  overlay,
  alt = "",
  label,
}: TrackArtworkProps) {
  return (
    <div className={cn("relative shrink-0", className)}>
      {meta?.thumbUrl ? (
        <img
          src={meta.thumbUrl}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="size-full rounded-md object-cover"
        />
      ) : (
        <SongArtwork className="size-full" label={label ?? meta?.title} />
      )}
      {overlay}
    </div>
  )
}
