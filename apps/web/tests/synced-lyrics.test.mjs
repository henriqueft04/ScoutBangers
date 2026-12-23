import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import * as L from "../src/lib/synced-lyrics.ts"
import { LYRICS_ERRORS, OVERTAKEN } from "../src/lib/lyrics-errors.ts"
import { clearDraft, fingerprint, isStale, loadDraft, saveDraft } from "../src/lib/lyrics-draft.ts"

const lines = (...xs) => xs.map(([t, text]) => ({ t, text }))

test("textToLines normalises pasted text", () => {
  assert.deepEqual(
    L.textToLines("\r\n\r\n  um \r\n\tdois\t\r\n\r\n\r\ntrês\r\n\r\n"),
    lines([null, "um"], [null, "dois"], [null, ""], [null, "três"]))
})

const previous = lines([1, "um"], [2, "dos"], [null, ""], [3, "três"])

test("a typo fix keeps every mark", () => {
  assert.deepEqual(L.textToLines("um\ndois\n\ntrês", previous),
    lines([1, "um"], [2, "dois"], [null, ""], [3, "três"]))
})

test("an added line keeps only the marks before it", () => {
  assert.deepEqual(L.textToLines("um\nnovo\ndos\n\ntrês", previous),
    lines([1, "um"], [null, "novo"], [null, "dos"], [null, ""], [null, "três"]))
})

// The same cases run against the database: supabase/tests/0046_song_lyrics.test.sql.
const cases = JSON.parse(readFileSync(new URL("./lyrics-kind-cases.json", import.meta.url), "utf8"))
for (const c of cases) {
  test(`lyricsKind: ${c.name}`, () => {
    const l = c.repeat ? Array.from({ length: c.repeat }, () => c.line) : c.lines
    assert.equal(L.lyricsKind(l), c.kind)
  })
}

test("currentLineIndex works in both directions", () => {
  const l = lines([5, "a"], [null, ""], [10, "b"])
  assert.deepEqual([0, 5, 9.9, 10, 6].map((p) => L.currentLineIndex(l, p)), [-1, 0, 0, 2, 0])
})

test("markNext skips blanks and never goes backwards", () => {
  const empty = lines([null, "a"], [null, ""], [null, "b"])
  const one = L.markNext(empty, 12.3456)
  const two = L.markNext(one, 4)
  assert.deepEqual(two, lines([12.35, "a"], [null, ""], [12.35, "b"]))
  assert.deepEqual(L.markNext(two, 20), two)
  assert.equal(empty[0].t, null)
})

test("unmarkLast removes one mark and says where to rewind to", () => {
  const first = L.unmarkLast(lines([12, "a"], [null, ""], [15, "b"]))
  assert.deepEqual(first, { lines: lines([12, "a"], [null, ""], [null, "b"]), seekTo: 12 })
  const second = L.unmarkLast(first.lines)
  assert.equal(second.seekTo, 9)
  assert.equal(L.unmarkLast(second.lines).seekTo, null)
})

const memory = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }
}

test("a half-marked draft survives a round trip", () => {
  const s = memory()
  const draft = { text: "a\nb", lines: lines([1, "a"], [null, "b"]) }
  saveDraft("dev-1", draft, s)
  assert.deepEqual(loadDraft("dev-1", s), draft)
  assert.equal(loadDraft("dev-2", s), null)
  clearDraft("dev-1", s)
  assert.equal(loadDraft("dev-1", s), null)
})

test("broken storage or a corrupted draft never throws", () => {
  const fail = () => { throw new Error("blocked") }
  const broken = { getItem: fail, setItem: fail, removeItem: fail }
  assert.equal(loadDraft("dev-1", broken), null)
  saveDraft("dev-1", { text: "a", lines: null }, broken)
  clearDraft("dev-1", broken)
  const s = memory()
  s.setItem("scoutbangers:lyrics-draft:dev-1", "{nope")
  assert.equal(loadDraft("dev-1", s), null)
})

test("linesToText, clearMarks and nextUnmarkedIndex", () => {
  const l = lines([1, "a"], [null, ""], [null, "b"])
  assert.equal(L.linesToText(l), "a\n\nb")
  assert.equal(L.nextUnmarkedIndex(l), 2)
  assert.equal(L.nextUnmarkedIndex(lines([1, "a"], [null, ""])), -1)
  assert.deepEqual(L.clearMarks(l), lines([null, "a"], [null, ""], [null, "b"]))
  assert.equal(l[0].t, 1)
})

test("a draft with the wrong shape is ignored", () => {
  const s = memory()
  s.setItem("scoutbangers:lyrics-draft:dev-1", JSON.stringify({ text: "a", lines: "oops" }))
  assert.equal(loadDraft("dev-1", s), null)
  // Lines that aren't lines would crash the editor on every open.
  for (const bad of [[null], [{ t: 1 }], [{ t: "1", text: "a" }]]) {
    s.setItem("scoutbangers:lyrics-draft:dev-1", JSON.stringify({ text: "a", lines: bad }))
    assert.equal(loadDraft("dev-1", s), null)
  }
})

