import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import * as C from "../src/lib/chord-sheet.ts"
import { clearChordDraft, loadChordDraft, saveChordDraft } from "../src/lib/chord-draft.ts"

const L = (...texts) => texts.map((text) => ({ t: null, text }))
const cases = JSON.parse(readFileSync(new URL("./chords-valid-cases.json", import.meta.url), "utf8"))

test("isChordName is generous but rejects words", () => {
  for (const ok of ["A", "Am7/G", "C#m", "Bb", "Gsus4", "D/F#", "Cmaj7", "Fadd9", "Edim"]) {
    assert.equal(C.isChordName(ok), true, ok)
  }
  for (const no of ["Intro", "Refrão", "H", "am", "Bem", "Dad", "", "A m"]) {
    assert.equal(C.isChordName(no), false, no)
  }
  const twenty = "C" + "maj7".repeat(4) + "add"
  assert.equal(C.isChordName(twenty), true) // 20 characters
  assert.equal(C.isChordName(twenty + "9"), false) // 21: the database would refuse it
  assert.deepEqual(C.parseSheet(twenty + "9\nHi", L("Hi")), { layer: [], skipped: [] })
})

test("isChordName takes Cifra Club notation and still rejects words", () => {
  const ok = ["C7M", "G7M", "Bb7M", "E7(9)", "Dm7(9)", "Am7(b5)", "F7M(9)", "Eº", "G#°", "Cø", "C+",
    "C7/9", "E7#9", "Bm7b5", "Am7/G", "C#m", "Bb", "Gsus4", "D/F#", "Cmaj7", "Dm", "E", "A", "Em", "Am"]
  for (const w of ok) assert.equal(C.isChordName(w), true, w)
  for (const w of ["Intro", "Refrão", "Casa", "Eu", "H", "Am G", "Dia", "Fada", "Ela", "Bem", "Dad",
    "Am7(b5)(9)(b9)(#11)/G#"]) { // the last one is 22 characters
    assert.equal(C.isChordName(w), false, w)
  }
})

test("parseSheet reads a Cifra Club chord row", () => {
  assert.deepEqual(C.parseSheet("C7M      Am\nAcordei com o mar", L("Acordei com o mar")), {
    layer: [{ line: 0, text: "Acordei com o mar", marks: [{ at: 0, name: "Dó7M" }, { at: 9, name: "Lám" }] }],
    skipped: [],
  })
})

test("chordsValid agrees with every shared case", () => {
  for (const c of cases) assert.equal(C.chordsValid(c.chords), c.valid, c.name)
})

test("parseSheet puts each chord on its column", () => {
  const sheet = "Am            G\nAcordei com o mar\n\nDm\nHá sempre um verso"
  assert.deepEqual(C.parseSheet(sheet, L("Acordei com o mar", "", "Há sempre um verso")), {
    layer: [
      { line: 0, text: "Acordei com o mar", marks: [{ at: 0, name: "Lám" }, { at: 14, name: "Sol" }] },
      { line: 2, text: "Há sempre um verso", marks: [{ at: 0, name: "Rém" }] },
    ],
    skipped: [],
  })
})

test("parseSheet lands repeated lines on the right occurrence", () => {
  const lines = L("Refrão a", "x", "Refrão a")
  const { layer, skipped } = C.parseSheet("Am\nRefrão a\nG\nRefrão a", lines)
  assert.deepEqual(layer.map((e) => [e.line, e.marks[0].name]), [[0, "Lám"], [2, "Sol"]])
  assert.deepEqual(skipped, [])
  assert.deepEqual(C.parseSheet("Am\nRefrão a\nG\nRefrão a", L("Refrão a")).skipped,
    [{ reason: "no-match", text: "Refrão a" }])
})

test("a line with no chords advances the cursor only as an in-order continuation", () => {
  // Chorus chorded only the second time: the plain "Refrão" and "x" keep the order.
  assert.deepEqual(C.parseSheet("Refrão\nx\nAm\nRefrão", L("Refrão", "x", "Refrão")), {
    layer: [{ line: 2, text: "Refrão", marks: [{ at: 0, name: "Lám" }] }],
    skipped: [],
  })
  // A stray line that is not the next one never jumps the cursor ahead.
  assert.deepEqual(C.parseSheet("Oh\nAm\nVerso um\nG\nOh", L("Verso um", "Oh")), {
    layer: [
      { line: 0, text: "Verso um", marks: [{ at: 0, name: "Lám" }] },
      { line: 1, text: "Oh", marks: [{ at: 0, name: "Sol" }] },
    ],
    skipped: [],
  })
})

test("parseSheet keeps the last chord when two clamp to the same character", () => {
  assert.deepEqual(C.parseSheet("A     G     C\nHi", L("Hi")).layer[0].marks, [
    { at: 0, name: "Lá" },
    { at: 1, name: "Dó" },
  ])
})

