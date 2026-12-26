import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

// The app's modules import each other the bundler's way, without `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    next(
      context.parentURL?.includes("/src/lib/") && /^\.\/[\w-]+$/.test(specifier)
        ? `${specifier}.ts`
        : specifier,
      context
    ),
  load: (url, context, next) => {
    const result = next(url, context)
    return url.endsWith("/audio-url.ts")
      ? { ...result, source: String(result.source).replaceAll("import.meta.env", "({})") }
      : result
  },
})

const { downloadSong, refreshStaleDownloads } = await import("../src/lib/audio-cache.ts")

const entries = new Map()
const cache = {
  match: async (key) => entries.get(key.url ?? key)?.clone(),
  put: async (key, response) => void entries.set(key, response),
  delete: async (key) => entries.delete(key),
  keys: async () => [...entries.keys()].map((url) => ({ url })),
}
globalThis.self = globalThis
globalThis.caches = { open: async () => cache }

const url = "https://audio.scoutbangers.com/song"
// The tests below replace `fetch`.
const fetchBlob = globalThis.fetch
const stored = async () => (await cache.match(url))?.text()
const manifest = new Map([["song", "new"]])

test("a changed song replaces the downloaded copy only once it has arrived whole", async () => {
  entries.set(url, new Response("old bytes", { headers: { "X-Modified-Time": "old" } }))

  // The connection drops halfway through the new file.
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("new "))
          controller.error(new TypeError("network error"))
        },
      })
    )
  await refreshStaleDownloads(manifest)
  assert.equal(await stored(), "old bytes")

  // The service worker answers a song's own address with the downloaded copy.
  globalThis.fetch = async (key) => (await cache.match(key)) ?? new Response("new bytes")
  await refreshStaleDownloads(manifest)
  assert.equal(await stored(), "new bytes")
})

test("a copy replaced while it was being read is not the one that plays", async () => {
  const { invalidateResolvedSrc, resolveAudioSrc } = await import("../src/lib/audio-url.ts")
  const old = new Response("old bytes")
  old.clone = () => ({
    blob: async () => {
      entries.set(url, new Response("new bytes"))
      invalidateResolvedSrc("song")
      return new Blob(["old bytes"])
    },
  })
  invalidateResolvedSrc("song")
  entries.set(url, old)
  const src = await resolveAudioSrc("song")
  assert.equal(await (await fetchBlob(src)).text(), "new bytes")
})

test("a downloaded copy that won't decode is only given up when there is a network", async () => {
  const { shouldStreamInstead } = await import("../src/lib/audio-url.ts")
  const setOnline = (onLine) =>
    Object.defineProperty(globalThis, "navigator", { value: { onLine }, configurable: true })

  setOnline(false)
  assert.equal(shouldStreamInstead("blob:x", 4), false)
  setOnline(true)
  assert.equal(shouldStreamInstead("blob:x", 4), true)
  assert.equal(shouldStreamInstead("blob:x", 3), true)
  assert.equal(shouldStreamInstead("blob:x", 2), false, "network error")
  assert.equal(shouldStreamInstead(url, 4), false, "already the stream")
})

test("each downloaded song is read once, one at a time, however many ask", async () => {
  const { evictAll, inspectCache } = await import("../src/lib/audio-cache.ts")
  const { peekResolvedSrc, preResolveAudioSrcs } = await import("../src/lib/audio-url.ts")
  const ids = ["a", "b", "c"]
  const versions = new Map([["a", "1"], ["b", "2"], ["c", "1"], ["not-downloaded", "1"]])
  for (const id of ids) {
    entries.set(`https://audio.scoutbangers.com/${id}`, new Response(id, { headers: { "X-Modified-Time": "1" } }))
  }
  const { match } = cache
  const reads = []
  let reading = 0
  let together = 0
  cache.match = async (key) => {
    const found = await match(key)
    if (!found) return undefined
    reads.push(key.url ?? key)
    together = Math.max(together, ++reading)
    await new Promise((resolve) => setTimeout(resolve, 2))
    reading--
    return found
  }
  const [, , first, second] = await Promise.all([
    preResolveAudioSrcs([...versions.keys()]),
    preResolveAudioSrcs([...versions.keys()]),
    inspectCache(versions),
    inspectCache(versions),
  ])
  globalThis.fetch = async () => new Response("new")
  await downloadSong("a", "1")
  assert.equal(reads.length, ids.length, "downloading looks at what is known")
  cache.match = match
  assert.equal(together, 1)
  assert.deepEqual([...first.cachedIds], ids)
  assert.deepEqual([...second.staleIds], [["b", "2"]])

  globalThis.caches.delete = async () => entries.clear()
  await evictAll()
  assert.equal((await inspectCache(versions)).cachedIds.size, 0)
  assert.equal(peekResolvedSrc("a"), "https://audio.scoutbangers.com/a")
})

test("a full device is named as the reason a download failed", async () => {
  const { put } = cache
  cache.put = async () => {
    throw new DOMException("full", "QuotaExceededError")
  }
  globalThis.fetch = async () => new Response("bytes")
  await assert.rejects(downloadSong("other", "m"), { message: /espaço livre/ })
  cache.put = put
})