test("an instrumental can be the current line", () => {
  const l = lines([5, "a"], [8, ""], [20, "b"])
  assert.deepEqual([4, 5, 8, 19.9, 20].map((p) => L.currentLineIndex(l, p)), [-1, 0, 1, 1, 2])
})

test("markPause uses the blank line before the next sung line, or adds one", () => {
  const blank = lines([5, "a"], [null, ""], [null, "b"])
  assert.deepEqual(L.pauseSpot(blank), { index: 1, insert: false })
  assert.deepEqual(L.markPause(blank, 8.126), lines([5, "a"], [8.13, ""], [null, "b"]))
  const none = lines([5, "a"], [null, "b"])
  assert.deepEqual(L.pauseSpot(none), { index: 1, insert: true })
  assert.deepEqual(L.markPause(none, 9), lines([5, "a"], [9, ""], [null, "b"]))
  assert.equal(none.length, 2)
})

test("markPause after the last line is the outro", () => {
  assert.deepEqual(L.markPause(lines([5, "a"], [7, "b"]), 30), lines([5, "a"], [7, "b"], [30, ""]))
})

test("markPause needs a marked line, once per spot, and never goes backwards", () => {
  assert.equal(L.pauseSpot(lines([null, "a"], [null, "b"])), null)
  const fresh = lines([null, "a"])
  assert.equal(L.markPause(fresh, 3), fresh)
  const once = L.markPause(lines([5, "a"], [null, "b"]), 9)
  assert.equal(L.pauseSpot(once), null)
  assert.equal(L.markPause(once, 12), once)
  const outro = L.markPause(lines([5, "a"]), 9)
  assert.equal(L.markPause(outro, 20), outro)
  assert.equal(L.markPause(lines([5, "a"], [null, "b"]), 2)[1].t, 5)
})

test("unmarkLast also undoes an instrumental", () => {
  assert.deepEqual(L.unmarkLast(lines([5, "a"], [9, ""], [null, "b"])),
    { lines: lines([5, "a"], [null, ""], [null, "b"]), seekTo: 6 })
})

const withPauses = lines([1, "um"], [2, "dois"], [4, ""], [6, "três"], [9, ""])

test("a typo fix keeps the instrumentals, the one after the last line too", () => {
  assert.deepEqual(L.textToLines("um\ndois!\n\ntrês\n", withPauses),
    lines([1, "um"], [2, "dois!"], [4, ""], [6, "três"], [9, ""]))
})

test("an added line keeps the instrumentals only before it", () => {
  assert.deepEqual(L.textToLines("um\nnovo\ndois\n\ntrês", withPauses),
    lines([1, "um"], [null, "novo"], [null, "dois"], [null, ""], [null, "três"]))
  assert.deepEqual(L.textToLines("um\n\ndois\ntrês\n", withPauses),
    lines([1, "um"], [null, ""], [2, "dois"], [6, "três"], [9, ""]))
})

test("deleting the blank line drops its instrumental", () => {
  assert.deepEqual(L.textToLines("um\ndois\ntrês\n", withPauses),
    lines([1, "um"], [2, "dois"], [6, "três"], [9, ""]))
})

test("deleting the blank line after the last line drops that instrumental too", () => {
  assert.deepEqual(L.textToLines("um\ndois\n\ntrês", withPauses),
    lines([1, "um"], [2, "dois"], [4, ""], [6, "três"]))
})

test("an instrumental never takes a lyric past the line limit", () => {
  const sungOnly = Array.from({ length: 300 }, (_, i) => ({ t: i, text: "a" }))
  assert.equal(L.pauseSpot(sungOnly), null)
  assert.equal(L.markPause(sungOnly, 400), sungOnly)
  // A blank line already there is reused, so the count doesn't grow.
  const reuse = [
    ...Array.from({ length: 150 }, (_, i) => ({ t: i, text: "a" })),
    { t: null, text: "" },
    ...Array.from({ length: 149 }, () => ({ t: null, text: "a" })),
  ]
  assert.deepEqual(L.pauseSpot(reuse), { index: 150, insert: false })
  assert.equal(L.markPause(reuse, 200).length, 300)
})

test("a draft is stale once the approved lyrics are not the ones it started from", () => {
  const a = lines([null, "um"], [null, "dois"])
  const b = lines([null, "um"], [null, "dois!"])
  assert.equal(fingerprint(a), fingerprint(lines([null, "um"], [null, "dois"])))
  assert.notEqual(fingerprint(a), fingerprint(b))
  assert.notEqual(fingerprint(null), fingerprint(a))
  const draft = { text: "um\ndois", lines: null, base: fingerprint(a) }
  assert.equal(isStale(draft, fingerprint(a)), false)
  assert.equal(isStale(draft, fingerprint(b)), true)
  assert.equal(isStale(draft, fingerprint(null)), true)
  // Drafts saved before this existed have no base: taken as current.
  assert.equal(isStale({ text: "um", lines: null }, fingerprint(b)), false)
})

