import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"

/**
 * Stamps dist/sw.js with a build id. A browser only installs a new service
 * worker when the bytes of /sw.js change, and the open app only reloads onto
 * a new deploy once that happens (see src/lib/register-sw.ts). public/sw.js
 * rarely changes, so without this a deploy that touches only the app code
 * never reached an app left open in the background.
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
      writeFileSync(file, `// build ${id}\n${source}`)
    },
  }
}
