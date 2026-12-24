import * as React from "react"

import { useSongs } from "@/hooks/useSongs"
import { audioEngine, isIOS, type FadeHandle } from "@/lib/audio-engine"
import { evictSong } from "@/lib/audio-cache"
import {
  canPlayNow,
  peekResolvedSrc,
  playbackUrl,
  resolveAudioSrc,
  shouldStreamInstead,
  streamUrl,
} from "@/lib/audio-url"
import {
  markInstrumentalBroken,
  setInstrumentalSongs,
  subscribeInstrumental,
} from "@/lib/instrumental"
import { nextSong } from "@/lib/next-song"
import { playbackCursorIndex } from "@/lib/playback-cursor"
import { leadDuration } from "@/lib/lead-duration"
import { reportPlaybackDuration } from "@/lib/playback-duration"
import { rememberSearch } from "@/lib/search-history"
import { shufflePreservingCurrent } from "@/lib/shuffle"
import { displayArtist, displayTitle } from "@/lib/song-display"
import { getCached, setCached } from "@/lib/storage"
import { toast } from "@/lib/toast"
import {
  ensureTrackMetadata,
  getPictureDataUrl,
  peekTrackMetadata,
} from "@/lib/track-metadata"
import type {
  PlayerContextValue,
  QueueInput,
  RepeatMode,
  Song,
  SortMode,
} from "@/lib/types"

import {
  PlayerContext,
  PlayerProgressContext,
  type PlayerProgress,
} from "./player-context"
import {
  initialPlayerState,
  playerReducer,
  type InternalPlayerState,
} from "./player-reducer"

const VOLUME_KEY = "scoutbangers:volume"
const SORT_KEY = "scoutbangers:sort"
const PLAYBACK_KEY = "scoutbangers:playback"
const PREFS_TTL_MS = 365 * 24 * 60 * 60 * 1000

/**
 * Player diagnostics — kept for chasing backgrounded-playback bugs
 * but only emitted in development. The deploy doesn't need to spam
 * the console (and the in-page Eruda console gets noisy fast).
 */
const debugLog: typeof console.info =
  import.meta.env.DEV
    ? (...args) => console.info(...args)
    : () => undefined
const debugWarn: typeof console.warn =
  import.meta.env.DEV
    ? (...args) => console.warn(...args)
    : () => undefined

interface PersistedPlayback {
  songId: string
  position: number
}

const VALID_SORTS: ReadonlyArray<SortMode> = [
  "default",
  "title",
  "artist",
  "album",
]

const CROSSFADE_MS = 2000
/**
 * Trigger crossfade when this many seconds remain. Matches CROSSFADE_MS
 * so the fade ends right at the natural end of the current song. The
 * backgrounded reliability fix (interval-driven trigger, hard-cut path
 * when hidden) handles backgrounded playback at this same threshold —
 * browsers keep setInterval near 1 Hz on tabs that are actively
 * playing audio, which is enough lead at a 2 s threshold.
 */
const CROSSFADE_LEAD_SECONDS = 2
/** Begin prefetching the next song's audio onto the idle deck this far in. */
/** Trigger the idle-deck preload this far into the current song.
 *  Earlier = more reliable when the tab is backgrounded (Android/iOS
 *  throttle `timeupdate` to ~1 Hz when hidden, which can mean a 0.5
 *  trigger fires too late if the song is short). 0.25 gives plenty
 *  of lead time and the network cost is the same. */
const PREFETCH_PROGRESS = 0.25

/**
 * iOS-specific: skip the early "crossfade lead" auto-advance trigger and
 * rely on the native `ended` event instead. With the Web Audio engine
 * disabled on iOS, the lead path falls back to a hard volume cut + a
 * programmatic idle.play(), which iOS may reject when the page is
 * backgrounded — leaving silence and a poisoned crossfadeArmed flag that
 * also blocks the next ended event from advancing. Calls to play() made
 * synchronously inside the ended handler ARE allowed in background.
 */
const IS_IOS = typeof window !== "undefined" && isIOS()

interface PersistedVolume {
  volume: number
  muted: boolean
}

type DeckId = 0 | 1
const otherDeck = (deck: DeckId): DeckId => (deck === 0 ? 1 : 0)

/**
 * iOS same-deck track changes call `.play()` on an element that was just
 * re-pointed at a new `src` — often from inside the interval-driven
 * background preempt (screen locked, no fresh user gesture). iOS
 * sometimes rejects that first attempt even though the audio session is
 * still valid (a transient "not ready yet" rather than a real policy
 * block), and silently leaving it rejected stranded playback paused with
 * no error and no automatic recovery — the user's only fix was
 * force-closing and reopening the app. Retrying with backoff resolves
 * the transient case; `onGiveUp` only fires once every attempt has
 * failed, so the caller can surface a real, actionable error.
 */
const IOS_PLAY_RETRY_DELAYS_MS = [300, 800, 1500]

function playWithRetry(
  audio: HTMLAudioElement,
  delays: readonly number[] = IOS_PLAY_RETRY_DELAYS_MS
): Promise<void> {
  return Promise.resolve(audio.play()).catch((err: unknown) => {
    if (delays.length === 0) throw err
    const [delay, ...rest] = delays
    return new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        playWithRetry(audio, rest).then(resolve, reject)
      }, delay)
    })
  })
}

function offlineMessage(title: string | null): string {
  return title
    ? `Sem ligação à internet. Transfere "${title}" para a ouvir offline.`
    : "Sem ligação à internet. Transfere as músicas para as ouvir offline."
}

/**
 * playWithRetry for decks the user may have moved on from: each retry
 * first checks `stillWanted`, so a deck that's no longer the one playing
 * isn't restarted behind the user's back. Resolves false when it gave up
 * because the deck isn't wanted any more; rejects when every attempt
 * failed and it still was.
 */
function playGuarded(
  audio: HTMLAudioElement,
  stillWanted: () => boolean,
  delays: readonly number[] = IOS_PLAY_RETRY_DELAYS_MS
): Promise<boolean> {
  return Promise.resolve(audio.play()).then(
    () => true,
    (err: unknown) => {
      if (!stillWanted()) return false
      if (delays.length === 0) throw err
      const [delay, ...rest] = delays
      return new Promise<boolean>((resolve, reject) => {
        setTimeout(() => {
          if (!stillWanted()) return resolve(false)
          playGuarded(audio, stillWanted, rest).then(resolve, reject)
        }, delay)
      })
    }
  )
}

/**
 * How many 1 s ticks the audio engine may stay suspended while a deck
 * claims to play before we stop and tell the user. The element's clock
 * keeps running with the graph suspended, so without this the progress
 * bar moves through a silent song.
 */
const STALLED_TICKS_LIMIT = 4

/** See `leadDuration` in lib/lead-duration.ts. */
function songLeadDuration(
  audio: HTMLAudioElement,
  songId: string | null
): number {
  const tag = songId ? (peekTrackMetadata(songId)?.duration ?? 0) : 0
  return leadDuration(audio, tag, canonicalDuration(audio, songId))
}

/**
 * The currently-playing song's id, or null if nothing is loaded. Small
 * helper because "look up the song at currentIndex" was independently
 * re-derived at half a dozen call sites across this file.
 */
function activeSongIdFrom(state: {
  currentIndex: number | null
  songs: Array<{ id: string }>
}): string | null {
  return state.currentIndex !== null
    ? (state.songs[state.currentIndex]?.id ?? null)
    : null
}

/** URLs whose audio body we've already kicked into the browser's HTTP
 *  cache. By URL, not song: a song and its instrumental are two files.
 *  Module scope so it survives re-renders. */
const warmedUrls = new Set<string>()

/**
 * Fire-and-forget GETs for the next N upcoming songs in the playback
 * list. The browser caches each response in its HTTP cache (Vercel
 * already serves the proxy with Cache-Control: immutable for full
 * responses), so a subsequent audio fetch is a cache hit.
 *
 * Once warmed, ids are remembered for the page session — we don't
 * re-warm. Skips the active deck's currently-playing song.
 */
function warmHttpCacheForUpcoming(
  state: { playbackList: string[]; playbackCursorId: string | null },
  count: number
): void {
  // Anchor on playbackCursorId, not the current song directly — while a
  // queued (out-of-order) song is playing, currentIndex points at a song
  // that may not even be in playbackList, which would make `here` come
  // back -1 and wrap this into re-warming from the very start of the
  // list. The cursor always reflects the natural-sequence position.
  const here = playbackCursorIndex(state.playbackList, state.playbackCursorId)
  if (here === -1) return
  let warmed = 0
  for (
    let i = here + 1;
    i < state.playbackList.length && warmed < count;
    i++
  ) {
    const url = playbackUrl(state.playbackList[i]!)
    if (warmedUrls.has(url)) {
      warmed++
      continue
    }
    warmedUrls.add(url)
    void fetch(url).catch(() => undefined)
    warmed++
  }
}

