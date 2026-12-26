import assert from "node:assert/strict"
import { test } from "node:test"

import { clearPlaylistCaches, getCached, getStaleCached, setCached } from "../src/lib/storage.ts"

// Like the real thing: the entries are the object's own keys.
let room = Infinity
const localStorage = Object.create({
  getItem: (key) => (Object.hasOwn(localStorage, key) ? localStorage[key] : null),
  setItem: (key, value) => {
    if (!Object.hasOwn(localStorage, key) && Object.keys(localStorage).length >= room) throw new Error("QuotaExceededError")
    localStorage[key] = String(value)
  },
  removeItem: (key) => delete localStorage[key],
})
globalThis.window = { localStorage }

test("an expired entry is not fresh, but stays available as an offline fallback", () => {
  localStorage.setItem("k", JSON.stringify({ value: ["song"], expiresAt: Date.now() - 1 }))

  assert.equal(getCached("k"), null)
  // The exact fallback the screens use.
  assert.deepEqual(getCached("k") ?? getStaleCached("k"), ["song"])
})

test("when storage is full, the oldest expired entry makes room and nothing else goes", () => {
  localStorage.setItem("scoutbangers:old", JSON.stringify({ value: 1, expiresAt: 1 }))
  localStorage.setItem("scoutbangers:songs", JSON.stringify({ value: 4, expiresAt: 2 }))
  setCached("scoutbangers:fresh", 2, 60_000)
  localStorage.setItem("scoutbangers:chunk-reload", "1")
  localStorage.setItem("sb-x-auth-token", "{}")
  room = Object.keys(localStorage).length

  setCached("scoutbangers:new", 3, 60_000)
  room = Infinity
  assert.equal(getCached("scoutbangers:new"), 3)
  assert.equal(getStaleCached("scoutbangers:old"), null)
  assert.equal(getStaleCached("scoutbangers:songs"), 4)
  assert.equal(getCached("scoutbangers:fresh"), 2)
  assert.equal(localStorage.getItem("scoutbangers:chunk-reload"), "1")
  assert.equal(localStorage.getItem("sb-x-auth-token"), "{}")
})

test("signing out forgets the playlists and keeps the rest", () => {
  const playlists = ["playlist:1", "playlists:u", "playlist-collaborators:1", "saved-playlists:u", "favorites:u"]
  for (const key of playlists) setCached(`scoutbangers:${key}`, 1, 60_000)
  setCached("scoutbangers:songs", 1, 60_000)
  clearPlaylistCaches()
  for (const key of playlists) assert.equal(getStaleCached(`scoutbangers:${key}`), null)
  assert.equal(getCached("scoutbangers:songs"), 1)
})
