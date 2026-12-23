/**
 * Instrumental mode: while it's on, a song that has a version without the
 * voices (`Song.instrumental`, see song-catalog.ts) plays that version.
 *
 * Kept outside the player reducer. Every place that picks a song's audio
 * goes through `peekResolvedSrc`, which asks `wantsInstrumental`, so the
 * decks, the crossfade and the next-song preload all follow the mode. The
 * player provider subscribes, to swap the song that's already playing.
 *
 * In memory only: it starts off each time the app opens, so nobody is left
 * the next day wondering where the voices went.
 */
import * as React from "react"

let on = false
const available = new Set<string>()
/** Songs whose instrumental failed to load this session. */
const broken = new Set<string>()
const listeners = new Set<() => void>()
/** Bumped on every change, as the snapshot for useSyncExternalStore. */
let version = 0

function emit() {
  version++
  for (const listener of listeners) listener()
}

/** The songs that have an instrumental, from the song list. */
export function setInstrumentalSongs(ids: Iterable<string>): void {
  const next = new Set(ids)
  if (next.size === available.size && [...next].every((id) => available.has(id))) return
  available.clear()
  for (const id of next) available.add(id)
  emit()
}

export function hasInstrumental(songId: string): boolean {
  return available.has(songId) && !broken.has(songId)
}

export function instrumentalOn(): boolean {
  return on
}

export function setInstrumentalOn(next: boolean): void {
  if (on === next) return
  on = next
  emit()
}

/** Whether this song should play without the voices right now. */
export function wantsInstrumental(songId: string): boolean {
  return on && hasInstrumental(songId)
}

/** The instrumental didn't load: play the song as it is from now on. */
export function markInstrumentalBroken(songId: string): void {
  if (broken.has(songId)) return
  broken.add(songId)
  emit()
}

export function subscribeInstrumental(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** For the switch: whether the mode is on and the song has one to play. */
export function useInstrumental(songId: string | undefined): {
  on: boolean
  available: boolean
} {
  React.useSyncExternalStore(subscribeInstrumental, () => version)
  return { on, available: songId ? hasInstrumental(songId) : false }
}
