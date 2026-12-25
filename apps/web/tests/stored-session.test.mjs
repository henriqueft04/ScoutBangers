import assert from "node:assert/strict"
import { test } from "node:test"

import { createClient } from "@supabase/supabase-js"

import { readStoredSession, sessionStorageKey } from "../src/lib/stored-session.ts"

const items = new Map()
Object.defineProperty(globalThis, "localStorage", {
  value: { getItem: (key) => items.get(key) ?? null },
})

test("reads the key supabase-js itself uses", () => {
  for (const url of ["https://abc.supabase.co", "http://127.0.0.1:54321"]) {
    const client = createClient(url, "anon", { auth: { persistSession: false } })
    assert.equal(sessionStorageKey(url), client.auth.storageKey)
  }
})

test("an expired session is still a signed-in user; anything incomplete is not", () => {
  const session = { access_token: "a", refresh_token: "r", expires_at: 1, user: { id: "u" } }
  items.set("k", JSON.stringify(session))
  assert.deepEqual(readStoredSession("k"), session)

  for (const bad of ["null", "{}", "not json", JSON.stringify({ user: { id: "u" } })]) {
    items.set("k", bad)
    assert.equal(readStoredSession("k"), null)
  }
  assert.equal(readStoredSession("missing"), null)
})