/**
 * Read the canonical playback duration for whatever song is loaded on
 * an audio deck. Both sources lie sometimes:
 *  - `audio.duration` is the browser's estimate; for tagless VBR
 *    MP3s it's off by tens of seconds in either direction.
 *  - `metadata.duration` comes from ID3/Xing/mvhd tags. Exact when
 *    present, but some files have a wrong tag (off by a lot — we've
 *    seen songs marked as 1 minute that actually run 3+).
 *
 * Take the larger of the two so a wrong-low value from either source
 * can't shorten the bar / fire the crossfade early. If both are below
 * the current playback position, the file is actually longer than
 * either source claims — fall through to currentTime + 1 so the bar
 * keeps progressing instead of pinning at 100%.
 *
 * `songId` must be passed in by the caller rather than parsed back out
 * of `audio.src` — playback URLs are either the direct R2 host
 * (`https://audio.scoutbangers.com/<id>`) or an opaque `blob:` URL for
 * downloaded songs, neither of which encodes the id in a way that can
 * be recovered from the string. (This used to match against a
 * `/api/stream/<id>` shape that no longer exists anywhere in this app
 * — the regex never matched, so this silently always fell back to the
 * less accurate `audio.duration` estimate.)
 */
function canonicalDuration(audio: HTMLAudioElement, songId: string | null): number {
  const metaDuration = songId ? (peekTrackMetadata(songId)?.duration ?? 0) : 0
  const audioDuration = Number.isFinite(audio.duration) ? audio.duration : 0
  const best = Math.max(metaDuration, audioDuration)
  if (best > 0 && best > audio.currentTime) return best
  // Both sources under-report the file's real length AND playback has
  // already advanced past either guess. Returning `currentTime + 1`
  // here would make `duration - currentTime <= CROSSFADE_LEAD_SECONDS`
  // immediately true and trigger an unwanted skip — return Infinity
  // instead so the duration-math gate fails. The audio.ended branch
  // in the interval timer still catches the genuine end-of-file.
  if (audio.currentTime > 0) return Number.POSITIVE_INFINITY
  return best
}

/**
 * Owns two `<audio>` elements (a "two-deck" architecture) and exposes player
 * state + actions via {@link PlayerContext}. Songs are sourced from
 * {@link useSongs} (stale-while-revalidate from `/api/songs`).
 *
 * Why two decks:
 *   1. **Crossfade** — when one song nears its end (or the user picks another
 *      while music is playing), we ramp the outgoing deck's volume to 0 and
 *      the incoming deck's volume to user volume over 2 seconds. A single
 *      `<audio>` element can't overlap itself.
 *   2. **Prefetch** — once the active song is past 50%, we point the idle
 *      deck at the predicted next song so the audio is already buffered when
 *      the crossfade fires. Eliminates the proxy + Drive RTT for normal
 *      playback transitions.
 *
 * The active deck is tracked via a ref (synchronous, no re-renders). Both
 * decks share the same set of event listeners; each handler ignores events
 * from the inactive deck so the reducer only ever sees the song that's
 * actually playing.
 */
