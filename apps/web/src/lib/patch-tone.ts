/** Three brand tones (theme tokens) so a run of cover-less songs doesn't read as one block. */
const TONES = ["var(--patch-1)", "var(--patch-2)", "var(--patch-3)"]

function hash(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** The CSS colour a generated cover for `label` is drawn in. */
export function patchTone(label: string): string {
  return TONES[hash(label.trim()) % TONES.length]!
}
