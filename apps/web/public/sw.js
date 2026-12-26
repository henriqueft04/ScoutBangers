/*
 * Service worker for ScoutBangers.
 *
 *  - Caches the static app shell so the UI loads instantly on warm visits.
 *  - Intercepts requests to audio.scoutbangers.com (R2, cross-origin —
 *    see AUDIO_HOST below):
 *      * If the song has been explicitly downloaded into `AUDIO_CACHE`,
 *        serve it from disk — including byte-range responses synthesised
 *        from the cached blob — so playback is instant and works offline.
 *      * Otherwise, pass through to the network so R2 handles the
 *        request normally.
 *  - The audio cache is populated only by `audio-cache.ts`'s download
 *    manager. We never auto-cache streamed bytes (that would silently
 *    fill storage with partial blobs).
 */

const SHELL_CACHE = "scoutbangers-shell-v4"
const AUDIO_CACHE = "scoutbangers-audio-v2"
const AUDIO_HOST = "audio.scoutbangers.com"
/** This build's files under /assets/, listed by vite-plugins/sw-build-id.ts. */
const BUILD_ASSETS = self.__BUILD_ASSETS || []
/** Where the active build keeps that list, for the next one to read. */
const BUILD_LIST = "/build-assets.json"
const PRECACHE = [
  "/theme-boot.js",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/icon-header.png",
  "/apple-touch-icon.png",
  "/images/wrapped/dia1.jpg",
  "/images/wrapped/hoje.jpg",
]

// All or nothing: if any part of the new version can't be fetched, install
// fails, and the previous worker and its complete shell stay in charge.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      // "/", not "/index.html": the host redirects that one, and browsers
      // refuse a redirected response as the answer to a navigation.
      const index = await fetch("/", { cache: "no-cache" })
      if (!index.ok) throw new Error(`index: ${index.status}`)
      const html = await index.clone().text()
      const used = html.match(/\/assets\/[^"']+/g) || []
      if (used.some((url) => !BUILD_ASSETS.includes(url))) {
        throw new Error("index.html is from another build")
      }

      await Promise.all(
        BUILD_ASSETS.map(async (url) => {
          // Hashed names: a file kept from the last build is the same file.
          if (!(await cache.match(url)) && !(await addAsset(cache, url))) {
            throw new Error(`missing ${url}`)
          }
        })
      )
      // Icons and the like: the app works without them.
      await Promise.all(
        PRECACHE.map((url) => addAsset(cache, url).catch(() => undefined))
      )
      // Last, so a stored index.html always has all its files.
      await cache.put("/index.html", index)
      await self.skipWaiting()
    })()
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
      // Keep the previous build's files too: its page may still be open (it
      // isn't reloaded in the middle of a song) and need them.
      const cache = await caches.open(SHELL_CACHE)
      const previous = await cache.match(BUILD_LIST)
      const keep = [...BUILD_ASSETS, ...(previous ? await previous.json() : [])]
      for (const request of await cache.keys()) {
        const { pathname } = new URL(request.url)
        if (pathname.startsWith("/assets/") && !keep.includes(pathname)) {
          await cache.delete(request)
        }
      }
      await cache.put(BUILD_LIST, new Response(JSON.stringify(BUILD_ASSETS)))
      await self.clients.claim()
    })()
  )
})

/**
 * Whether a response is really the asset asked for. The host answers a
 * missing file with index.html and a 200; kept, that would break the app
 * until the cache is cleared.
 */
function isAsset(response) {
  const type = response.headers.get("Content-Type") || ""
  return response.ok && !type.includes("text/html")
}

/** Fetch and store `url`; false when there is no such asset. */
async function addAsset(cache, url) {
  const response = await fetch(url)
  if (!isAsset(response)) return false
  await cache.put(url, response)
  return true
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET") return

  const url = new URL(request.url)

  // Audio: cache-first via the explicit-download cache, network fallback.
  // Songs are served from R2 at audio.scoutbangers.com — cross-origin —
  // and that's the URL `audio-cache.ts` stores them under, so we match
  // against the host, not a same-origin path.
  if (url.host === AUDIO_HOST) {
    event.respondWith(handleAudioRequest(request))
    return
  }

  // Song manifest: network-first with cache fallback so the list is
  // available offline. Bust requests (with ?bust=) always go to network.
  if (url.pathname === "/api/songs" && !url.searchParams.has("bust")) {
    event.respondWith(handleSongsRequest(request))
    return
  }

  // Other API calls always go to network so Range / freshness work.
  if (url.pathname.startsWith("/api/")) return

  // Network-first for navigations so deploys propagate immediately.
  // Offline: fall back to any cached HTML shell we have.
  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request))
    return
  }

  // Cache-first for same-origin static assets, with offline-safe fallback.
  if (url.origin === self.location.origin) {
    event.respondWith(handleAsset(request))
  }
})

