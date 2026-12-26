import assert from "node:assert/strict"
import test from "node:test"

import { applyOrder } from "../src/lib/playlist-order.ts"

test("the wanted order is applied", () => {
  assert.deepEqual(applyOrder(["a", "b", "c"], ["c", "a", "b"]), ["c", "a", "b"])
})

test("songs added, removed or hidden meanwhile are respected", () => {
  const added = applyOrder(["a", "b", "new"], ["b", "a"])
  assert.deepEqual(added, ["b", "a", "new"])
  const removed = applyOrder(["a", "c"], ["c", "b", "a"])
  assert.deepEqual(removed, ["c", "a"])
  const hidden = applyOrder(["a", "hidden", "b"], ["b", "a"])
  assert.deepEqual(hidden, ["b", "hidden", "a"])
})
