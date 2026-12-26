import assert from "node:assert/strict"
import { test } from "node:test"

import { nextSong } from "../src/lib/next-song.ts"

const any = () => true
const only = (...ids) => (id) => ids.includes(id)
const at = (cursorId, extra) => ({
  list: ["a", "b", "c", "d"],
  cursorId,
  queue: [],
  repeatAll: false,
  ...extra,
})

test("plays in order, queue first, and stops at the end", () => {
  assert.deepEqual(nextSong(at(null), 1, any), { songId: "a" })
  assert.deepEqual(nextSong(at("a"), 1, any), { songId: "b" })
  assert.deepEqual(nextSong(at("a"), -1, any), { songId: "d" })
  assert.equal(nextSong(at("d"), 1, any), null)
  assert.deepEqual(nextSong(at("d", { repeatAll: true }), 1, any), { songId: "a" })
  assert.deepEqual(nextSong(at("a", { queue: [{ songId: "d" }] }), 1, any), {
    songId: "d",
    fromQueue: true,
  })
})

test("passes over songs that can't play", () => {
  assert.deepEqual(nextSong(at("a"), 1, only("a", "d")), { songId: "d" })
  assert.equal(nextSong(at("b"), 1, only("a", "b")), null)
  assert.deepEqual(nextSong(at("c", { repeatAll: true }), 1, only("b", "c")), {
    songId: "b",
  })
  // The only one that plays comes round again.
  assert.deepEqual(nextSong(at("b", { repeatAll: true }), 1, only("b")), { songId: "b" })
  // Nothing plays: gives up instead of going round forever.
  assert.equal(nextSong(at("b", { repeatAll: true }), 1, only()), null)

  const queue = [{ songId: "b" }, { songId: "c" }]
  assert.deepEqual(nextSong(at("a", { queue }), 1, only("c", "d")), {
    songId: "c",
    fromQueue: true,
  })
  assert.deepEqual(nextSong(at("a", { queue }), 1, only("d")), { songId: "d" })
})
