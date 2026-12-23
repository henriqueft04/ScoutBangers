import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { LYRICS_ERRORS } from "../src/lib/lyrics-errors.ts"
import { CHORD_ERRORS, CHORD_OVERTAKEN } from "../src/lib/chord-errors.ts"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const migration = read("../../../supabase/migrations/0047_song_chords.sql")
// Refused for reasons the app never lets through (it checks first): it only has its generic message.
const GENERIC = ["Sign in to send chords", "Invalid song", "Invalid chords", "Admins only"]

test("schema.sql carries the chords migration as it is", () => {
  assert.ok(read("../../../supabase/schema.sql").includes(migration.trim()))
})

test("every refusal of the chords database is told to the person, or is deliberately generic", () => {
  const raised = [...migration.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1])
  assert.ok(raised.length >= 9)
  for (const reason of raised) {
    assert.ok(
      reason in LYRICS_ERRORS || reason in CHORD_ERRORS || GENERIC.includes(reason),
      `"${reason}" has no message in lyrics-errors.ts or chord-errors.ts`,
    )
  }
  for (const reason of Object.keys(CHORD_ERRORS)) {
    assert.ok(raised.includes(reason), `chord-errors.ts has "${reason}", the database does not raise it`)
  }
  for (const reason of CHORD_OVERTAKEN) assert.ok(reason in CHORD_ERRORS, reason)
})