test("parseSheet copes with BOM, CRLF, tabs and trailing spaces", () => {
  const plain = C.parseSheet("Am\nRefrão a", L("Refrão a"))
  assert.equal(plain.layer.length, 1)
  assert.deepEqual(C.parseSheet("\uFEFFAm\r\nRefrão a  \r\n", L("Refrão a")), plain)
  assert.deepEqual(C.parseSheet("\tAm\n\tRefrão a", L("Refrão a")), plain)
})

test("parseSheet clamps columns to a real character", () => {
  const at = (sheet, text) => C.parseSheet(sheet, L(text)).layer[0].marks.map((m) => m.at)
  assert.deepEqual(at("A        G\nHi", "Hi"), [0, 1])
  assert.deepEqual(at("Am\n    Hi", "Hi"), [0])
})

test("parseSheet counts code points, also with a decomposed accent", () => {
  const lyric = "café 🎸 ok"
  for (const pasted of [lyric, lyric.normalize("NFD")]) {
    const { layer } = C.parseSheet(`       Am\n${pasted}`, L(lyric))
    assert.deepEqual(layer[0].marks, [{ at: 7, name: "Lám" }])
  }
})

test("parseSheet reports what it could not place", () => {
  assert.deepEqual(C.parseSheet("Am G F C\n\nAm\nOutra linha", L("Domingo")), {
    layer: [],
    skipped: [
      { reason: "no-lyric", text: "Am G F C" },
      { reason: "no-match", text: "Outra linha" },
    ],
  })
  assert.deepEqual(C.parseSheet("Am\nG\nDomingo", L("Domingo")).skipped, [{ reason: "no-lyric", text: "Am" }])
  assert.deepEqual(C.parseSheet("Domingo", L("Domingo")), { layer: [], skipped: [] })
})

test("parseSheet matches ignoring accents, case and punctuation", () => {
  assert.equal(C.parseSheet("Am\nola, mundo!", L("Olá mundo")).layer[0].text, "Olá mundo")
})

test("layerToSheet writes the lines, with chord lines above", () => {
  assert.equal(C.layerToSheet(null, L("a", "", "b")), "a\n\nb")
  const lines = L("Acordei com o mar", "", "Domingo")
  const layer = [
    { line: 0, text: "Acordei com o mar", marks: [{ at: 0, name: "Am" }, { at: 14, name: "G" }] },
    { line: 2, text: "Domingo", marks: [{ at: 0, name: "Am" }, { at: 1, name: "G" }] },
  ]
  assert.equal(C.layerToSheet(layer, lines), "Am            G\nAcordei com o mar\n\nAm G\nDomingo")
  assert.deepEqual(C.parseSheet(C.layerToSheet(layer, lines), lines).layer[1].marks,
    [{ at: 0, name: "Lám" }, { at: 3, name: "Sol" }])
})

test("visibleChords follows lines that moved and hides lines that changed", () => {
  const layer = [
    { line: 0, text: "um", marks: [{ at: 0, name: "Am" }] },
    { line: 1, text: "dois", marks: [{ at: 0, name: "G" }] },
  ]
  assert.deepEqual([...C.visibleChords(layer, L("um", "dois")).keys()], [0, 1])
  // A line inserted above moves the chords with their text.
  assert.deepEqual([...C.visibleChords(layer, L("um", "novo", "dois")).keys()], [0, 2])
  assert.deepEqual([...C.visibleChords(layer, L("", "um", "", "dois")).keys()], [1, 3])
  // A line whose text changed hides only its own chords.
  assert.deepEqual([...C.visibleChords(layer, L("um", "dois!")).keys()], [0])
  // A repeated line takes the shift learned from the entries before it.
  const twin = [
    { line: 0, text: "um", marks: [{ at: 0, name: "Am" }] },
    { line: 3, text: "refrão", marks: [{ at: 0, name: "C" }] },
  ]
  assert.deepEqual(
    [...C.visibleChords(twin, L("", "um", "x", "refrão", "refrão")).keys()],
    [1, 4],
  )
  // Fixing a word in a repeated line must not hide the lines between the twins.
  const chorus = [
    { line: 0, text: "refrão", marks: [{ at: 0, name: "Am" }] },
    { line: 1, text: "verso a", marks: [{ at: 0, name: "G" }] },
    { line: 2, text: "verso b", marks: [{ at: 0, name: "F" }] },
    { line: 3, text: "refrão", marks: [{ at: 0, name: "Am" }] },
  ]
  assert.deepEqual(
    [...C.visibleChords(chorus, L("refrão!", "verso a", "verso b", "refrão")).keys()],
    [1, 2, 3],
  )
  assert.equal(C.visibleChords(null, L("um")).size, 0)
  assert.equal(C.visibleChords(layer, null).size, 0)
})

