import * as React from "react"

import { getChordsFor, getLyricsFor, subscribeToLyrics } from "@/lib/lyrics"

/**
 * Read the lyrics for a song by display title. Re-renders when the
 * background lyrics cache updates (e.g. after a 24 h refresh that
 * fills in a previously-missing song).
 */
export function useLyrics(title: string | undefined): string | undefined {
  const subscribe = React.useCallback(
    (callback: () => void) => subscribeToLyrics(callback),
    []
  )
  const getSnapshot = React.useCallback(
    () => (title ? getLyricsFor(title) : undefined),
    [title]
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** The song's lyrics with chords, or undefined if it has none. */
export function useChords(title: string | undefined): string | undefined {
  const subscribe = React.useCallback(
    (callback: () => void) => subscribeToLyrics(callback),
    []
  )
  const getSnapshot = React.useCallback(
    () => (title ? getChordsFor(title) : undefined),
    [title]
  )
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