async function handleSongsRequest(request) {
  try {
    const response = await fetchWithTimeout(request, 5000)
    if (response && response.ok) {
      const copy = response.clone()
      caches
        .open(SHELL_CACHE)
        .then((cache) => cache.put("/api/songs", copy))
        .catch(() => undefined)
    }
    return response
  } catch {
    const cached = await caches.match("/api/songs")
    return cached || Response.error()
  }
}

async function handleNavigation(request) {
  // If the browser already knows it's offline, skip the network entirely
  // — otherwise fetch can stall for seconds before rejecting, which on
  // an SPA route change shows up as a hang.
  if (self.navigator && self.navigator.onLine === false) {
    return (await cachedShell()) || offlineFallback()
  }
  try {
    // Always bypass the browser HTTP cache for navigation so a new deploy
    // is picked up on the very first refresh, not after the cache expires.
    const networkRequest = new Request(request.url, {
      cache: "no-cache",
      headers: request.headers,
    })
    // Race the network against a short timeout so flaky connectivity
    // falls through to the cached shell quickly.
    // Not stored: only install does that, once the page's files are too.
    return await fetchWithTimeout(networkRequest, 3000)
  } catch {
    return (await cachedShell()) || offlineFallback()
  }
}

async function cachedShell() {
  const cache = await caches.open(SHELL_CACHE)
  return cache.match("/index.html")
}

function offlineFallback() {
  return new Response(
    "<!doctype html><meta charset=utf-8><title>Offline</title><body style=\"font-family:sans-serif;padding:2rem\"><h1>Offline</h1><p>Não foi possível carregar a aplicação. Liga-te à internet pelo menos uma vez para guardar a app para uso offline.</p></body>",
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  )
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms)
    fetch(request).then(
      (res) => {
        clearTimeout(timer)
        resolve(res)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

async function handleAsset(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  try {
    const response = await fetch(request)
    if (isAsset(response)) {
      const copy = response.clone()
      caches
        .open(SHELL_CACHE)
        .then((cache) => cache.put(request, copy))
        .catch(() => undefined)
    }
    return response
  } catch {
    // Offline and uncached — let the browser fail naturally rather
    // than surfacing chrome's full-page "unavailable" error for what
    // is usually a non-critical asset (font, image, etc.).
    return Response.error()
  }
}

async function handleAudioRequest(request) {
  // Cache lookup uses URL only (Range header would defeat the match).
  const cacheKey = new Request(request.url, { method: "GET" })
  const cache = await caches.open(AUDIO_CACHE)
  const cached = await cache.match(cacheKey, { ignoreVary: true })

  if (!cached) {
    // Not downloaded — pass through.
    return fetch(request)
  }

  const range = request.headers.get("Range")
  if (!range) {
    // Full-file request: clone-and-return the cached response so the
    // caller can read its body without consuming our cache entry.
    return cached.clone()
  }

  // Parse "bytes=START-END". Either bound may be omitted (open ranges).
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match) return cached.clone()

  const blob = await cached.blob()
  const total = blob.size
  const start = match[1] ? parseInt(match[1], 10) : 0
  const end = match[2] ? parseInt(match[2], 10) : total - 1
  if (
    Number.isNaN(start) ||
    Number.isNaN(end) ||
    start >= total ||
    start > end
  ) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${total}` },
    })
  }
  const slice = blob.slice(start, end + 1)
  return new Response(slice, {
    status: 206,
    headers: {
      "Content-Type":
        cached.headers.get("Content-Type") || "audio/mpeg",
      "Content-Length": String(slice.size),
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
      "X-Modified-Time": cached.headers.get("X-Modified-Time") || "",
    },
  })
}
