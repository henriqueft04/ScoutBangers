import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { beforeEach, mock, test } from "node:test"

// A stand-in for the Supabase client, and imports without `.ts` as the
// bundler allows.
registerHooks({
  resolve: (specifier, context, next) => {
    if (specifier === "./supabase") {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(
          "export const supabase = globalThis.sb; export const hasLiveSession = async () => sb.user !== null"
        )}`,
      }
    }
    return next(/^\.\/[\w-]+$/.test(specifier) ? `${specifier}.ts` : specifier, context)
  },
})

const store = new Map()
globalThis.window = globalThis
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => void store.set(key, value),
  removeItem: (key) => void store.delete(key),
}

const overview = { id: "p1", name: "Fogo de conselho", is_public: false, created_at: "", song_count: 2, save_count: 0, cover_url: null, preview_song_ids: ["b"], owner_id: "ana", owner_display_name: "Ana", is_collaborator: false }
const saved = { id: "p2", name: "Raid", owner_id: "rui", owner_display_name: "Rui", song_count: 1, saved_at: "", save_count: 3, cover_url: null, preview_song_ids: [] }
const details = [
  { id: "p1", name: "Fogo de conselho", is_public: false, cover_url: null, user_id: "ana", playlist_songs: [{ song_id: "b" }, { song_id: "a" }] },
  { id: "p2", name: "Raid", is_public: true, cover_url: null, user_id: "rui", playlist_songs: [{ song_id: "c" }] },
]
globalThis.sb = {
  user: "ana",
  reads: 0,
  auth: { getSession: async () => ({ data: { session: sb.user && { user: { id: sb.user } } } }) },
  rpc: async (name) => ({ data: name === "my_playlists_overview" ? [overview] : [saved] }),
  from: () => ({
    select: () => ({
      in: (_, ids) => ({
        order: async () => {
          sb.reads++
          sb.whileReading?.()
          return { data: details.filter(({ id }) => ids.includes(id)) }
        },
      }),
    }),
  }),
}

const { keepPlaylistsOffline } = await import("../src/lib/offline-playlists.ts")
const { getStaleCached } = await import("../src/lib/storage.ts")
const settle = async () => {
  mock.timers.tick(5000)
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

mock.timers.enable({ apis: ["setTimeout"] })
beforeEach(() => {
  store.clear()
  Object.assign(sb, { user: "ana", reads: 0, whileReading: undefined })
})

test("every playlist is stored without being opened, once per burst of changes", async () => {
  keepPlaylistsOffline()
  keepPlaylistsOffline()
  await settle()
  assert.equal(sb.reads, 1)
  assert.equal(getStaleCached("scoutbangers:playlists:ana")[0].name, "Fogo de conselho")
  assert.equal(getStaleCached("scoutbangers:saved-playlists:ana")[0].name, "Raid")
  assert.deepEqual(getStaleCached("scoutbangers:playlist:p1").song_ids, ["b", "a"])
  assert.deepEqual(getStaleCached("scoutbangers:playlist:p2").song_ids, ["c"])
})

test("nothing is stored for an account that signed out meanwhile, or for a visitor", async () => {
  sb.whileReading = () => (sb.user = null)
  keepPlaylistsOffline()
  await settle()
  assert.equal(sb.reads, 1)
  assert.equal(store.size, 0)
  keepPlaylistsOffline()
  await settle()
  assert.equal(sb.reads, 1)
  assert.equal(store.size, 0)
})
