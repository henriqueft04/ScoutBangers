import type * as React from "react"

/**
 * Background for the lyrics card and the full lyrics view: the cover's
 * colour (an "r g b" string from useArtworkTint), darkened so white text
 * keeps its contrast on light covers. Without a tint, callers fall back
 * to `bg-primary`.
 */
export function lyricsSurfaceStyle(
  tint: string | null
): React.CSSProperties | undefined {
  return tint
    ? { backgroundColor: `color-mix(in srgb, rgb(${tint}) 55%, #1c0b09)` }
    : undefined
}
