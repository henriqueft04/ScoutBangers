import { lyricsKind, type LyricLine } from "@/lib/synced-lyrics"

const drafts = new Map<string, Promise<LyricLine[] | null>>()

/**
 * Automatic drafts for songs with no lyrics anywhere: what speech
 * recognition heard, cut into timed lines (tools/lyrics-align/drafts.py).
 * About one word in five is wrong, so wherever they show they carry a
 * warning, and they fill the editor for whoever corrects them. Once a
 * corrected version is approved it takes their place.
 * Static files shipped with the app, fetched once per song.
 */
export function fetchAutoLyrics(songId: string): Promise<LyricLine[] | null> {
  let draft = drafts.get(songId)
  if (!draft) {
    draft = load(songId)
    drafts.set(songId, draft)
    // A failed read (offline) is tried again next time.
    void draft.then((lines) => {
      if (!lines) drafts.delete(songId)
    })
  }
  return draft
}

async function load(songId: string): Promise<LyricLine[] | null> {
  try {
    const response = await fetch(
      `/lyrics-drafts/${encodeURIComponent(songId)}.json`
    )
    // The SPA answers unknown paths with index.html: only JSON counts.
    if (
      !response.ok ||
      !response.headers.get("content-type")?.includes("json")
    ) {
      return null
    }
    const lines = (await response.json()) as LyricLine[]
    return Array.isArray(lines) && lyricsKind(lines) === "synced"
      ? lines
      : null
  } catch {
    return null
  }
}
