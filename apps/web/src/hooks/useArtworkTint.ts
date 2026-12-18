import * as React from "react"

/**
 * Average colour of a cover image, as "r g b", for tinting the
 * full-screen player behind the artwork. Samples a 12×12 downscale and
 * skips near-white/near-black pixels (borders, text) so the posters'
 * actual colour comes through. Returns null until known, or for images
 * the canvas can't read.
 */
export function useArtworkTint(url: string | undefined | null): string | null {
  const [tint, setTint] = React.useState<{ url: string; rgb: string } | null>(
    null
  )

  React.useEffect(() => {
    if (!url) return
    let cancelled = false
    const img = new Image()
    img.decoding = "async"
    img.onload = () => {
      if (cancelled) return
      try {
        const size = 12
        const canvas = document.createElement("canvas")
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (!ctx) return
        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)
        let r = 0,
          g = 0,
          b = 0,
          n = 0
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i]!,
            pg = data[i + 1]!,
            pb = data[i + 2]!
          const max = Math.max(pr, pg, pb),
            min = Math.min(pr, pg, pb)
          if (max < 28 || min > 235) continue
          // Weight saturated pixels up: they carry the poster's identity.
          const w = 1 + (max - min) / 64
          r += pr * w
          g += pg * w
          b += pb * w
          n += w
        }
        if (n === 0) return
        setTint({
          url,
          rgb: `${Math.round(r / n)} ${Math.round(g / n)} ${Math.round(b / n)}`,
        })
      } catch {
        /* tainted canvas (cross-origin): stay untinted */
      }
    }
    img.src = url
    return () => {
      cancelled = true
    }
  }, [url])

  return tint && tint.url === url ? tint.rgb : null
}
