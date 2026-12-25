import assert from "node:assert/strict"
import { test } from "node:test"

import { apiError, friendlyError, UserError } from "../src/lib/api-error.ts"
import { authErrorMessage } from "../src/lib/auth-errors.ts"

console.warn = () => {}
const setOnline = (onLine) =>
  Object.defineProperty(globalThis, "navigator", { value: { onLine }, configurable: true })

test("only messages written for the user reach the screen", async () => {
  setOnline(true)
  assert.equal(friendlyError(new TypeError("Failed to fetch"), "Falhou."), "Falhou.")
  assert.equal(friendlyError(new UserError("Já tens 3."), "Falhou."), "Já tens 3.")

  const told = await apiError(Response.json({ error: "Sem permissões." }, { status: 403 }))
  assert.equal(friendlyError(told, "Falhou."), "Sem permissões.")
  const html = await apiError(new Response("<html>", { status: 502 }))
  assert.equal(friendlyError(html, "Falhou."), "Falhou.")

  setOnline(false)
  assert.match(friendlyError(new TypeError("Failed to fetch"), "Falhou."), /sem rede/)
})

test("sign-in errors are explained by their code", () => {
  setOnline(true)
  const wrong = { code: "invalid_credentials", message: "Invalid login credentials" }
  assert.equal(authErrorMessage(wrong, "Falhou."), "Email ou palavra-passe errados.")
  for (const code of ["unexpected_failure", "constructor", undefined]) {
    assert.equal(authErrorMessage({ code }, "Falhou."), "Falhou.")
  }
})
