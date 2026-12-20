import * as React from "react"

import { chordSegments, type ChordMark } from "@/lib/chord-sheet"
import type { LyricLine } from "@/lib/synced-lyrics"

/**
 * Chord colour: a soft gold that reads on every lyrics surface (the
 * cover's tint or maroon, always dark enough for white text) and sits
 * with the warm brand, instead of the Doc's cyan.
 */
export const CHORD_INK = "#f6cf7e"

/**
 * One lyric line, with its chords over the words they belong to. Each chord
 * piece ends at the end of its word, so a long line still wraps between pieces.
 * The chord keeps its own colour whatever tone the surrounding text has.
 */
export function ChordedLine({
  text,
  marks,
}: {
  text: string
  marks: ChordMark[] | undefined
}) {
  if (!marks || marks.length === 0) return <>{text}</>
  return (
    <>
      {chordSegments(text, marks).map((piece, i) =>
        piece.chord === null ? (
          <React.Fragment key={i}>{piece.text}</React.Fragment>
        ) : (
          <ruby key={i}>
            {piece.text}
            <rt
              style={{ color: CHORD_INK, fontSize: "0.55em", fontWeight: 700 }}
            >
              {piece.chord}
            </rt>
          </ruby>
        )
      )}
    </>
  )
}

/** Every line of a lyric, blank lines as a gap, with the chords of `marks` (by line index) over it. */
export function ChordPreview({
  lines,
  marks,
}: {
  lines: LyricLine[]
  marks: Map<number, ChordMark[]>
}) {
  return lines.map((line, i) =>
    line.text.trim() === "" ? (
      <div key={i} aria-hidden className="h-3" />
    ) : (
      <div key={i}>
        <ChordedLine text={line.text} marks={marks.get(i)} />
      </div>
    )
  )
}

/** The plain-text view (not synced) with chords: stanzas split at blank lines. */
export function ChordedLyrics({
  lines,
  chords,
}: {
  lines: LyricLine[]
  chords: Map<number, ChordMark[]>
}) {
  const stanzas = React.useMemo(() => {
    const out: number[][] = [[]]
    lines.forEach((line, i) => {
      if (line.text.trim() === "") {
        if (out[out.length - 1]!.length > 0) out.push([])
      } else {
        out[out.length - 1]!.push(i)
      }
    })
    return out.filter((s) => s.length > 0)
  }, [lines])
  return (
    <div className="mx-auto w-fit max-w-xl font-heading text-left text-[1.6rem] leading-tight font-bold tracking-tight md:w-full md:max-w-6xl md:columns-[24rem] md:gap-x-12 md:text-2xl">
      {stanzas.map((stanza, s) => (
        <p key={s} className="mb-[1em] break-inside-avoid">
          {stanza.map((i, j) => (
            <React.Fragment key={i}>
              {j > 0 ? <br /> : null}
              <ChordedLine text={lines[i]!.text} marks={chords.get(i)} />
            </React.Fragment>
          ))}
        </p>
      ))}
    </div>
  )
}
