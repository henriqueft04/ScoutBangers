/**
 * Pure logic for chords over lyrics. Only a type import: the tests run this
 * file with plain Node.
 *
 * A chord layer is a list of entries, one per lyric line that has chords. An
 * entry keeps a copy of the line's text, so a chord only shows while the
 * approved lyric still has that exact text (see `visibleChords`).
 */
import type { LyricLine } from "./synced-lyrics"

/** A chord over a character: `at` counts code points from the start of the text. */
export interface ChordMark {
  at: number
  name: string
}

export interface ChordEntry {
  line: number
  text: string
  marks: ChordMark[]
}

export interface SkippedLine {
  reason: "no-lyric" | "no-match"
  text: string
}

/** The same limits the database enforces (see `song_chords_valid`), which also caps the size in bytes. */
export const CHORD_LIMITS = { maxEntries: 300, maxMarks: 24, maxNameChars: 20 }

// Notes as written in Portugal (Dó, Ré, Mi, Fá, Sol, Lá, Si, with or without the accent) or as letters (A to G).
const ROOT = "(?:Dó|Do|Ré|Re|Mi|Fá|Fa|Sol|Lá|La|Si|[A-G])"
// Each repeated alternative starts differently (one digit, never \d+; a bracket closed by ")"), so the
// loop splits a name only one way and cannot backtrack badly; the length cap runs before it anyway.
const CHORD_NAME = new RegExp(
  `^(${ROOT})([#b]?)((?:maj|min|dim|aug|sus|add|m|M|\\+|-|º|°|ø|[#b]?\\d|\\([#b+\\-\\d/]+\\))*)(?:/(?:(${ROOT})([#b]?)|(\\d+)))?$`,
)

/** Generous: Lám, Sol7/Si, Fá#m, Am7/G, C#m, C7M, E7(9), Eº, A-, C7/9 pass; Intro and Refrão do not. */
export const isChordName = (word: string) =>
  word.length <= CHORD_LIMITS.maxNameChars && CHORD_NAME.test(word)

const NOTE: Record<string, string> = {
  C: "Dó", Do: "Dó", Dó: "Dó", D: "Ré", Re: "Ré", Ré: "Ré", E: "Mi", Mi: "Mi",
  F: "Fá", Fa: "Fá", Fá: "Fá", G: "Sol", Sol: "Sol", A: "Lá", La: "Lá", Lá: "Lá", B: "Si", Si: "Si",
}

/** A chord name the way it is said in Portugal: Dó, Ré, Mi, Fá, Sol, Lá, Si; the rest is kept as written. */
export function toPortuguese(name: string): string {
  const m = CHORD_NAME.exec(name)
  if (!m) return name
  const [, root, accidental, rest, bassRoot, bassAccidental, bassDigits] = m
  const bass = bassRoot ? `/${NOTE[bassRoot]}${bassAccidental}` : bassDigits ? `/${bassDigits}` : ""
  return NOTE[root] + accidental + rest + bass
}

const cpLength = (s: string) => [...s].length
const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n)

/** What the database accepts. `at` and `line` must be integers. */
export function chordsValid(layer: unknown): layer is ChordEntry[] {
  if (!Array.isArray(layer) || layer.length < 1 || layer.length > CHORD_LIMITS.maxEntries) return false
  let last = -1
  for (const e of layer) {
    if (typeof e !== "object" || e === null) return false
    if (!isInt(e.line) || e.line <= last) return false
    last = e.line
    if (typeof e.text !== "string" || e.text.trim() === "") return false
    if (!Array.isArray(e.marks) || e.marks.length < 1 || e.marks.length > CHORD_LIMITS.maxMarks) return false
    const length = cpLength(e.text)
    let prev = -1
    for (const m of e.marks) {
      if (typeof m !== "object" || m === null) return false
      if (!isInt(m.at) || m.at <= prev || m.at > length) return false
      prev = m.at
      if (typeof m.name !== "string" || /\s/.test(m.name)) return false
      const n = cpLength(m.name)
      if (n < 1 || n > CHORD_LIMITS.maxNameChars) return false
    }
  }
  return true
}

/** Accents, case and punctuation do not count when matching a pasted line to a lyric line. */
const matchKey = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

const isChordLine = (row: string) => row.trim() !== "" && row.trim().split(/\s+/).every(isChordName)

/**
 * A row with its chords inside the words, `H[G]á um lug[A-]ar` (Vitamina C,
 * ChordPro), as the two rows the rest reads: chords above, words below. A
 * bracket that is not a chord name (`[Refrão]`) stays where it is.
 */
function splitInline(row: string): string[] {
  let words = ""
  let chords = ""
  let found = false
  for (const part of row.split(/(\[[^\]\s]+\])/)) {
    if (part.startsWith("[") && isChordName(part.slice(1, -1))) {
      found = true
      // Chords that would touch get one space between them.
      const col = Math.max(cpLength(words), chords === "" ? 0 : chords.length + 1)
      chords = chords.padEnd(col) + part.slice(1, -1)
    } else {
      words += part
    }
  }
  return found ? [chords, words] : [row]
}

/**
 * Reads a pasted chord sheet (chords above the lyric lines, or inside them as
 * `[Am]`) against the approved lyric. Each lyric line of the sheet is matched, in order, to the
 * next line of the lyric with the same key, so a repeated chorus lands on the
 * right occurrence. Lines it cannot place are reported, not guessed.
 */
