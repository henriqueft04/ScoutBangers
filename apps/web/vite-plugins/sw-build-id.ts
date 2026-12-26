import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"

/**
 * Stamps dist/sw.js with a build id. A browser only installs a new service
 * worker when the bytes of /sw.js change, and the open app only reloads onto
 * a new deploy once that happens (see src/lib/register-sw.ts). public/sw.js
 * rarely changes, so without this a deploy that touches only the app code
 * never reached an app left open in the background.
 *
 * Also lists the build's assets, which the worker stores as a whole so every
 * page works offline, visited or not.
 */
export function swBuildId(): Plugin {
  let outDir = "dist"
  return {
    name: "sw-build-id",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const file = path.join(outDir, "sw.js")
      let source: string
      try {
        source = readFileSync(file, "utf8")
      } catch {
        return
      }
      const id = `${Date.now().toString(36)}`
      const assets = readdirSync(path.join(outDir, "assets"))
        // The debug console, only loaded on request.
        .filter((name) => !name.startsWith("eruda-"))
        .map((name) => `/assets/${name}`)
      writeFileSync(
        file,
        `// build ${id}\nself.__BUILD_ASSETS = ${JSON.stringify(assets)}\n${source}`
      )
    },
  }
}
