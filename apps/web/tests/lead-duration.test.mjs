import assert from "node:assert/strict"
import { test } from "node:test"

import { leadDuration } from "../src/lib/lead-duration.ts"

test("a song still loading is not about to end", () => {
  assert.equal(leadDuration({ duration: NaN, currentTime: 0 }, 0, 0), Infinity)
})

test("the tag wins when the browser is close, not when it is far off", () => {
  const at = (duration, currentTime = 10) => ({ duration, currentTime })
  assert.equal(leadDuration(at(210), 200, 210), 200)
  assert.equal(leadDuration(at(300), 200, 300), 300)
  // Not loaded by the browser yet: the best guess is the tag.
  assert.equal(leadDuration(at(NaN), 200, 200), 200)
  // Already past the tag, so the tag was wrong.
  assert.equal(leadDuration(at(210, 205), 200, 210), 210)
})
