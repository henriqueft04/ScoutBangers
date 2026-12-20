import assert from "node:assert/strict"
import test from "node:test"

import { coverScene, sceneTint } from "../src/lib/cover-scene.ts"

const titles = Array.from({ length: 200 }, (_, i) =>
  [`Hino ${i}`, `Canção da Fogueira ${i}`, `Ronda ${i} - Acampamento`][i % 3]
)

test("the same title always draws the same scene", () => {
  assert.deepEqual(coverScene("Crescer a Brincar"), coverScene("Crescer a Brincar"))
  assert.equal(sceneTint("Fiat"), sceneTint("Fiat"))
})

test("different titles draw different scenes", () => {
  const seen = new Set(titles.map((t) => JSON.stringify(coverScene(t))))
  assert.equal(seen.size, titles.length)
  // Even the sky colours alone barely repeat.
  const skies = new Set(titles.map((t) => coverScene(t).sky.join()))
  assert.ok(skies.size >= 190, `${skies.size} skies`)
})

test("every path is drawable", () => {
  for (const t of titles) {
    const scene = coverScene(t)
    for (const { d } of [...scene.ridges, ...scene.trees]) {
      assert.ok(!/NaN|Infinity|undefined/.test(d), d)
    }
    assert.ok(Number.isFinite(scene.orb.x) && Number.isFinite(scene.orb.r))
  }
})