export function parseSheet(
  sheet: string,
  lines: LyricLine[],
): { layer: ChordEntry[]; skipped: SkippedLine[] } {
  const rows = sheet
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .normalize("NFC")
    .split("\n")
    .flatMap(splitInline)
    .map((r) => r.trimEnd())
  const keys = lines.map((l) => (l.text.trim() === "" ? null : matchKey(l.text)))
  const layer: ChordEntry[] = []
  const skipped: SkippedLine[] = []
  let cursor = 0
  let chords: string | null = null // the chord line waiting for its lyric line

  const dropChords = () => {
    if (chords !== null) skipped.push({ reason: "no-lyric", text: chords.trim() })
    chords = null
  }

  for (const row of rows) {
    if (row.trim() === "") {
      dropChords()
    } else if (isChordLine(row)) {
      dropChords()
      chords = row
    } else {
      const key = matchKey(row)
      let j = cursor
      if (chords === null) {
        // No chords: it only moves the cursor when it is the next sung line, so repeats stay in order.
        while (j < lines.length && keys[j] === null) j++
        if (j < lines.length && keys[j] === key) cursor = j + 1
      } else {
        while (j < lines.length && keys[j] !== key) j++
        if (j < lines.length) cursor = j + 1
        if (j >= lines.length) {
          skipped.push({ reason: "no-match", text: row.trim() })
        } else {
          const indent = row.length - row.trimStart().length
          const last = cpLength(lines[j].text) - 1
          const marks: ChordMark[] = []
          for (const w of chords.matchAll(/\S+/g)) {
            const at = Math.min(Math.max(w.index - indent, 0), last)
            // Two chords on one character: the last one wins.
            if (marks.length && marks[marks.length - 1].at === at) marks.pop()
            marks.push({ at, name: toPortuguese(w[0]) })
          }
          layer.push({ line: j, text: lines[j].text, marks })
        }
        chords = null
      }
    }
  }
  dropChords()
  return { layer, skipped }
}

/** The lyric as a chord sheet to edit: each line with chords gets its chord line above. */
export function layerToSheet(layer: ChordEntry[] | null, lines: LyricLine[]): string {
  const shown = visibleChords(layer, lines)
  const out: string[] = []
  lines.forEach((l, i) => {
    const marks = shown.get(i)
    if (marks) {
      let row = ""
      for (const m of marks) {
        // Chords that would touch get one space between them.
        const col = Math.max(m.at, row === "" ? 0 : row.length + 1)
        row = row.padEnd(col) + m.name
      }
      out.push(row)
    }
    out.push(l.text)
  })
  return out.join("\n")
}

/**
 * Chords to show by line index. Entries are paired with the lines that still
 * have their text, in order, keeping as many as possible (the idea of a text
 * diff). Lines added since (pauses from the sync editor, a fixed word) do not
 * hide the entries below them; an entry whose text is gone is hidden. When a
 * text repeats, the pairing nearest to where the earlier entries moved wins.
 */
export function visibleChords(
  layer: ChordEntry[] | null,
  lines: LyricLine[] | null,
): Map<number, ChordMark[]> {
  const shown = new Map<number, ChordMark[]>()
  if (!layer || !lines) return shown
  const n = layer.length
  const m = lines.length
  const w = m + 1
  // fit[i * w + j]: most entries from i on that fit, in order, on lines from j on.
  const fit = new Uint16Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      fit[i * w + j] =
        layer[i].text === lines[j].text
          ? fit[(i + 1) * w + j + 1] + 1
          : Math.max(fit[(i + 1) * w + j], fit[i * w + j + 1])
    }
  }
  let from = 0
  let shift = 0
  layer.forEach((e, i) => {
    const want = e.line + shift
    let at = -1
    for (let k = from; k < m; k++) {
      const fits = lines[k].text === e.text && fit[(i + 1) * w + k + 1] + 1 === fit[i * w + from]
      if (fits && (at < 0 || Math.abs(k - want) < Math.abs(at - want))) at = k
    }
    if (at < 0) return
    shown.set(at, e.marks)
    shift = at - e.line
    from = at + 1
  })
  return shown
}

/**
 * A line of text cut for display: each chord sits over its piece, the run of
 * non-space characters from `at` to the next mark. A chord over a space gets a
 * no-break space as its piece, so it keeps its width.
 */
export function chordSegments(
  text: string,
  marks: ChordMark[],
): { chord: string | null; text: string }[] {
  const chars = [...text]
  const out: { chord: string | null; text: string }[] = []
  const add = (chord: string | null, from: number, to: number) => {
    const piece = chars.slice(from, to).join("")
    if (piece !== "" || chord !== null) out.push({ chord, text: piece })
  }
  let pos = 0
  marks.forEach((m, i) => {
    const at = Math.min(Math.max(m.at, pos), chars.length)
    const end = i + 1 < marks.length ? Math.min(marks[i + 1].at, chars.length) : chars.length
    add(null, pos, at)
    let to = at
    while (to < end && !/\s/.test(chars[to])) to++
    if (to === at) {
      // Over a space (or past the end): the no-break space takes its place.
      out.push({ chord: m.name, text: "\u00a0" })
      pos = Math.min(at + 1, chars.length)
    } else {
      add(m.name, at, to)
      pos = to
    }
  })
  add(null, pos, chars.length)
  return out
}