export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const deckARef = React.useRef<HTMLAudioElement>(null)
  const deckBRef = React.useRef<HTMLAudioElement>(null)
  const activeDeckRef = React.useRef<DeckId>(0)
  const fadesRef = React.useRef<Record<DeckId, FadeHandle | null>>({
    0: null,
    1: null,
  })
  /** Set true once we've kicked off the auto-advance crossfade for the
   *  current song; reset on every track change. */
  const crossfadeArmedRef = React.useRef(false)
  /** Bumped by every deck start and every user pause: a pending play
   *  retry only goes ahead if nothing has happened since it began. */
  const playTokenRef = React.useRef(0)
  /** Consecutive ticks the audio engine was suspended mid-play. */
  const stalledTicksRef = React.useRef(0)
  /** Song id that is currently preloaded onto the idle deck (if any). */
  const prefetchedIdRef = React.useRef<string | null>(null)
  /** True while we're swapping the audio.src — causes a transient pause
   *  event we want to ignore so the OS lock-screen UI doesn't flicker. */
  const switchingSrcRef = React.useRef(false)
  // True while the instrumental switch swaps a deck's file at the same
  // moment: the new file reports position 0 (and no length) until the
  // seek back lands, which the progress bar must not show.
  const holdProgressRef = React.useRef(false)
  /**
   * iOS-only: song id we already advanced PAST via the interval-driven
   * preempt. Used so that (a) the preempt doesn't fire twice for the
   * same song and (b) a ghost `ended` event arriving moments after the
   * preempt doesn't trigger a second advance. Compared by id rather
   * than reset on song change so the lock survives the React render
   * cycle between dispatching SET_INDEX and the state ref updating.
   */
  const iosPreemptedRef = React.useRef<string | null>(null)

  const [state, dispatch] = React.useReducer(
    playerReducer,
    initialPlayerState,
    (init) => {
      let next = init
      const storedSort = getCached<SortMode>(SORT_KEY)
      if (storedSort && VALID_SORTS.includes(storedSort)) {
        next = { ...next, sort: storedSort }
      }
      // Restore the user's volume / mute preference into the reducer
      // state itself — without this the slider always reads the
      // default (1.0, unmuted), and the persistence effect below then
      // immediately overwrites the cached value. The audio elements
      // are still synchronised in a separate useEffect after mount.
      const storedVolume = getCached<PersistedVolume>(VOLUME_KEY)
      if (
        storedVolume &&
        typeof storedVolume.volume === "number" &&
        storedVolume.volume >= 0 &&
        storedVolume.volume <= 1
      ) {
        // A phone has no mute button (player-bar.tsx): a mute saved
        // before it went away would leave no way to turn the sound back on.
        const phone = window.matchMedia("(max-width: 767px)").matches
        next = {
          ...next,
          volume: storedVolume.volume,
          muted: Boolean(storedVolume.muted) && !phone,
        }
      }
      return next
    }
  )

  const stateRef = React.useRef<InternalPlayerState>(state)
  React.useLayoutEffect(() => {
    stateRef.current = state
  })

  const { songs, loading, error, reload } = useSongs()

  React.useEffect(() => {
    dispatch({ type: "SONGS", songs, loading, error })
  }, [songs, loading, error])

  const sharedSongHandled = React.useRef(false)

  // ---- Persistence -----------------------------------------------------

  React.useEffect(() => {
    // Wrap both decks in the Web Audio engine on mount so their output
    // is routed through the shared AudioContext / per-deck GainNode.
    // The context itself is created lazily on the first user gesture
    // (see `start()`), but attach is safe to call before that.
    for (const ref of [deckARef, deckBRef]) {
      const audio = ref.current
      if (audio) audioEngine.attach(audio)
    }
    const stored = getCached<PersistedVolume>(VOLUME_KEY)
    if (!stored) return
    for (const ref of [deckARef, deckBRef]) {
      const audio = ref.current
      if (audio) {
        // A mute is volume 0, never the element's own `muted`: that one
        // nothing turns back off once the engine runs.
        audioEngine.setVolume(audio, stateRef.current.muted ? 0 : stored.volume)
      }
    }
  }, [])

  React.useEffect(() => {
    setCached<PersistedVolume>(
      VOLUME_KEY,
      { volume: state.volume, muted: state.muted },
      PREFS_TTL_MS
    )
  }, [state.volume, state.muted])

  React.useEffect(() => {
    setCached<SortMode>(SORT_KEY, state.sort, PREFS_TTL_MS)
  }, [state.sort])

  // Persist current song + position so a refresh doesn't lose context.
  // Position writes are throttled to once every 5 s.
  const lastPositionWriteRef = React.useRef(0)
  React.useEffect(() => {
    if (state.currentIndex === null) return
    const song = state.songs[state.currentIndex]
    if (!song) return
    const now = Date.now()
    if (now - lastPositionWriteRef.current < 5000) return
    lastPositionWriteRef.current = now
    setCached<PersistedPlayback>(
      PLAYBACK_KEY,
      { songId: song.id, position: state.position },
      PREFS_TTL_MS
    )
  }, [state.currentIndex, state.position, state.songs])

  // Seeks once the element knows its duration. Setting `currentTime`
  // right after assigning a new `src` is unreliable — no metadata has
  // loaded yet, so most browsers silently drop the seek. Used to restore
  // the previous session and to follow a jam's seeks.
  const seekWhenReady = React.useCallback(
    (audio: HTMLAudioElement, target: number) => {
      const seekNow = () => {
        // Clamp to a hair below duration so we don't accidentally land
        // on `ended`.
        const safe = Number.isFinite(audio.duration)
          ? Math.min(target, audio.duration - 0.1)
          : target
        try {
          audio.currentTime = safe
        } catch {
          /* some browsers throw on seek before play(); ignore */
        }
        dispatch({ type: "TIME", position: safe })
      }
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        seekNow()
      } else {
        audio.addEventListener("loadedmetadata", seekNow, { once: true })
        // Show the target in the UI immediately — the actual audio seek
        // lands when loadedmetadata fires.
        dispatch({ type: "TIME", position: target })
      }
    },
    []
  )

  // Restore previous song + position once songs have loaded. Doesn't
  // auto-play (browser autoplay policy needs a fresh user gesture);
  // user clicks play and resumes from where they left off.
  const playbackRestoredRef = React.useRef(false)
  React.useEffect(() => {
    if (playbackRestoredRef.current) return
    // Use the reducer's (sorted) list: `songs` from useSongs is in raw
    // order, so an index into it points at a different song once the
    // sort has been applied.
    // Restore from the cached list as soon as there is one, instead of
    // waiting for the network: otherwise every cold start shows "Nada a
    // tocar" for a few seconds. The reducer keeps the current song by id
    // when the fresh list lands, so the index stays right.
    const sortedSongs = state.songs
    if (sortedSongs.length === 0) return

    // A shared link (?song=<id>) is about to start its own song. Restoring
    // the previous one here would load it into the same deck and queue a
    // seek to its old position, which the shared song would then inherit.
    const sharedId = new URLSearchParams(window.location.search).get("song")
    const shared = sortedSongs.some((s) => s.id === sharedId)
    // Not in the cached list: the fresh one may still bring it.
    if (sharedId && !shared && state.loading) return
    playbackRestoredRef.current = true
    // Or the user already started something while that list loaded.
    if (shared || stateRef.current.currentIndex !== null) return

    const stored = getCached<PersistedPlayback>(PLAYBACK_KEY)
    if (!stored) return
    const index = sortedSongs.findIndex((s) => s.id === stored.songId)
    if (index === -1) return

    const audio = deckARef.current
    if (!audio) return
    activeDeckRef.current = 0
    dispatch({ type: "SET_INDEX", index })
    // Look for the downloaded copy first: offline, the stream won't load.
    void resolveAudioSrc(stored.songId).then(() => {
      // The user already started something else.
      if (audio.src) return
      const wantsPlay = !audio.paused
      seekWhenReady(audio, Math.max(0, stored.position))
      audio.src = peekResolvedSrc(stored.songId)
      audio.load()
      // load() pauses; keep a play pressed in the meantime.
      if (wantsPlay) void audio.play().catch(() => {})
    })
  }, [state.songs, state.loading, seekWhenReady])

  // Eager prefetch was hammering the proxy on cold load and competing
  // with the active stream's range requests on the same origin pool —
  // each visible row already lazy-loads its own metadata via the
  // IntersectionObserver in `useTrackVisuals`. That's enough for the
  // visible-rows-only working set and avoids the cold-start storm.

  // ---- Deck helpers ----------------------------------------------------

  const getDeck = React.useCallback((deck: DeckId) => {
    return deck === 0 ? deckARef.current : deckBRef.current
  }, [])

  const userTargetVolume = React.useCallback(() => {
    const s = stateRef.current
    return s.muted ? 0 : s.volume
  }, [])

  const cancelFades = React.useCallback(() => {
    fadesRef.current[0]?.cancel()
    fadesRef.current[1]?.cancel()
    fadesRef.current = { 0: null, 1: null }
  }, [])

  const setFade = React.useCallback(
    (deck: DeckId, handle: FadeHandle) => {
      fadesRef.current[deck]?.cancel()
      fadesRef.current[deck] = handle
    },
    []
  )

  // ---- Instrumental mode -----------------------------------------------

  // Which songs have a version without the voices, for peekResolvedSrc.
  React.useEffect(() => {
    setInstrumentalSongs(
      state.songs.filter((song) => song.instrumental).map((song) => song.id)
    )
  }, [state.songs])

  // The mode was switched, or an instrumental failed to load: swap the
  // song that's loaded to the right version, at the same moment. Every
  // later pick follows the mode by itself through peekResolvedSrc.
  React.useEffect(
    () =>
      subscribeInstrumental(() => {
        const s = stateRef.current
        const song = s.currentIndex !== null ? s.songs[s.currentIndex] : undefined
        const active = getDeck(activeDeckRef.current)
        // The next song may sit preloaded on the idle deck in the other
        // version: forgetting it makes the progress tick load it again.
        prefetchedIdRef.current = null
        if (!song || !active || !active.src) return
        const src = peekResolvedSrc(song.id)
        if (active.src === src) return
        const position = active.currentTime
        switchingSrcRef.current = true
        holdProgressRef.current = true
        let fallback = 0
        const release = () => {
          holdProgressRef.current = false
          window.clearTimeout(fallback)
          active.removeEventListener("seeked", release)
        }
        active.addEventListener("seeked", release)
        // A seek that never lands (a failed load) mustn't freeze the bar.
        fallback = window.setTimeout(release, 4000)
        active.src = src
        seekWhenReady(active, position)
        if (!s.isPlaying) {
          switchingSrcRef.current = false
          return
        }
        void playWithRetry(active)
          .catch((err: unknown) => {
            debugWarn("[player] play after instrumental swap rejected", err)
            dispatch({ type: "SET_PLAYING", isPlaying: false })
          })
          .finally(() => {
            switchingSrcRef.current = false
          })
      }),
    [getDeck, seekWhenReady]
  )

  // ---- Compute next/prev (queue navigation) ----------------------------

  const computeAdvance = React.useCallback(
    (
      direction: 1 | -1,
      auto: boolean
    ): { index: number; fromQueue?: boolean } | null => {
      const s = stateRef.current
      if (s.songs.length === 0) return null

      if (auto && s.repeat === "one" && s.currentIndex !== null) {
        return { index: s.currentIndex }
      }

      const indexById = new Map(s.songs.map((song, i) => [song.id, i]))
      const next = nextSong(
        {
          list:
            s.playbackList.length > 0
              ? s.playbackList
              : s.songs.map((song) => song.id),
          // The natural-sequence cursor, NOT the current song directly.
          // They're the same thing after normal next()/prev()/auto-advance,
          // but diverge the moment a queued song is playing — walking from
          // that song would start at its own (unrelated, or nonexistent)
          // position instead of where the natural sequence left off.
          cursorId: s.playbackCursorId,
          queue: s.userQueue,
          repeatAll: s.repeat === "all",
        },
        direction,
        // Only skip by ourselves: a song the user asks for gets its error.
        (id) => indexById.has(id) && (!auto || canPlayNow(id))
      )
      if (!next) return null
      return { index: indexById.get(next.songId)!, fromQueue: next.fromQueue }
    },
    []
  )

  // What to start before the current song ends. Null when that is the same
  // song again: it has to play to its end first (`handleEnded` restarts it).
  const computeEarlyAdvance = React.useCallback(() => {
    const advance = computeAdvance(1, true)
    return advance?.index === stateRef.current.currentIndex ? null : advance
  }, [computeAdvance])

  // Drop a song from the user queue. Called whenever a song actually starts
  // playing — keeps the displayed queue consistent with what's left to play
  // (user-explicit duplicates remain until each is consumed in turn).
  //
  // By default that is the first occurrence of `songId`. When the user
  // jumped to a specific queue entry, `throughIndex` names it, and it AND
  // everything queued ahead of it go: those songs were skipped, not saved
  // for later. (Done here, not as a separate dispatch beforehand, because
  // this reads `stateRef`, which only catches up on the next render.)
  const consumeQueueSong = React.useCallback(
    (songId: string, throughIndex?: number) => {
      const s = stateRef.current
      const queueIdx =
        throughIndex ?? s.userQueue.findIndex((item) => item.songId === songId)
      if (queueIdx === -1) return
      dispatch({
        type: "QUEUE_SET",
        queue:
          throughIndex === undefined
            ? [
                ...s.userQueue.slice(0, queueIdx),
                ...s.userQueue.slice(queueIdx + 1),
              ]
            : s.userQueue.slice(queueIdx + 1),
      })
    },
    []
  )

  // ---- Core playback ---------------------------------------------------

  /**
   * Start a deck for `song` on Android/desktop. Wakes the audio engine
   * first (Chrome suspends it after silence on a locked phone; a deck
   * played into a suspended graph is silent while its clock runs), then
   * plays with retries, and if every attempt fails says so instead of
   * leaving the player silently stuck.
   */
  const startDeck = React.useCallback(
    (audio: HTMLAudioElement, song: Song, onSettled?: () => void) => {
      void audioEngine.resume()
      const token = ++playTokenRef.current
      const stillWanted = () =>
        playTokenRef.current === token &&
        getDeck(activeDeckRef.current) === audio
      void playGuarded(audio, stillWanted)
        .catch((err: unknown) => {
          debugWarn("[player] play rejected after retries", err)
          if (!stillWanted()) return
          dispatch({
            type: "PLAYBACK_ERROR",
            message: navigator.onLine
              ? `Não foi possível continuar com "${song.title}". Toca em play para continuar.`
              : offlineMessage(song.title),
          })
        })
        .finally(() => onSettled?.())
    },
    [getDeck]
  )

  const startIndex = React.useCallback(
    (
      index: number,
      opts: { crossfade?: boolean; fromQueue?: boolean; queueIndex?: number } = {}
    ) => {
      const s = stateRef.current
      const song = s.songs[index]
      const activeId = activeDeckRef.current
      const idleId = otherDeck(activeId)
      const active = getDeck(activeId)
      const idle = getDeck(idleId)
      if (!song || !active || !idle) return

      // Drain the first occurrence of this song from the user queue (if any).
      // Lets the queue UI stay unique on play even when the song was in there.
      consumeQueueSong(song.id, opts.queueIndex)

      // Make sure metadata (and the canonical duration that comes with
      // it) is loading for this song. Cached after first play, so this
      // is a no-op on revisits. When it resolves, re-dispatch duration
      // if the user is still on this song — first plays often see the
      // (estimated) audio.duration first, then upgrade to the exact
      // tag duration once metadata parses.
      void ensureTrackMetadata(song.id, song.modifiedTime).then((meta) => {
        if (
          meta.duration &&
          stateRef.current.currentIndex !== null &&
          stateRef.current.songs[stateRef.current.currentIndex]?.id === song.id
        ) {
          dispatch({ type: "DURATION", duration: meta.duration })
        }
      })

      const newSrc = peekResolvedSrc(song.id)
      const sameSong = s.currentIndex === index
      const wasPlaying = !active.paused
      const wantsCrossfade = Boolean(opts.crossfade) && wasPlaying && !sameSong

      crossfadeArmedRef.current = false
      prefetchedIdRef.current = null

      if (sameSong) {
        cancelFades()
        // Don't reset currentTime if this is a "resume" — i.e. the
        // song is paused and at a non-zero position (typical after a
        // refresh that restored the previous session). Re-clicking a
        // song that's already playing keeps the old "click again to
        // restart" behaviour.
        const isResume = active.paused && active.currentTime > 0.5
        if (!isResume) {
          active.currentTime = 0
          dispatch({ type: "TIME", position: 0 })
        }
        audioEngine.setVolume(active, userTargetVolume())
        void active.play().catch(() => {})
        // Re-anchor the natural-sequence cursor too: play() may have just
        // swapped in a new list (e.g. a filtered search), and without this
        // the cursor can still point at a song that isn't in it.
        dispatch({ type: "SET_INDEX", index, fromQueue: Boolean(opts.fromQueue) })
        dispatch({ type: "PLAYBACK_ERROR", message: null })
        return
      }

      // iOS: always swap src on the active deck. The deck-swap and
      // crossfade paths below both rely on starting a previously-paused
      // <audio> element via programmatic .play(), which iOS rejects
      // when the page is backgrounded / the screen is locked — and a
      // rejection in that path strands the player in silence until the
      // user opens the app and taps something. Swapping src on the
      // element that already owns the audio session is the only
      // pattern iOS reliably keeps alive across track changes when
      // locked. The play() call rides the same gesture-rooted session
      // as the current playback, so it isn't subject to the
      // "background autoplay" block.
      if (IS_IOS) {
        cancelFades()
        if (!idle.paused) idle.pause()
        switchingSrcRef.current = true
        if (active.src !== newSrc) {
          active.src = newSrc
        }
        try {
          active.currentTime = 0
        } catch {
          /* some iOS versions throw on seek before metadata loads */
        }
        audioEngine.setVolume(active, userTargetVolume())
        startDeck(active, song, () => {
          switchingSrcRef.current = false
        })
        dispatch({ type: "SET_INDEX", index, fromQueue: Boolean(opts.fromQueue) })
        dispatch({ type: "TIME", position: 0 })
        dispatch({ type: "PLAYBACK_ERROR", message: null })
        return
      }

      if (!wantsCrossfade) {
        cancelFades()
        // Fast path: if the idle deck already has this song preloaded
        // (we prime it at 25% of the current track), swap decks instead
        // of refetching on the active deck. Critical for backgrounded
        // / locked playback — Android & iOS suspend new network fetches
        // when the page is hidden, but a deck that's already loaded
        // can play() instantly without a roundtrip.
        const idleHasSong =
          idle.src.endsWith(newSrc) ||
          (idle.currentSrc && idle.currentSrc.endsWith(newSrc))
        debugLog("[player] playIndex non-crossfade", {
          newSrc,
          idleSrc: idle.src,
          idleCurrentSrc: idle.currentSrc,
          idleHasSong,
          hidden: typeof document !== "undefined" ? document.hidden : null,
        })
        if (idleHasSong) {
          activeDeckRef.current = idleId
          idle.currentTime = 0
          // Quick gain crossfade (~200 ms) instead of a hard cut so
          // the audio output to the system transitions smoothly. iOS
          // lock-screen seems to blank during abrupt source swaps
          // even when the AudioContext stays alive — a brief ramp
          // looks like continuous playback to the OS audio session.
          audioEngine.setVolume(idle, 0)
          const target = userTargetVolume()
          audioEngine.fadeVolume(idle, target, 200)
          audioEngine.fadeVolume(active, 0, 200)
          setTimeout(() => {
            if (!active.paused) active.pause()
          }, 260)
          prefetchedIdRef.current = null
          dispatch({ type: "SET_INDEX", index, fromQueue: Boolean(opts.fromQueue) })
          startDeck(idle, song)
          dispatch({ type: "TIME", position: 0 })
          // The idle deck loaded its metadata while it was inactive,
          // so handleDuration was skipped. Re-dispatch now that it's
          // the active deck — otherwise the UI keeps showing the old
          // song's duration until durationchange fires (which it
          // doesn't, for a preloaded deck whose src didn't change).
          dispatch({
            type: "DURATION",
            duration: Number.isFinite(canonicalDuration(idle, song.id))
              ? canonicalDuration(idle, song.id)
              : 0,
          })
          dispatch({ type: "PLAYBACK_ERROR", message: null })
          return
        }
        // Slow path: load on the active deck. Suppress the transient
        // pause event during src swap — without this, isPlaying briefly
        // flips to false and the OS lock-screen UI dims until play()
        // resolves.
        idle.pause()
        switchingSrcRef.current = true
        // newSrc is an absolute cross-origin URL (audio.scoutbangers.com).
        // Compare directly against active.src — the previous
        // `window.location.origin + newSrc` concatenation always
        // mismatched, so this branch was effectively always re-assigning
        // src (a no-op + reload). Use the absolute URL.
        if (active.src !== newSrc) {
          active.src = newSrc
        } else {
          active.currentTime = 0
        }
        audioEngine.setVolume(active, userTargetVolume())
        dispatch({ type: "SET_INDEX", index, fromQueue: Boolean(opts.fromQueue) })
        startDeck(active, song, () => {
          switchingSrcRef.current = false
        })
        dispatch({ type: "TIME", position: 0 })
        dispatch({ type: "PLAYBACK_ERROR", message: null })
        return
      }

      // Crossfade path: idle deck takes over as active immediately.
      cancelFades()
      const idleHasSong =
        idle.src.endsWith(newSrc) ||
        (idle.currentSrc && idle.currentSrc.endsWith(newSrc))
      if (!idleHasSong) {
        idle.src = newSrc
      }
      idle.currentTime = 0
      activeDeckRef.current = idleId

      // Always start the new deck at full target volume — no fade-in.
      // Web Audio gain ramps could give us a smooth ramp-in, but with
      // the engine driving a continuous AudioContext we don't actually
      // need to mask anything — a hard start is fine and keeps the
      // logic simple.
      const target = userTargetVolume()
      audioEngine.setVolume(idle, target)
      startDeck(idle, song)

      const isHidden =
        typeof document !== "undefined" && document.hidden

      if (isHidden) {
        // Backgrounded: pause the old deck immediately. Two simultaneous
        // audio streams over a long window can make iOS revoke our
        // audio session after a few transitions. The brief overlap
        // with idle.play() above is enough to keep the session
        // continuously alive across the swap.
        active.pause()
      } else {
        // Visible: smooth fade-out for the old deck. Driven by Web
        // Audio's audio thread so it survives backgrounded throttling
        // (rAF used to stall when the page was hidden — not anymore).
        setFade(activeId, audioEngine.fadeVolume(active, 0, CROSSFADE_MS))
        void fadesRef.current[activeId]?.promise.then(() => {
          active.pause()
        })
      }

      dispatch({ type: "SET_INDEX", index, fromQueue: Boolean(opts.fromQueue) })
      dispatch({ type: "TIME", position: 0 })
      // Same reason as the non-crossfade fast path — the new active
      // deck loaded its metadata silently while it was idle.
      dispatch({
        type: "DURATION",
        duration: Number.isFinite(canonicalDuration(idle, song.id))
          ? canonicalDuration(idle, song.id)
          : 0,
      })
      dispatch({ type: "PLAYBACK_ERROR", message: null })
    },
    [getDeck, userTargetVolume, cancelFades, setFade, consumeQueueSong, startDeck]
  )

  /**
   * Right after the app opens, the song's downloaded copy may not have been
   * looked for yet (see `preResolveAudioSrcs`). The stream starts within the
   * tap, because iOS allows nothing later, and gives way to the copy.
   */
  const playIndex = React.useCallback(
    (index: number, opts?: Parameters<typeof startIndex>[1]) => {
      startIndex(index, opts)
      const song = stateRef.current.songs[index]
      const audio = getDeck(activeDeckRef.current)
      if (!song || !audio) return
      const stream = playbackUrl(song.id)
      if (audio.src !== stream) return
      const token = playTokenRef.current
      void resolveAudioSrc(song.id).then(() => {
        const src = peekResolvedSrc(song.id)
        // Not downloaded, no longer this song, or already playing.
        if (src === stream || audio.src !== stream || audio.currentTime > 0) {
          return
        }
        audio.src = src
        // Paused meanwhile: it waits for the user's play.
        if (playTokenRef.current === token) startDeck(audio, song)
      })
    },
    [startIndex, getDeck, startDeck]
  )

  const handleEnded = React.useCallback(() => {
    debugLog("[player] handleEnded fired", {
      crossfadeArmed: crossfadeArmedRef.current,
      iosPreempted: iosPreemptedRef.current,
      hidden: typeof document !== "undefined" ? document.hidden : null,
    })
    if (crossfadeArmedRef.current) {
      // We already fired the crossfade earlier; nothing to do.
      crossfadeArmedRef.current = false
      return
    }
    const s = stateRef.current
    const currentSongId = activeSongIdFrom(s)
    // iOS guard: if the interval-driven preempt already advanced past
    // this song, the natural `ended` arrives moments later as a ghost
    // event for the now-replaced source. Skip it so we don't
    // double-advance (which would silently skip the song the preempt
    // just started).
    if (
      IS_IOS &&
      currentSongId !== null &&
      iosPreemptedRef.current === currentSongId
    ) {
      return
    }
    if (s.repeat === "one" && s.currentIndex !== null) {
      const active = getDeck(activeDeckRef.current)
      if (active) {
        active.currentTime = 0
        void active.play().catch(() => {})
      }
      return
    }
    // Offline with nothing else downloaded: go to the next song anyway, so
    // its error says why the music stopped.
    const advance = computeAdvance(1, true) ?? computeAdvance(1, false)
    if (advance) {
      // Record the preempt lock here too so any ghost ended that
      // arrives after we kick off the next song is ignored.
      if (
        IS_IOS &&
        currentSongId !== null &&
        advance.index !== s.currentIndex
      ) {
        iosPreemptedRef.current = currentSongId
      }
      playIndex(advance.index, { fromQueue: advance.fromQueue })
    } else {
      dispatch({ type: "SET_PLAYING", isPlaying: false })
    }
  }, [computeAdvance, playIndex, getDeck])

  // ---- Audio event listeners (bound to BOTH decks, gated by active) ----

  React.useEffect(() => {
    const decks: Array<[DeckId, HTMLAudioElement | null]> = [
      [0, deckARef.current],
      [1, deckBRef.current],
    ]
    const cleanups: Array<() => void> = []

    for (const [deckId, audio] of decks) {
      if (!audio) continue

      const isActive = () => activeDeckRef.current === deckId

      const handlePlay = () => {
        if (!isActive()) return
        dispatch({ type: "SET_PLAYING", isPlaying: true })
        // Any successful play means whatever previously went wrong is no
        // longer true — don't leave a stale error banner up once the
        // user (or an automatic retry) has clearly recovered.
        dispatch({ type: "PLAYBACK_ERROR", message: null })
      }
      const handlePause = () => {
        if (
          isActive() &&
          !crossfadeArmedRef.current &&
          !switchingSrcRef.current
        ) {
          dispatch({ type: "SET_PLAYING", isPlaying: false })
        }
      }
      const handleTime = () => {
        if (!isActive() || holdProgressRef.current) return
        dispatch({ type: "TIME", position: audio.currentTime })

        // Prefer the duration parsed from the file's own tags (TLEN /
        // Xing / mvhd) over audio.duration, which the browser
        // estimates from the first frame's bitrate and gets wrong by
        // tens of seconds for tagless VBR files.
        const activeSongId =
          stateRef.current.currentIndex !== null
            ? (stateRef.current.songs[stateRef.current.currentIndex]?.id ?? null)
            : null
        const duration = canonicalDuration(audio, activeSongId)
        if (!Number.isFinite(duration) || duration <= 0) return

        // Prefetch next song onto idle deck when past PREFETCH_PROGRESS,
        // and ALSO warm the browser's HTTP cache for the next few songs
        // beyond that. Cheap on WiFi, makes auto-advance instant.
        //
        // iOS never uses the idle deck — playIndex's IS_IOS branch always
        // swaps src on the SAME element and activeDeckRef never moves off
        // deck 0 (see the comment there). Loading a second full audio
        // file onto an element that will never play is pure wasted
        // bandwidth/memory and extra decoder contention for no benefit,
        // so skip the assignment (but still warm the HTTP cache below —
        // that's a plain fetch, not tied to an audio element).
        if (
          !prefetchedIdRef.current &&
          audio.currentTime / duration >= PREFETCH_PROGRESS
        ) {
          const advance = computeAdvance(1, true)
          if (advance) {
            const nextSong = stateRef.current.songs[advance.index]
            if (nextSong) {
              if (IS_IOS) {
                // Nothing to buffer — just stop re-entering this block
                // every tick until the song actually changes.
                prefetchedIdRef.current = nextSong.id
              } else {
                const idle = getDeck(otherDeck(activeDeckRef.current))
                if (idle) {
                  idle.src = peekResolvedSrc(nextSong.id)
                  prefetchedIdRef.current = nextSong.id
                }
              }
              // Pre-resolve the picture data URL too, so the
              // MediaSession metadata update is synchronous when the
              // user actually advances. Without this, the lock-screen
              // briefly blanks while we convert blob → data URL.
              void ensureTrackMetadata(
                nextSong.id,
                nextSong.modifiedTime
              ).then(() => getPictureDataUrl(nextSong.id))
            }
          }
          warmHttpCacheForUpcoming(stateRef.current, 5)
        }

        // Auto-trigger crossfade when within the lead window.
        if (
          !IS_IOS &&
          !crossfadeArmedRef.current &&
          stateRef.current.repeat !== "one" &&
          songLeadDuration(audio, activeSongId) - audio.currentTime <=
            CROSSFADE_LEAD_SECONDS
        ) {
          const advance = computeEarlyAdvance()
          if (advance) {
            crossfadeArmedRef.current = true
            playIndex(advance.index, { crossfade: true, fromQueue: advance.fromQueue })
          }
        }
      }
      const handleDuration = () => {
        if (isActive() && !holdProgressRef.current) {
          const s = stateRef.current
          const duration = canonicalDuration(audio, activeSongIdFrom(s))
          dispatch({
            type: "DURATION",
            duration: Number.isFinite(duration) ? duration : 0,
          })
        }
      }
      // No volumechange handler: we own volume state ourselves now
      // that audio output flows through Web Audio gain nodes.
      // audio.volume is no longer the source of truth.
      const handleEndedEvt = () => {
        if (!isActive()) return
        handleEnded()
      }
      const handleError = () => {
        if (!isActive()) return
        const err = audio.error
        const s = stateRef.current
        const activeSong = s.currentIndex !== null ? s.songs[s.currentIndex] : undefined
        const songId = activeSong?.id ?? null
        const songName = activeSong?.title ?? null

        // The instrumental didn't load (not uploaded yet, or the network
        // dropped it): go back to the song itself, where it was. Marking
        // it broken makes the instrumental subscriber below do the swap.
        if (songId && audio.currentSrc.includes("/instrumental/")) {
          debugWarn("[player] instrumental failed — playing the song", {
            songId,
            code: err?.code,
          })
          markInstrumentalBroken(songId)
          return
        }

        // A song that plays fine streamed but fails once downloaded means
        // the LOCAL cached copy is bad — most commonly it was cached with
        // a wrong Content-Type (see workers/drive-sync's resolveContentType)
        // so WebKit refuses to decode the Blob even though the exact same
        // bytes stream fine over the network. Rather than show an error
        // and expect the user to find Settings → clear downloads, retry
        // from the network, and drop the local copy only once that plays:
        // it may be the only one the user has. A failed retry isn't a
        // `blob:` anymore, so it falls through to the message below.
        if (songId && shouldStreamInstead(audio.currentSrc, err?.code)) {
          debugWarn(
            "[player] cached copy failed to decode — retrying from network",
            { songId, code: err?.code }
          )
          // The query string makes the service worker miss the bad copy.
          const networkSrc = `${streamUrl(songId)}?retry`
          const badCopy = audio.currentSrc
          const token = playTokenRef.current
          audio.src = networkSrc
          audio.addEventListener(
            "playing",
            () => {
              // A new download may have replaced the bad copy meanwhile.
              if (
                audio.src === networkSrc &&
                peekResolvedSrc(songId) === badCopy
              ) {
                void evictSong(songId)
              }
            },
            { once: true }
          )
          // Loaded but not started: it waits for the user's play.
          if (!s.isPlaying) return
          switchingSrcRef.current = true
          // Not after a pause or another song.
          playGuarded(
            audio,
            () => playTokenRef.current === token && audio.src === networkSrc
          )
            .catch(() => {
              /* genuine failure — the error event shows the message */
            })
            .finally(() => {
              switchingSrcRef.current = false
            })
          return
        }

        // Offline + network error → give a clear actionable message.
        if (
          !navigator.onLine ||
          err?.code === MediaError.MEDIA_ERR_NETWORK
        ) {
          dispatch({
            type: "PLAYBACK_ERROR",
            message: offlineMessage(songName),
          })
          return
        }

        if (!err) {
          dispatch({ type: "PLAYBACK_ERROR", message: "Erro de reprodução desconhecido" })
          return
        }
        const codeName =
          err.code === MediaError.MEDIA_ERR_ABORTED
            ? "interrompido"
            : err.code === MediaError.MEDIA_ERR_DECODE
              ? "erro de descodificação"
              : err.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
                ? "formato não suportado"
                : `código ${err.code}`
        console.error("[player] audio error", {
          deck: deckId,
          code: err.code,
          message: err.message,
          song: songName,
          src: audio.currentSrc,
        })
        dispatch({
          type: "PLAYBACK_ERROR",
          message: songName
            ? `Não foi possível reproduzir "${songName}": ${codeName}`
            : `Reprodução falhou: ${codeName}`,
        })
      }

      audio.addEventListener("play", handlePlay)
      audio.addEventListener("pause", handlePause)
      audio.addEventListener("timeupdate", handleTime)
      audio.addEventListener("loadedmetadata", handleDuration)
      audio.addEventListener("durationchange", handleDuration)
      audio.addEventListener("ended", handleEndedEvt)
      audio.addEventListener("error", handleError)

      cleanups.push(() => {
        audio.removeEventListener("play", handlePlay)
        audio.removeEventListener("pause", handlePause)
        audio.removeEventListener("timeupdate", handleTime)
        audio.removeEventListener("loadedmetadata", handleDuration)
        audio.removeEventListener("durationchange", handleDuration)
        audio.removeEventListener("ended", handleEndedEvt)
        audio.removeEventListener("error", handleError)
      })
    }

    return () => {
      for (const fn of cleanups) fn()
    }
  }, [computeAdvance, computeEarlyAdvance, getDeck, handleEnded, playIndex])

  // ---- Resume from background: rescue stalled fades --------------------
  // If a crossfade started just before the page got hidden, rAF was
  // suspended and the volume ramp may be stuck mid-fade (audio playing
  // at the wrong volume). When we return to the foreground, snap the
  // active deck to the user's target volume and pause the idle.
  React.useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return
      const active = getDeck(activeDeckRef.current)
      const idle = getDeck(otherDeck(activeDeckRef.current))
      if (!active) return
      // Only touch the gain if a fade was cut short; hard-setting it on
      // every unlock causes an audible hiccup.
      const fading =
        audioEngine.isFading(active) ||
        (idle !== undefined && idle !== null && audioEngine.isFading(idle))
      if (!fading) return
      cancelFades()
      const s = stateRef.current
      const target = s.muted ? 0 : s.volume
      audioEngine.setVolume(active, target)
      if (idle && !idle.paused) idle.pause()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [getDeck, cancelFades])

  // ---- Reconciliation: sync isPlaying to the audio's actual state ------
  // Some browsers (notably mobile Safari) fire `play`/`pause` events out
  // of order during src changes, which can leave the icon out of sync.
  // The same 1 s tick also drives the auto-advance crossfade — relying
  // on `timeupdate` for that fails on backgrounded tabs where the
  // event is throttled or skipped entirely. setInterval is throttled
  // to ~1 Hz when hidden but still fires, which is enough lead time
  // with CROSSFADE_LEAD_SECONDS = 6.
  React.useEffect(() => {
    const interval = setInterval(() => {
      const active = getDeck(activeDeckRef.current)
      if (!active) return
      const actuallyPlaying = !active.paused && !active.ended
      if (actuallyPlaying !== stateRef.current.isPlaying) {
        dispatch({ type: "SET_PLAYING", isPlaying: actuallyPlaying })
      }

      const activeSongId = activeSongIdFrom(stateRef.current)
      const duration = canonicalDuration(active, activeSongId)
      const endsSoon =
        Number.isFinite(duration) &&
        duration > 0 &&
        duration - active.currentTime <= CROSSFADE_LEAD_SECONDS

      // iOS-specific auto-advance: same-deck src swap, fired BEFORE the
      // current song reaches its end. This is the linchpin of locked-
      // screen reliability — once a song fully ends, iOS revokes the
      // audio session in the brief idle gap, after which no
      // programmatic play() (active deck OR idle deck) is accepted.
      // Preempting at ~CROSSFADE_LEAD_SECONDS keeps audio output
      // continuous, so the session is never released. Tracked by song
      // id so the preempt fires exactly once per song; the same lock
      // also stops a ghost `ended` event from re-advancing.
      if (IS_IOS) {
        const s = stateRef.current
        // Same song already looked up above as `activeSongId` — no need
        // to re-derive it here.
        const currentSongId = activeSongId
        // Skip preempt for songs shorter than 2× the lead so we don't
        // immediately advance past a 1-second clip. Short songs play to
        // their natural end and advance via `handleEnded`.
        const longEnough =
          Number.isFinite(duration) && duration > CROSSFADE_LEAD_SECONDS * 2
        const shouldAdvance =
          s.repeat !== "one" &&
          currentSongId !== null &&
          iosPreemptedRef.current !== currentSongId &&
          ((actuallyPlaying && longEnough && endsSoon) || active.ended)
        if (shouldAdvance) {
          const advance = computeEarlyAdvance()
          if (advance) {
            debugLog("[player] ios preempt fire", {
              remaining:
                Number.isFinite(duration) && duration > 0
                  ? duration - active.currentTime
                  : null,
              audioEnded: active.ended,
              hidden:
                typeof document !== "undefined" ? document.hidden : null,
            })
            iosPreemptedRef.current = currentSongId
            playIndex(advance.index, { fromQueue: advance.fromQueue })
          }
        }
        return
      }

      // Watchdog: the deck says it's playing but the audio engine is
      // suspended (Chrome on a locked Android phone, after a silent
      // gap), so nothing comes out. Try to wake it; if it won't wake,
      // stop and say so rather than run the clock through silence.
      const engineState = audioEngine.state
      if (actuallyPlaying && engineState !== null && engineState !== "running") {
        stalledTicksRef.current += 1
        void audioEngine.resume()
        if (stalledTicksRef.current >= STALLED_TICKS_LIMIT) {
          stalledTicksRef.current = 0
          debugWarn("[player] audio engine stayed suspended", engineState)
          active.pause()
          getDeck(otherDeck(activeDeckRef.current))?.pause()
          dispatch({
            type: "PLAYBACK_ERROR",
            message: "O som parou. Toca em play para continuar.",
          })
          return
        }
      } else {
        stalledTicksRef.current = 0
      }

      const leadEndsSoon =
        actuallyPlaying &&
        songLeadDuration(active, activeSongId) - active.currentTime <=
          CROSSFADE_LEAD_SECONDS

      // Non-iOS crossfade trigger that survives backgrounded throttling.
      // Fires when within CROSSFADE_LEAD_SECONDS of the reported end
      // OR when the audio has actually ended (catches VBR files where
      // audio.duration is overestimated and the song ends silently
      // before the duration math says it should).
      if (
        !crossfadeArmedRef.current &&
        stateRef.current.repeat !== "one" &&
        (leadEndsSoon || active.ended)
      ) {
        const advance = computeEarlyAdvance()
        if (advance) {
          debugLog("[player] interval-crossfade fire", {
            remaining:
              Number.isFinite(duration) && duration > 0
                ? duration - active.currentTime
                : null,
            audioEnded: active.ended,
            hidden: typeof document !== "undefined" ? document.hidden : null,
          })
          crossfadeArmedRef.current = true
          playIndex(advance.index, { crossfade: true, fromQueue: advance.fromQueue })
        }
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [getDeck, computeEarlyAdvance, playIndex])

  // ---- Public actions --------------------------------------------------

  const play = React.useCallback(
    (index: number, contextSongIds?: string[]) => {
      // First user-gesture entry point: bring up the AudioContext so
      // the audio session is owned by Web Audio (single context held
      // across all song changes) instead of by individual <audio>
      // elements. Cheap no-op once started.
      audioEngine.start()
      const s = stateRef.current
      const song = s.songs[index]
      if (!song) return

      // If a library search was active when the user picked this
      // song, attribute the play to the search term so the dropdown
      // can show "you ended up listening to ..." next time.
      if (s.search.trim().length > 0) {
        const meta = peekTrackMetadata(song.id)
        rememberSearch(s.search, {
          id: song.id,
          title: displayTitle(song, meta),
          artist: displayArtist(song, meta),
        })
      }

      // Build the natural list for this play context. If the caller
      // didn't pass one, fall back to the current library sort order.
      const natural =
        contextSongIds && contextSongIds.length > 0
          ? contextSongIds
          : s.songs.map((sg) => sg.id)

      // If shuffle is on, scramble the upcoming portion (preserving
      // the clicked song where it is). Otherwise use the natural order.
      const list = s.shuffle
        ? shufflePreservingCurrent(natural, song.id)
        : natural

      dispatch({ type: "SET_PLAYBACK_LIST", list, natural })
      playIndex(index)
    },
    [playIndex]
  )

  // Jump to a song that is already in the queue — one of the user's queued
  // songs (`queueIndex` is its place there) or an upcoming song of the
  // playback list — WITHOUT rebuilding that list. `play()` makes the clicked
  // song's whole context the new list (and reshuffles it when shuffle is on),
  // which is right for picking from the library but wrong for a queue that
  // is already laid out: this only moves the playhead. Songs in between are
  // skipped; songs after it stay exactly as they were.
  const skipTo = React.useCallback(
    (songId: string, queueIndex?: number) => {
      audioEngine.start()
      const index = stateRef.current.songs.findIndex((s) => s.id === songId)
      if (index === -1) return
      if (queueIndex === undefined) playIndex(index)
      else playIndex(index, { fromQueue: true, queueIndex })
    },
    [playIndex]
  )

  // Auto-play a song shared via ?song=<id> in the URL.
  React.useEffect(() => {
    if (sharedSongHandled.current) return
    const params = new URLSearchParams(window.location.search)
    const id = params.get("song")
    if (!id) return
    // The list the player holds, which play() indexes: sorted, and one
    // render behind `songs`.
    const index = state.songs.findIndex((s) => s.id === id)
    if (index === -1 && (state.loading || state.songs.length === 0)) return
    sharedSongHandled.current = true
    if (index !== -1) {
      play(index)
      // Opening a link is not a user gesture, so the browser may refuse
      // to start audio on a cold load — the song would sit loaded but
      // paused until the user taps play. If that happens, start it on
      // the very first tap / key press instead of making them hunt for it.
      window.setTimeout(() => {
        const active = getDeck(activeDeckRef.current)
        if (!active || !active.paused) return
        const events = ["pointerdown", "touchend", "keydown"] as const
        const cleanup = () =>
          events.forEach((e) => document.removeEventListener(e, resume, true))
        const resume = () => {
          cleanup()
          const s = stateRef.current
          const current =
            s.currentIndex !== null ? s.songs[s.currentIndex] : undefined
          const deck = getDeck(activeDeckRef.current)
          if (current?.id !== id || !deck || !deck.paused) return
          audioEngine.start()
          void deck.play().catch(() => {})
        }
        events.forEach((e) => document.addEventListener(e, resume, true))
      }, 800)
    } else {
      toast("Esta música já não está disponível", undefined, { tone: "error" })
    }
    const url = new URL(window.location.href)
    url.searchParams.delete("song")
    window.history.replaceState(null, "", url.pathname + (url.search || ""))
  }, [state.songs, state.loading, play, getDeck])

  const toggle = React.useCallback(() => {
    audioEngine.start()
    const active = getDeck(activeDeckRef.current)
    const idle = getDeck(otherDeck(activeDeckRef.current))
    const s = stateRef.current
    if (!active) return
    if (s.currentIndex === null) {
      if (s.songs.length > 0) play(0)
      return
    }
    if (active.paused) {
      cancelFades()
      audioEngine.setVolume(active, userTargetVolume())
      void active.play().catch(() => {})
    } else {
      cancelFades()
      playTokenRef.current += 1
      // Even while the song is still loading, this pause counts.
      switchingSrcRef.current = false
      active.pause()
      // If a crossfade was in progress the idle deck is also playing — pause it too.
      idle?.pause()
    }
  }, [getDeck, play, cancelFades, userTargetVolume])

  const next = React.useCallback(() => {
    const advance = computeAdvance(1, false)
    if (advance) playIndex(advance.index, { fromQueue: advance.fromQueue })
  }, [computeAdvance, playIndex])

  const prev = React.useCallback(() => {
    const active = getDeck(activeDeckRef.current)
    if (active && active.currentTime > 3) {
      active.currentTime = 0
      return
    }
    const advance = computeAdvance(-1, false)
    if (advance) playIndex(advance.index, { fromQueue: advance.fromQueue })
  }, [computeAdvance, playIndex, getDeck])

  const seek = React.useCallback(
    (seconds: number) => {
      const active = getDeck(activeDeckRef.current)
      if (!active) return
      // Waits for metadata when the song is still loading (a jam can seek
      // a song it has only just started).
      seekWhenReady(active, seconds)
      // A user-initiated seek invalidates the auto-crossfade arming so we
      // re-evaluate at the new position.
      crossfadeArmedRef.current = false
    },
    [getDeck, seekWhenReady]
  )

  const getPosition = React.useCallback(
    () => getDeck(activeDeckRef.current)?.currentTime ?? 0,
    [getDeck]
  )

  const setVolume = React.useCallback(
    (volume: number) => {
      const v = Math.max(0, Math.min(1, volume))
      const active = getDeck(activeDeckRef.current)
      const idle = getDeck(otherDeck(activeDeckRef.current))
      if (!active) return
      cancelFades()
      // Bumping the slider above 0 should also unmute.
      const wasMuted = stateRef.current.muted
      const muted = wasMuted && v === 0
      audioEngine.setVolume(active, muted ? 0 : v)
      if (idle && !idle.paused) audioEngine.setVolume(idle, muted ? 0 : v)
      dispatch({ type: "VOLUME", volume: v, muted })
    },
    [getDeck, cancelFades]
  )

  const toggleMute = React.useCallback(() => {
    const active = getDeck(activeDeckRef.current)
    const idle = getDeck(otherDeck(activeDeckRef.current))
    if (!active) return
    const s = stateRef.current
    const muted = !s.muted
    const target = muted ? 0 : s.volume
    audioEngine.setVolume(active, target)
    if (idle && !idle.paused) audioEngine.setVolume(idle, target)
    dispatch({ type: "VOLUME", volume: s.volume, muted })
  }, [getDeck])

  const toggleShuffle = React.useCallback(() => {
    const currentSongId = activeSongIdFrom(stateRef.current)
    dispatch({ type: "TOGGLE_SHUFFLE", currentSongId })
  }, [])

  const cycleRepeat = React.useCallback(() => {
    dispatch({ type: "CYCLE_REPEAT" })
  }, [])

  const setRepeat = React.useCallback((repeat: RepeatMode) => {
    dispatch({ type: "SET_REPEAT", repeat })
  }, [])

  const adoptPlayback = React.useCallback(
    (plan: { list: string[]; cursorId: string | null; shuffle: boolean }) => {
      dispatch({ type: "ADOPT_PLAYBACK", ...plan })
    },
    []
  )

  const setSearch = React.useCallback((query: string) => {
    dispatch({ type: "SEARCH", query })
  }, [])

  const setSort = React.useCallback((sort: SortMode) => {
    dispatch({ type: "SET_SORT", sort })
  }, [])

  // ---- Queue actions ---------------------------------------------------

  // Each queue entry needs a stable per-occurrence key so framer-motion
  // Reorder can identify it across re-renders even when the same song
  // id is queued multiple times.
  const newKey = (): string =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36)

  const queueAdd = React.useCallback((songId: string) => {
    const s = stateRef.current
    dispatch({
      type: "QUEUE_SET",
      queue: [...s.userQueue, { key: newKey(), songId }],
    })
  }, [])

  const queueAddMany = React.useCallback((songIds: string[]) => {
    if (songIds.length === 0) return
    const s = stateRef.current
    dispatch({
      type: "QUEUE_SET",
      queue: [
        ...s.userQueue,
        ...songIds.map((songId) => ({ key: newKey(), songId })),
      ],
    })
  }, [])

  const queueRemove = React.useCallback((index: number) => {
    const s = stateRef.current
    if (index < 0 || index >= s.userQueue.length) return
    dispatch({
      type: "QUEUE_SET",
      queue: [
        ...s.userQueue.slice(0, index),
        ...s.userQueue.slice(index + 1),
      ],
    })
  }, [])

  const queueMove = React.useCallback((from: number, to: number) => {
    const s = stateRef.current
    if (
      from < 0 ||
      from >= s.userQueue.length ||
      to < 0 ||
      to >= s.userQueue.length ||
      from === to
    )
      return
    const next = [...s.userQueue]
    const [moved] = next.splice(from, 1)
    if (moved !== undefined) next.splice(to, 0, moved)
    dispatch({ type: "QUEUE_SET", queue: next })
  }, [])

  // Accept either bare song ids (legacy callers) or full QueueItem
  // objects. We map ids to fresh-keyed items, but if the caller passed
  // existing items (e.g. drag reorder) we keep their stable keys so
  // the in-flight drag stays bound to the correct row.
  const queueSet = React.useCallback(
    (input: QueueInput[]) => {
      const queue = input.map((entry) =>
        typeof entry === "string"
          ? { key: newKey(), songId: entry }
          : { ...entry, key: entry.key ?? newKey() }
      )
      dispatch({ type: "QUEUE_SET", queue })
    },
    []
  )

  const queueClear = React.useCallback(() => {
    dispatch({ type: "QUEUE_SET", queue: [] })
  }, [])

  const reorderUpcoming = React.useCallback((newUpcoming: string[]) => {
    const s = stateRef.current
    const list = s.playbackList
    // Anchor on playbackCursorId (see its doc comment) rather than
    // whatever song is currently playing — if a queued song is active,
    // its position in `list` is unrelated to "where we are" in the
    // natural sequence being reordered here.
    const here = playbackCursorIndex(list, s.playbackCursorId)
    if (here === -1) return
    const next = [...list.slice(0, here + 1), ...newUpcoming]
    dispatch({
      type: "SET_PLAYBACK_LIST",
      list: next,
      natural: s.playbackNatural,
    })
  }, [])

  const clearPlaybackError = React.useCallback(() => {
    dispatch({ type: "PLAYBACK_ERROR", message: null })
  }, [])

  const removeFromUpcoming = React.useCallback((songId: string) => {
    const s = stateRef.current
    const currentSongId = activeSongIdFrom(s)
    if (!currentSongId || songId === currentSongId) return
    // Anchor on playbackCursorId, not currentSongId — see reorderUpcoming.
    const here = playbackCursorIndex(s.playbackList, s.playbackCursorId)
    if (here === -1) return
    // Only drop occurrences AFTER the current song so the past stays
    // intact (matters if we ever expose history-based prev navigation).
    const next: string[] = []
    for (let i = 0; i < s.playbackList.length; i++) {
      if (i > here && s.playbackList[i] === songId) continue
      next.push(s.playbackList[i]!)
    }
    dispatch({
      type: "SET_PLAYBACK_LIST",
      list: next,
      natural: s.playbackNatural,
    })
  }, [])

  // ---- Public context value --------------------------------------------

  // Main player context — everything EXCEPT high-frequency progress.
  // Excluding state.position / state.duration from this memo (and its
  // deps) means the value bag is stable across `timeupdate` ticks, so
  // every consumer of `usePlayer()` doesn't re-render 4x per second
  // during playback. Progress is exposed via a separate, narrower
  // context below — components that need it opt into
  // `usePlayerProgress()`.
  const value = React.useMemo<PlayerContextValue>(
    () => ({
      songs: state.songs,
      currentIndex: state.currentIndex,
      isPlaying: state.isPlaying,
      volume: state.volume,
      muted: state.muted,
      shuffle: state.shuffle,
      repeat: state.repeat,
      search: state.search,
      sort: state.sort,
      loading: state.loading,
      error: state.error,
      playbackError: state.playbackError,
      userQueue: state.userQueue,
      playbackList: state.playbackList,
      playbackCursorId: state.playbackCursorId,
      play,
      skipTo,
      toggle,
      next,
      prev,
      seek,
      getPosition,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      setRepeat,
      adoptPlayback,
      setSearch,
      setSort,
      reload,
      queueAdd,
      queueAddMany,
      queueRemove,
      queueMove,
      queueSet,
      queueClear,
      reorderUpcoming,
      removeFromUpcoming,
      clearPlaybackError,
    }),
    [
      state.songs,
      state.currentIndex,
      state.isPlaying,
      state.volume,
      state.muted,
      state.shuffle,
      state.repeat,
      state.search,
      state.sort,
      state.loading,
      state.error,
      state.playbackError,
      state.userQueue,
      state.playbackList,
      state.playbackCursorId,
      play,
      skipTo,
      toggle,
      next,
      prev,
      seek,
      getPosition,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      setRepeat,
      adoptPlayback,
      setSearch,
      setSort,
      reload,
      queueAdd,
      queueAddMany,
      queueRemove,
      queueMove,
      queueSet,
      queueClear,
      reorderUpcoming,
      removeFromUpcoming,
      clearPlaybackError,
    ]
  )

  const progress = React.useMemo<PlayerProgress>(
    () => ({ position: state.position, duration: state.duration }),
    [state.position, state.duration]
  )

  // Publish the canonical duration to the non-reactive snapshot that
  // usePlayTracking reads at record time (see lib/playback-duration.ts).
  // An effect (not a render-time write) so it stays out of the render
  // path; deps exclude position so it only fires on song/duration change.
  const currentSongIdForSnapshot =
    state.currentIndex !== null
      ? state.songs[state.currentIndex]?.id ?? null
      : null
  React.useEffect(() => {
    reportPlaybackDuration(currentSongIdForSnapshot, state.duration)
  }, [currentSongIdForSnapshot, state.duration])

  return (
    <PlayerContext.Provider value={value}>
      <PlayerProgressContext.Provider value={progress}>
        <audio ref={deckARef} preload="auto" crossOrigin="anonymous" />
        <audio ref={deckBRef} preload="auto" crossOrigin="anonymous" />
        {children}
      </PlayerProgressContext.Provider>
    </PlayerContext.Provider>
  )
}
