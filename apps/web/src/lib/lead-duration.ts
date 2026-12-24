/**
 * Duration for deciding when to start the end-of-song crossfade.
 * `best` is the larger of the tag and browser durations, which is right
 * for the progress bar, but when the browser overestimates a VBR file the
 * lead window never arrives: the song hits `ended`, and on a locked Android
 * phone the silent gap that follows is when Chrome suspends audio. When the
 * two agree within 15%, the tag duration is the accurate one; otherwise
 * fall back to `best`.
 */
export function leadDuration(
  audio: { duration: number; currentTime: number },
  tag: number,
  best: number
): number {
  if (
    tag > audio.currentTime &&
    Math.abs(audio.duration - tag) <= tag * 0.15
  ) {
    return tag
  }
  // 0 means still loading: not known yet, not about to end.
  return best || Number.POSITIVE_INFINITY
}