test("undoing an instrumental that added its own blank line takes the blank away", () => {
  const l = lines([5, "a"], [9, ""], [null, "b"])
  assert.deepEqual(L.unmarkLast(l, 1), { lines: lines([5, "a"], [null, "b"]), seekTo: 6 })
  // A blank that was already there stays, and so does one that is not the latest mark.
  assert.deepEqual(L.unmarkLast(l).lines, lines([5, "a"], [null, ""], [null, "b"]))
  assert.deepEqual(L.unmarkLast(lines([5, "a"], [9, ""], [12, "b"]), 1).lines, lines([5, "a"], [9, ""], [null, "b"]))
  const outro = lines([5, "a"], [30, ""])
  assert.deepEqual(L.unmarkLast(outro, 1).lines, lines([5, "a"]))
})

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const migration = read("../../../supabase/migrations/0046_song_lyrics.sql")

test("the database rules use the same limits as the app", () => {
  const sql = (re) => [...migration.matchAll(re)].map((m) => Number(m[1]))
  assert.deepEqual(sql(/not between 1 and (\d+)/g), [L.LYRICS_LIMITS.maxLines])
  assert.deepEqual(sql(/length\(line ->> 'text'\) > (\d+)/g), [L.LYRICS_LIMITS.maxLineChars])
  assert.deepEqual(sql(/t > (\d+)/g), [L.LYRICS_LIMITS.maxSeconds, L.LYRICS_LIMITS.maxSeconds])
})

test("schema.sql carries the migration as it is", () => {
  assert.ok(read("../../../supabase/schema.sql").includes(migration.trim()))
})

// The database refuses with these; the app has nothing better to say than its generic message.
const GENERIC = ["Sign in to send lyrics", "Invalid song", "Invalid lyrics", "Admins only"]

test("every refusal of the database is told to the person, or is deliberately generic", () => {
  const raised = [...migration.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1])
  assert.ok(raised.length >= 10)
  for (const reason of raised) {
    assert.ok(reason in LYRICS_ERRORS || GENERIC.includes(reason), `"${reason}" has no message in lyrics-errors.ts`)
  }
  for (const reason of Object.keys(LYRICS_ERRORS)) {
    assert.ok(raised.includes(reason), `lyrics-errors.ts has "${reason}", the database does not raise it`)
  }
  for (const reason of OVERTAKEN) assert.ok(reason in LYRICS_ERRORS, reason)
})

// 0048 replaces the two functions so a synced song takes new synchronisations.
const resync = read("../../../supabase/migrations/0048_lyrics_resync.sql")

test("schema.sql carries the re-sync migration as it is", () => {
  assert.ok(read("../../../supabase/schema.sql").includes(resync.trim()))
})

test("the re-sync migration refuses only with reasons the app can tell", () => {
  const raised = [...resync.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1])
  assert.ok(raised.length >= 8)
  for (const reason of raised) {
    assert.ok(reason in LYRICS_ERRORS || GENERIC.includes(reason), `"${reason}" has no message in lyrics-errors.ts`)
  }
  assert.ok(!raised.includes("Lyrics already synced"))
})

// What speech recognition heard, timed; a person then fixes words and line cuts.
const heard = lines(
  [10, "noite cai e o medo ven"], [14, "tumulto que sedus"], [null, ""],
  [20, "das trevas chorre fa"], [24, "imensidao no mar"], [30, ""],
  [40, "a luz que te da a vida"])

test("realign: joined lines keep the time of the first", () => {
  const out = L.textToLines("Noite cai e o medo vem, tumulto que seduz\n\nDas trevas corre\nImensidão no mar\n\nA luz que te dá a vida",
    heard, { realign: true })
  assert.deepEqual(out.map((l) => l.t), [10, null, 20, 24, 30, 40])
  assert.equal(L.lyricsKind(out), "synced")
})

test("realign: a split line starts its second half later, never earlier", () => {
  const out = L.textToLines("Noite cai\ne o medo vem\ntumulto que seduz\n\nDas trevas corre\nImensidão no mar\n\nA luz que te dá a vida",
    heard, { realign: true })
  const t = out.map((l) => l.t)
  assert.equal(t[0], 10)
  assert.ok(t[1] > 10 && t[1] < 14, `second half at ${t[1]}`)
  assert.equal(t[2], 14)
  assert.equal(L.lyricsKind(out), "synced")
})

test("realign: a line with nothing in common sits between its neighbours", () => {
  const out = L.textToLines("Noite cai e o medo vem\nxxx yyy\ntumulto que seduz\n\nDas trevas corre\nImensidão no mar\n\nA luz que te dá a vida",
    heard, { realign: true })
  assert.equal(out[1].t, 12)
  assert.equal(L.lyricsKind(out), "synced")
})

test("realign: unrelated text is left to be marked by hand", () => {
  assert.equal(L.realignMarks(lines([null, "outra cantiga qualquer"], [null, "sem nada a ver"]), heard), null)
  // Without the option an added line still keeps only the marks before it.
  assert.deepEqual(L.textToLines("um\nnovo\ndos\n\ntrês", previous).map((l) => l.t), [1, null, null, null, null])
})
