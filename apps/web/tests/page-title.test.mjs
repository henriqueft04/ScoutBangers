import assert from "node:assert/strict"
import { test } from "node:test"

import { pageTitle } from "../src/lib/page-title.ts"

test("every page has its own title", () => {
  assert.equal(pageTitle("/"), "ScoutBangers")
  assert.equal(pageTitle("/music"), "Músicas · ScoutBangers")
  assert.equal(pageTitle("/playlists"), "Playlists · ScoutBangers")
  assert.equal(pageTitle("/playlists/123"), "Playlists · ScoutBangers")
  assert.equal(pageTitle("/profile"), "Perfil · ScoutBangers")
  assert.equal(pageTitle("/u/123"), "Perfil · ScoutBangers")
  assert.equal(pageTitle("/sobre"), "Sobre · ScoutBangers")
  assert.equal(pageTitle("/estatisticas"), "Estatísticas · ScoutBangers")
  assert.equal(pageTitle("/submit"), "Submeter música · ScoutBangers")
  assert.equal(pageTitle("/admin"), "Administração · ScoutBangers")
  assert.equal(pageTitle("/wrapped"), "Wrapped · ScoutBangers")
  assert.equal(pageTitle("/artist/Cl%C3%A3%20PCB"), "Clã PCB · ScoutBangers")
  assert.equal(pageTitle("/artist/100%"), "Artista · ScoutBangers")
  for (const path of ["/nao-existe", "/music/typo", "/u", "/artist", "/playlists/1/2"]) {
    assert.equal(pageTitle(path), "Página não encontrada · ScoutBangers", path)
  }
})