test("chordSegments cuts the text at each chord", () => {
  assert.deepEqual(C.chordSegments("Acordei com o mar", [{ at: 0, name: "Am" }, { at: 14, name: "G" }]), [
    { chord: "Am", text: "Acordei" },
    { chord: null, text: " com o " },
    { chord: "G", text: "mar" },
  ])
  assert.deepEqual(C.chordSegments("Acordei", [{ at: 3, name: "G" }]), [
    { chord: null, text: "Aco" },
    { chord: "G", text: "rdei" },
  ])
  assert.deepEqual(C.chordSegments("Acordei", [{ at: 0, name: "Am" }, { at: 3, name: "G" }]), [
    { chord: "Am", text: "Aco" },
    { chord: "G", text: "rdei" },
  ])
  assert.deepEqual(C.chordSegments("a b", [{ at: 1, name: "C" }]), [
    { chord: null, text: "a" },
    { chord: "C", text: "\u00a0" },
    { chord: null, text: "b" },
  ])
  assert.deepEqual(C.chordSegments("a🎸b", [{ at: 1, name: "C" }]), [
    { chord: null, text: "a" },
    { chord: "C", text: "🎸b" },
  ])
})

const memory = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }
}

test("a chord draft survives a lyric change and reads the old format", () => {
  const s = memory()
  saveChordDraft("dev-1", "Am\nOlá", s)
  assert.equal(loadChordDraft("dev-1", s), "Am\nOlá")
  assert.equal(loadChordDraft("dev-2", s), null)
  clearChordDraft("dev-1", s)
  assert.equal(loadChordDraft("dev-1", s), null)
  // Written before drafts stopped caring about the lyric: { sheet, base }.
  s.setItem("scoutbangers:chord-draft:dev-1", JSON.stringify({ sheet: "G\nOi", base: "old" }))
  assert.equal(loadChordDraft("dev-1", s), "G\nOi")
})

test("broken storage or a corrupted chord draft never throws", () => {
  const fail = () => { throw new Error("blocked") }
  const broken = { getItem: fail, setItem: fail, removeItem: fail }
  assert.equal(loadChordDraft("dev-1", broken), null)
  saveChordDraft("dev-1", "Am", broken)
  clearChordDraft("dev-1", broken)
  const s = memory()
  for (const bad of ["{nope", "null", "42", JSON.stringify({ sheet: 3, base: "b" }), JSON.stringify({ base: "b" })]) {
    s.setItem("scoutbangers:chord-draft:dev-1", bad)
    assert.equal(loadChordDraft("dev-1", s), null, bad)
  }
})

test("parseSheet reads chords inside the words like the same sheet in two lines", () => {
  const lines = L("Acordei com o mar", "", "Domingo de sol", "Vamos cantar")
  const inline = "A[Am]cordei com o m[G]ar\n\n[F]Domingo de [C]sol\nVamos [Dm]cantar"
  const twoLines = [
    " Am".padEnd(15) + "G",
    "Acordei com o mar",
    "",
    "F".padEnd(11) + "C",
    "Domingo de sol",
    " ".repeat(6) + "Dm",
    "Vamos cantar",
  ].join("\n")
  const read = C.parseSheet(inline, lines)
  assert.deepEqual(read, C.parseSheet(twoLines, lines))
  assert.equal(read.layer.length, 3)
  assert.deepEqual(read.skipped, [])
  assert.ok(C.chordsValid(read.layer))
})

test("parseSheet leaves a bracket that is not a chord alone, and reports a chord-only row", () => {
  const lines = L("Vamos cantar")
  const { layer, skipped } = C.parseSheet("[Refrão]\nVamos [C]cantar\n[G] [D]", lines)
  assert.deepEqual(layer, [{ line: 0, text: "Vamos cantar", marks: [{ at: 6, name: "Dó" }] }])
  // A row without chords that matches nothing is not reported; only chords left without words are.
  assert.deepEqual(skipped.map((s) => s.reason), ["no-lyric"])
})

test("parseSheet writes the notes as they are said in Portugal", () => {
  const lines = L("Vamos cantar todos juntos")
  const names = (sheet) => C.parseSheet(sheet, lines).layer[0].marks.map((m) => m.name)
  // Letters become Dó, Ré, Mi, Fá, Sol, Lá, Si; sharps, flats, the minor sign and the rest are kept.
  assert.deepEqual(names("V[A-]amos [C#m7]cantar [Eb/Bb]todos [G7/B]juntos"), ["Lá-", "Dó#m7", "Mib/Sib", "Sol7/Si"])
  assert.deepEqual(names("A-   C#-7   Bm\nVamos cantar todos juntos"), ["Lá-", "Dó#-7", "Sim"])
  // Already in Portuguese, with or without the accent: kept, or given the accent.
  assert.deepEqual(names("Lám  Sol7  Fa#m/Do  Re\nVamos cantar todos juntos"), ["Lám", "Sol7", "Fá#m/Dó", "Ré"])
  // The note alone (Fadd9 is F with add9, not Fá + dd9).
  assert.deepEqual(names("Fadd9 Dsus4\nVamos cantar todos juntos"), ["Fáadd9", "Résus4"])
  assert.equal(C.toPortuguese("Intro"), "Intro")
})
