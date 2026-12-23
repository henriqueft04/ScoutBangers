// The Cancioneiro lyrics of every song, found the way the app finds them
// (apps/web/src/lib/lyrics.ts getLyricsFor), so the batch syncs exactly
// the lyrics a listener sees.
//
//   node map-lyrics.mjs SONGS.json LYRICS.json > MAP.json
//
// SONGS.json is /api/songs, LYRICS.json is /api/lyrics. Prints
// {songId: lyricsText} for the songs that have lyrics.
import { readFileSync } from "node:fs"

const [songsFile, lyricsFile] = process.argv.slice(2)
const songs = JSON.parse(readFileSync(songsFile, "utf8"))
const payload = { ...JSON.parse(readFileSync(lyricsFile, "utf8")), fetchedAt: Date.now() }

// The lookup reads its cached copy from localStorage; hand it this one,
// and make sure it never tries to fetch a fresher one.
globalThis.localStorage = {
  getItem: () => JSON.stringify(payload),
  setItem() {},
  removeItem() {},
}
globalThis.fetch = () => Promise.reject(new Error("offline"))

const { getLyricsFor } = await import("../../apps/web/src/lib/lyrics.ts")
const map = {}
for (const song of songs) {
  const text = getLyricsFor(song.title)
  if (text) map[song.id] = text
}
process.stdout.write(JSON.stringify(map))
