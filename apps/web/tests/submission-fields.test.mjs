import assert from "node:assert/strict"
import test from "node:test"

import { isMp3, isValidYear, uploadName } from "../src/lib/submission-fields.ts"

const blob = (...parts) => new Blob(parts)
const bytes = (...values) => blob(new Uint8Array(values))

test("only MP3 content is accepted, whatever the name", async () => {
  assert.equal(await isMp3(blob("ID3")), true)
  assert.equal(await isMp3(bytes(0xff, 0xfb, 0x90, 0)), true)
  assert.equal(await isMp3(bytes(0, 0, 0xff, 0xf3, 0x90)), true, "padded")
  assert.equal(await isMp3(blob("RIFF....WAVE")), false)
  assert.equal(await isMp3(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70)), false, "M4A")
  assert.equal(await isMp3(bytes(0xff, 0xf1, 0x50)), false, "AAC")
  assert.equal(await isMp3(blob("notas")), false)
  assert.equal(await isMp3(blob()), false)
})

test("the year is optional, whole and not in the future", () => {
  assert.equal(isValidYear("", 2026), true)
  assert.equal(isValidYear("1900", 2026), true)
  assert.equal(isValidYear("2026", 2026), true)
  assert.equal(isValidYear("2027", 2026), false)
  assert.equal(isValidYear("24", 2026), false)
  assert.equal(isValidYear("2024.5", 2026), false)
  assert.equal(isValidYear("2e3", 2026), false)
})

test("upload names keep the letters of accented words", () => {
  assert.equal(uploadName("680 Santão", "Música é Ação!"), "680_Santao_-_Musica_e_Acao")
})
