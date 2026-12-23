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

/** A line's words, for comparing: lower case, no accents or punctuation. */
const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[\p{L}\p{N}]+/gu) ?? []

/** The fewest of the new words that must be found in the old ones to trust the result. */
const REALIGN_MIN_MATCH = 0.4

/**
 * Times for `lines` taken from `previous`, a fully timed version of the same
 * song whose lines are cut differently or worded a little differently (what
 * speech recognition heard, then corrected by a person: lines joined, split,
 * added, words fixed). Matches the two word by word, so each line starts when
 * its first words were sung. A blank line keeps an instrumental that falls
 * between its neighbours. Null when `previous` isn't fully timed or the two
 * have too little in common: then there is nothing to go by.
 */
export function realignMarks(
  lines: LyricLine[],
  previous: LyricLine[]
): LyricLine[] | null {
  const timed = previous.filter((line) => line.t !== null)
  if (previous.some((line) => isSung(line) && line.t === null)) return null

  // Every old word with about when it was sung: spread over its line, which
  // lasts until the next timed line (but not through a long instrumental).
  const oldWords: string[] = []
  const oldTimes: number[] = []
  timed.forEach((line, i) => {
    if (!isSung(line)) return
    const words = wordsOf(line.text)
    const start = line.t!
    const until = timed[i + 1]?.t ?? start + 4
    const span = Math.max(0, Math.min(until - start, words.length * 0.6 + 0.5))
    words.forEach((word, k) => {
      oldWords.push(word)
      oldTimes.push(start + (span * k) / words.length)
    })
  })

  const newWords: string[] = []
  const lineOf: number[] = []
  const placeInLine: number[] = []
  lines.forEach((line, index) => {
    if (!isSung(line)) return
    wordsOf(line.text).forEach((word, k) => {
      newWords.push(word)
      lineOf.push(index)
      placeInLine.push(k)
    })
  })
  const n = newWords.length
  const m = oldWords.length
  if (n === 0 || m === 0) return null

  // Longest run of words the two have in common, in order.
  const width = m + 1
  const table = new Uint16Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        newWords[i] === oldWords[j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
    }
  }
  if (table[0]! / n < REALIGN_MIN_MATCH) return null

  // Each line starts where its first matched word was sung, stepped back by
  // the words before it in the line.
  const starts = new Map<number, number>()
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (newWords[i] === oldWords[j]) {
      const line = lineOf[i]!
      if (!starts.has(line)) {
        starts.set(line, oldTimes[Math.max(0, j - placeInLine[i]!)]!)
      }
      i++
      j++
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
      i++
    } else {
      j++
    }
  }

  // Lines with no word in common: spaced evenly between their neighbours.
  const sung = lines.flatMap((line, index) => (isSung(line) ? [index] : []))
  const times = sung.map((index) => starts.get(index))
  for (let k = 0; k < times.length; k++) {
    if (times[k] !== undefined) continue
    let end = k
    while (end < times.length && times[end] === undefined) end++
    const before = k > 0 ? times[k - 1]! : undefined
    const after = end < times.length ? times[end]! : undefined
    const gap = end - k + 1
    for (let x = k; x < end; x++) {
      const step = x - k + 1
      times[x] =
        before !== undefined && after !== undefined
          ? before + ((after - before) * step) / gap
          : before !== undefined
            ? before + 2 * step
            : Math.max(0, after! - 2 * (end - x))
    }
    k = end - 1
  }

  const pauses = previous.flatMap((line) =>
    !isSung(line) && line.t !== null ? [line.t] : []
  )
  const round = (t: number) => Math.round(t * 100) / 100
  let last = 0
  let s = 0
  return lines.map((line) => {
    if (isSung(line)) {
      // Never backwards, and inside what the database accepts.
      last = Math.min(
        LYRICS_LIMITS.maxSeconds,
        Math.max(last, round(times[s++]!))
      )
      return { t: last, text: line.text }
    }
    const next = times[s]
    const at = pauses.findIndex(
      (t) => t >= last && (next === undefined || t <= next)
    )
    if (at === -1) return { t: null, text: "" }
    last = pauses.splice(at, 1)[0]!
    return { t: last, text: "" }
  })
}

/**
 * Typed or pasted text as lines, keeping the times of `previous` if given.
 * With `realign` (for text that started as an automatic transcription), lines
 * that were joined, split or added keep their sync too: see realignMarks.
 */
export function textToLines(
  text: string,
  previous?: LyricLine[],
  options?: { realign?: boolean }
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
  if (!previous) return lines
  const kept = keepMarks(lines, previous, closed)
  if (!options?.realign || kept.every((line) => !isSung(line) || line.t !== null)) {
    return kept
  }
  // The blank typed after the last line stands for an instrumental there.
  const realigned = realignMarks(
    closed ? [...lines, { t: null, text: "" }] : lines,
    previous
  )
  if (!realigned) return kept
  return realigned.at(-1)?.text === "" && realigned.at(-1)?.t === null
    ? realigned.slice(0, -1)
    : realigned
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
