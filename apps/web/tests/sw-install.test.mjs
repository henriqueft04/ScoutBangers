import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8")
const page = (js) =>
  new Response(`<script src="${js}"></script>`, { headers: { "Content-Type": "text/html" } })
const script = () => new Response("js", { headers: { "Content-Type": "text/javascript" } })

/** Runs `event` of the worker of a build whose files are `assets`; true if it succeeds. */
async function run(event, entries, assets, host) {
  const listeners = {}
  const cache = {
    match: async (key) => entries.get(key)?.clone(),
    put: async (key, response) => void entries.set(key, response),
    keys: async () => [...entries.keys()].map((key) => ({ url: `https://app${key}` })),
    delete: async ({ url }) => entries.delete(new URL(url).pathname),
  }
  const self = {
    __BUILD_ASSETS: assets,
    addEventListener: (type, listener) => (listeners[type] = listener),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  }
  vm.runInNewContext(source, {
    self,
    caches: { open: async () => cache, keys: async () => [] },
    URL,
    Response,
    fetch: async (url) => host(url),
  })
  let done
  listeners[event]({ waitUntil: (promise) => (done = promise) })
  return done.then(
    () => true,
    () => false
  )
}

const install = (...args) => run("install", ...args)

test("a new version replaces the shell only when all of it was stored", async () => {
  const entries = new Map()
  const shell = async () => (await entries.get("/index.html")?.clone().text()) ?? ""

  const v1 = (url) => (url === "/" ? page("/assets/v1.js") : script())
  assert.equal(await install(entries, ["/assets/v1.js", "/assets/page1.js"], v1), true)
  assert.match(await shell(), /v1\.js/)
  assert.ok(entries.has("/assets/page1.js"), "pages not visited yet are stored too")

  const v2 = ["/assets/v2.js", "/assets/page2.js"]
  // A missing file is answered with index.html and a 200.
  const missing = (url) =>
    url === "/" || url === "/assets/page2.js" ? page("/assets/v2.js") : script()
  assert.equal(await install(entries, v2, missing), false)
  assert.equal(entries.has("/assets/page2.js"), false)

  const dropped = (url) => {
    if (url === "/assets/page2.js") throw new TypeError("network error")
    return url === "/" ? page("/assets/v2.js") : script()
  }
  assert.equal(await install(entries, v2, dropped), false)
  // The host still answers with the page of another build.
  assert.equal(await install(entries, v2, v1), false)

  assert.match(await shell(), /v1\.js/)
  assert.ok(entries.has("/assets/v1.js"))
})

test("a page of the previous version still open keeps its files; older ones go", async () => {
  const entries = new Map()
  for (const v of ["v1", "v2", "v3"]) {
    const assets = [`/assets/${v}.js`, "/assets/shared.js"]
    const host = (url) => (url === "/" ? page(assets[0]) : script())
    assert.equal(await install(entries, assets, host), true)
    assert.equal(await run("activate", entries, assets, host), true)
  }
  const kept = [...entries.keys()].filter((key) => key.startsWith("/assets/"))
  assert.deepEqual(kept.sort(), ["/assets/shared.js", "/assets/v2.js", "/assets/v3.js"])
})
