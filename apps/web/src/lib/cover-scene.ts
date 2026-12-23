/**
 * Generated cover art for songs without one: a small outdoor scene (sky,
 * sun or moon, mountain ridges, pines, a tent or a campfire), different for
 * every title and always the same for the same title.
 *
 * Pure data, no React and no imports: the tests run this file with plain Node.
 * Coordinates are in a 100×100 box; `song-artwork.tsx` draws them.
 */

export interface CoverScene {
  sky: [string, string]
  /** Sun or moon. */
  orb: { x: number; y: number; r: number; color: string; glow: string }
  moon: boolean
  stars: { x: number; y: number; r: number }[]
  /** Far to near; each a closed path down to the bottom edge. */
  ridges: { d: string; color: string }[]
  /** Pines, each standing in front of ridge `layer` (1 middle, 2 near). */
  trees: { d: string; color: string; layer: 1 | 2 }[]
  /** A tent or a campfire, or nothing. */
  camp: { kind: "tent" | "fire"; x: number; y: number } | null
  /** For the text and the camp, which sit on the nearest ridge. */
  ink: string
}

type Time = "dawn" | "day" | "golden" | "dusk" | "night" | "mist"

/** Sky top, sky bottom, orb, three ridges far→near. Near the app's maroon. */
const PALETTES: Record<Time, string[]> = {
  dawn: ["#f2b8a2", "#f7dcc0", "#fff3dc", "#d98a7e", "#a84a4a", "#6e2427"],
  day: ["#e9c7a8", "#f6e4cf", "#fff8e8", "#c98a6b", "#9a4a3a", "#7b2d26"],
  golden: ["#e7955e", "#f5c98b", "#fff0c4", "#c2654a", "#8c3a33", "#5a1f22"],
  dusk: ["#5e2340", "#de7a5f", "#ffd49a", "#9a4152", "#652539", "#3a1426"],
  night: ["#17142c", "#46213f", "#f2e7d5", "#3e2747", "#2b1a33", "#1a0f20"],
  mist: ["#c9b3b8", "#eadbd6", "#fbf2ea", "#ad8a8f", "#80555c", "#55303a"],
}
const TIMES = Object.keys(PALETTES) as Time[]

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** mulberry32: small, fast and good enough to place hills. */
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4
  return [h * 60, s * 100, l * 100]
}

const round = (n: number) => Math.round(n * 10) / 10

/** The palette colour moved a little round the wheel, so no two songs share one. */
function shift(hex: string, hue: number, light: number): string {
  const [h, s, l] = hexToHsl(hex)
  return `hsl(${round((h + hue + 360) % 360)} ${round(s)}% ${round(
    Math.min(97, Math.max(4, l + light))
  )}%)`
}

/** Heights across the box for one ridge; `peaks` decides how many summits. */
function ridgeHeights(
  rand: () => number,
  base: number,
  amplitude: number,
  peaks: number,
  sharp: boolean
): number[] {
  const steps = 24
  const phase = rand() * Math.PI * 2
  const phase2 = rand() * Math.PI * 2
  const heights: number[] = []
  for (let i = 0; i <= steps; i++) {
    const x = i / steps
    let wave =
      Math.sin(x * Math.PI * peaks + phase) * 0.65 +
      Math.sin(x * Math.PI * peaks * 2.3 + phase2) * 0.35
    if (sharp) wave = 1 - Math.abs(wave) * 2 // creases into peaks
    heights.push(base - wave * amplitude + (rand() - 0.5) * amplitude * 0.25)
  }
  return heights
}

const xAt = (i: number, steps: number) => -2 + (i / steps) * 104

function ridgePath(heights: number[], smooth: boolean): string {
  const steps = heights.length - 1
  let d = `M-2,101L-2,${round(heights[0]!)}`
  for (let i = 1; i <= steps; i++) {
    const x = xAt(i, steps)
    const y = heights[i]!
    if (smooth) {
      const px = xAt(i - 1, steps)
      d += `Q${round(px)},${round(heights[i - 1]!)} ${round((px + x) / 2)},${round((heights[i - 1]! + y) / 2)}`
    } else d += `L${round(x)},${round(y)}`
  }
  return `${d}L102,101Z`
}

/** Height of a ridge at `x` (0–100), for standing things on it. */
function heightAt(heights: number[], x: number): number {
  const steps = heights.length - 1
  const f = ((x + 2) / 104) * steps
  const i = Math.max(0, Math.min(steps - 1, Math.floor(f)))
  const t = f - i
  return heights[i]! * (1 - t) + heights[i + 1]! * t
}

