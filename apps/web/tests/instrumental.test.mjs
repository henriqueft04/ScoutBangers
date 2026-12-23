import assert from "node:assert/strict"
import test from "node:test"

import {
  hasInstrumental,
  markInstrumentalBroken,
  setInstrumentalOn,
  setInstrumentalSongs,
  subscribeInstrumental,
  wantsInstrumental,
} from "../src/lib/instrumental.ts"
import { instrumentalKey } from "../src/lib/song-catalog.ts"

test("instrumental mode only takes the songs that have one", () => {
  setInstrumentalSongs(["a", "b"])
  assert.equal(wantsInstrumental("a"), false, "off by default")
  setInstrumentalOn(true)
  assert.equal(wantsInstrumental("a"), true)
  assert.equal(wantsInstrumental("c"), false, "no instrumental, plays the song")
  setInstrumentalOn(false)
  assert.equal(wantsInstrumental("a"), false)
})

test("a broken instrumental falls back to the song for the session", () => {
  setInstrumentalSongs(["x"])
  setInstrumentalOn(true)
  markInstrumentalBroken("x")
  assert.equal(hasInstrumental("x"), false)
  assert.equal(wantsInstrumental("x"), false)
  // A fresh song list doesn't bring it back.
  setInstrumentalSongs(["x", "y"])
  assert.equal(hasInstrumental("x"), false)
  assert.equal(hasInstrumental("y"), true)
  setInstrumentalOn(false)
})

test("listeners hear real changes only", () => {
  setInstrumentalSongs(["p"])
  let calls = 0
  const stop = subscribeInstrumental(() => calls++)
  setInstrumentalOn(true)
  setInstrumentalOn(true)
  setInstrumentalSongs(["p"])
  assert.equal(calls, 1)
  setInstrumentalOn(false)
  assert.equal(calls, 2)
  stop()
  setInstrumentalOn(true)
  assert.equal(calls, 2)
  setInstrumentalOn(false)
})

test("instrumentals live in their own folder, apart from the songs", () => {
  assert.equal(instrumentalKey("1n_xz4inTLNTBaQVsm6YXFAlIuzNXBUeF"), "instrumental/1n_xz4inTLNTBaQVsm6YXFAlIuzNXBUeF")
})

import { matchInstrumental } from "../src/lib/song-catalog.ts"

const songs = [
  { id: "s1", name: "Crescer a Brincar - SERRA.mp3" },
  { id: "s2", name: "Sentido Novo – Live (572 Mindelo).mp3" },
  { id: "s3", name: "Hino.mp3" },
  { id: "s4", name: "hino.m4a" },
]

test("an instrumental matches its song by the id the script stored", () => {
  assert.equal(matchInstrumental({ name: "whatever.mp3", songId: "s2" }, songs), "s2")
  // An id that isn't a song (deleted since) falls back to the name.
  assert.equal(matchInstrumental({ name: "Crescer a Brincar - SERRA.mp3", songId: "gone" }, songs), "s1")
})

test("an instrumental dropped by hand matches by name", () => {
  for (const name of [
    "Crescer a Brincar - SERRA.mp3",
    "Crescer a Brincar - SERRA (Instrumental).mp3",
    "crescer a brincar - serra - instrumental.wav",
    "Crescer a Brincar – SERRA [instrumental].mp3",
  ]) {
    assert.equal(matchInstrumental({ name }, songs), "s1", name)
  }
  assert.equal(matchInstrumental({ name: "Sentido Novo - Live (572 Mindelo) (Instrumental).mp3" }, songs), "s2")
})

test("a name that fits no song, or two, matches none", () => {
  assert.equal(matchInstrumental({ name: "Outra coisa (Instrumental).mp3" }, songs), null)
  assert.equal(matchInstrumental({ name: "Hino (Instrumental).mp3" }, songs), null)
  assert.equal(matchInstrumental({ name: "(Instrumental).mp3" }, songs), null)
})
