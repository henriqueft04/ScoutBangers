/**
 * Pure logic for synced lyrics. No imports: the tests run this file with
 * plain Node.
 */

/**
 * One line of a lyric. A blank `text` separates stanzas; in synced lyrics it
 * may have a time too: an instrumental, from there until the next line.
 */
export interface LyricLine {
  t: number | null
  text: string
}

export type LyricsKind = "text" | "synced"

/** The same limits the database enforces (see `lyrics_lines_kind`). */
export const LYRICS_LIMITS = {
  maxLines: 300,
  maxLineChars: 200,
  maxSeconds: 3600,
}

/** A line that is sung: not blank (a blank line is a stanza break, or an instrumental if it has a time). */
export const isSung = (line: LyricLine) => line.text.trim() !== ""

/** What these lines are, or null when the database would refuse them. */
export function lyricsKind(lines: LyricLine[]): LyricsKind | null {
  if (lines.length < 1 || lines.length > LYRICS_LIMITS.maxLines) return null
  let timed = 0
  let untimed = 0
  let pauses = 0
  let last = 0
  for (const line of lines) {
    // Code points, as the database counts: an emoji is one character, not two.
    if ([...line.text].length > LYRICS_LIMITS.maxLineChars) return null
    if (!isSung(line)) {
      if (line.t === null) continue
      if (!(line.t >= last && line.t <= LYRICS_LIMITS.maxSeconds)) return null
      last = line.t
      pauses++
    } else if (line.t === null) {
      untimed++
    } else {
      if (!(line.t >= last && line.t <= LYRICS_LIMITS.maxSeconds)) return null
      last = line.t
      timed++
    }
  }
  if (timed && untimed) return null
  if (timed) return "synced"
  return untimed && !pauses ? "text" : null
}

/**
 * Carries the times over to edited text. Same number of sung lines (a typo
 * fix): by position. Otherwise only up to the first line that changed.
 */
function keepMarks(
  lines: LyricLine[],
  previous: LyricLine[],
  closed: boolean
): LyricLine[] {
  const old = previous.filter(isSung)
  const samePlaces = lines.filter(isSung).length === old.length
  // Instrumentals, by how many sung lines come before them.
  const pauses = new Map<number, number>()
  let count = 0
  for (const line of previous) {
    if (isSung(line)) count++
    else if (line.t !== null) pauses.set(count, line.t)
  }
  let i = 0
  let matching = true
  const kept = lines.map((line) => {
    if (!isSung(line)) {
      const t = pauses.get(i)
      if (t === undefined || !(samePlaces || matching)) return line
      pauses.delete(i)
      return { t, text: "" }
    }
    const before = old[i++]
    matching &&= before?.text === line.text
    return before && (samePlaces || matching)
      ? { t: before.t, text: line.text }
      : line
  })
  // After the last line the typed text had no blank to carry it (`closed`
  // says whether it ended with one): add it back, unless it was deleted.
  const outro = pauses.get(i)
  if (closed && outro !== undefined && (samePlaces || matching) && kept.length > 0) {
    kept.push({ t: outro, text: "" })
  }
  return kept
}

/** Typed or pasted text as lines, keeping the times of `previous` if given. */
export function textToLines(
  text: string,
  previous?: LyricLine[]
): LyricLine[] {
  const lines: LyricLine[] = []
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.replace(/\t/g, " ").trim()
    // Blank lines: none at the start, and never two in a row.
    if (line === "" && !lines.at(-1)?.text) continue
    lines.push({ t: null, text: line })
  }
  const closed = lines.at(-1)?.text === ""
  if (closed) lines.pop()
  return previous ? keepMarks(lines, previous, closed) : lines
}

export function linesToText(lines: LyricLine[]): string {
  return lines.map((line) => line.text).join("\n")
}

/** The line being sung at `position` seconds, or -1 before the first one. */
export function currentLineIndex(lines: LyricLine[], position: number): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lines[i].t
    if (t !== null && t <= position) return i
  }
  return -1
}

export function nextUnmarkedIndex(lines: LyricLine[]): number {
  return lines.findIndex((line) => isSung(line) && line.t === null)
}

/** `position` to 10 ms, never earlier than a time already there: times can't go backwards. */
const stamp = (lines: LyricLine[], position: number) =>
  Math.max(
    Math.round(position * 100) / 100,
    lines.reduce((max, line) => Math.max(max, line.t ?? 0), 0)
  )

export function markNext(lines: LyricLine[], position: number): LyricLine[] {
  const next = nextUnmarkedIndex(lines)
  if (next === -1) return lines
  const t = stamp(lines, position)
  return lines.map((line, i) => (i === next ? { ...line, t } : line))
}

/**
 * Where an instrumental would go now: the blank line before the next unmarked
 * sung line, or a new one (`insert`). Null when no sung line is marked yet or
 * that spot already has one.
 */
export function pauseSpot(
  lines: LyricLine[]
): { index: number; insert: boolean } | null {
  const next = nextUnmarkedIndex(lines)
  const at = next === -1 ? lines.length : next
  const before = lines[at - 1]
  if (!before) return null
  // A new blank line must not take the lyric past the limit the database enforces.
  if (isSung(before)) {
    return lines.length < LYRICS_LIMITS.maxLines ? { index: at, insert: true } : null
  }
  return before.t === null ? { index: at - 1, insert: false } : null
}

/** Marks an instrumental at `position`; the lines come back as they were if there is no spot. */
export function markPause(lines: LyricLine[], position: number): LyricLine[] {
  const spot = pauseSpot(lines)
  if (!spot) return lines
  const t = stamp(lines, position)
  return spot.insert
    ? [...lines.slice(0, spot.index), { t, text: "" }, ...lines.slice(spot.index)]
    : lines.map((line, i) => (i === spot.index ? { ...line, t } : line))
}

/**
 * Drops the latest mark, and says where to rewind to so it can be redone. If
 * that mark is an instrumental whose blank line was added for it
 * (`addedAt`), the blank goes too.
 */
export function unmarkLast(
  lines: LyricLine[],
  addedAt?: number
): {
  lines: LyricLine[]
  seekTo: number | null
} {
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lines[i].t
    if (t === null) continue
    return {
      lines:
        i === addedAt && !isSung(lines[i])
          ? lines.filter((_, j) => j !== i)
          : lines.map((line, j) => (j === i ? { ...line, t: null } : line)),
      seekTo: Math.max(0, t - 3),
    }
  }
  return { lines, seekTo: null }
}

export function clearMarks(lines: LyricLine[]): LyricLine[] {
  return lines.map((line) => ({ t: null, text: line.text }))
}