function pine(x: number, ground: number, height: number): string {
  const w = height * 0.42
  const tiers = 3
  let d = ""
  for (let k = 0; k < tiers; k++) {
    const top = ground - height + (k * height) / (tiers + 0.6)
    const bottom = top + height / 1.9
    const half = (w * (k + 1.4)) / (tiers + 0.4)
    d += `M${round(x)},${round(top)}L${round(x + half)},${round(bottom)}L${round(x - half)},${round(bottom)}Z`
  }
  return `${d}M${round(x - 0.5)},${round(ground - height * 0.25)}h1v${round(height * 0.3)}h-1Z`
}

export function coverScene(title: string): CoverScene {
  const rand = random(hash(title.trim().toLowerCase()))
  const time = TIMES[Math.floor(rand() * TIMES.length)]!
  const palette = PALETTES[time]
  const hue = (rand() - 0.5) * 26
  const light = (rand() - 0.5) * 8
  const c = palette.map((hex) => shift(hex, hue, light))

  const night = time === "night"
  const orbR = 6 + rand() * 8
  const orb = {
    x: 18 + rand() * 64,
    y: 16 + rand() * (time === "dusk" || time === "golden" ? 30 : 22),
    r: orbR,
    color: c[2]!,
    glow: shift(palette[2]!, hue, light),
  }

  const stars: CoverScene["stars"] = []
  const starCount = night
    ? 14 + Math.floor(rand() * 12)
    : time === "dusk"
      ? Math.floor(rand() * 6)
      : 0
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: round(rand() * 100),
      y: round(rand() * 45),
      r: round(0.25 + rand() * 0.55),
    })
  }

  // Far, middle, near: each lower and bolder than the last.
  const smoothFar = rand() < 0.4
  const layers = [
    ridgeHeights(
      rand,
      52 + rand() * 8,
      8 + rand() * 8,
      1 + rand() * 2,
      !smoothFar
    ),
    ridgeHeights(
      rand,
      66 + rand() * 6,
      6 + rand() * 6,
      1 + rand() * 2.5,
      rand() < 0.5
    ),
    ridgeHeights(
      rand,
      80 + rand() * 5,
      3 + rand() * 4,
      0.6 + rand() * 1.4,
      false
    ),
  ]
  const ridges = layers.map((heights, i) => ({
    d: ridgePath(heights, i === 2 || (i === 0 && smoothFar)),
    color: c[3 + i]!,
  }))

  const near = layers[2]!
  const middle = layers[1]!
  const trees: CoverScene["trees"] = []
  // A few pines on the middle ridge (paler), a group on the near one.
  const treeColorFar = c[4]!
  const treeColorNear = c[5]!
  const farCount = Math.floor(rand() * 5)
  for (let i = 0; i < farCount; i++) {
    const x = rand() * 100
    trees.push({
      d: pine(x, heightAt(middle, x) + 1, 5 + rand() * 4),
      color: treeColorFar,
      layer: 1,
    })
  }
  const groupX = rand() < 0.5 ? 8 + rand() * 20 : 72 + rand() * 20
  const nearCount = 2 + Math.floor(rand() * 4)
  for (let i = 0; i < nearCount; i++) {
    const x = groupX + (rand() - 0.5) * 22
    trees.push({
      d: pine(x, heightAt(near, x) + 1.5, 9 + rand() * 9),
      color: treeColorNear,
      layer: 2,
    })
  }

  const campRoll = rand()
  const campX = groupX < 50 ? 55 + rand() * 25 : 20 + rand() * 25
  const camp: CoverScene["camp"] =
    campRoll < 0.35
      ? { kind: "tent", x: round(campX), y: round(heightAt(near, campX) + 1) }
      : campRoll < 0.65 || night
        ? { kind: "fire", x: round(campX), y: round(heightAt(near, campX) + 1) }
        : null

  return {
    sky: [c[0]!, c[1]!],
    orb,
    moon: night || (time === "mist" && rand() < 0.5),
    stars,
    ridges,
    trees,
    camp,
    ink: c[5]!,
  }
}

/** The colour the lyrics surface takes for a song drawn with `coverScene`. */
export function sceneTint(title: string): string {
  return coverScene(title).ridges[1]!.color
}
