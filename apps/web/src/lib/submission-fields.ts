/** Checks and naming for the /submit form. */

/**
 * Songs are stored and served as MP3, so nothing else can go in. Reads the
 * content, not the name: a renamed WAV is still a WAV.
 */
export async function isMp3(file: Blob): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
    // "ID3": the tags most files start with.
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true
    // Otherwise an MPEG Layer III frame, after any zero padding.
    const start = bytes.findIndex((byte) => byte !== 0)
    return bytes[start] === 0xff && ((bytes[start + 1] ?? 0) & 0xe6) === 0xe2
  } catch {
    return false
  }
}

export const MIN_YEAR = 1900

/** Empty is fine: the year is optional. */
export function isValidYear(
  year: string,
  currentYear = new Date().getFullYear()
): boolean {
  if (!year) return true
  // Digits only: Number() also reads "2e3", which is stored as typed.
  return /^\d{4}$/.test(year) && +year >= MIN_YEAR && +year <= currentYear
}

/**
 * Name for the uploaded files. Storage refuses accented keys, so letters
 * lose the accent instead of disappearing ("Música" → "Musica").
 */
export function uploadName(artist: string, title: string): string {
  return `${artist} - ${title}`
    .normalize("NFD")
    .replace(/[^a-z0-9 _-]/gi, "")
    .trim()
    .replace(/\s+/g, "_")
}
