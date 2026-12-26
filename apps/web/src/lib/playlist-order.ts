/**
 * `current` with the ids of `wanted` in that order. Ids only in `current`
 * (added meanwhile, or no longer in the catalogue) keep their place, and ids
 * only in `wanted` (removed meanwhile) don't come back.
 */
export function applyOrder(current: string[], wanted: string[]): string[] {
  const existing = new Set(current)
  const next = wanted.filter((id) => existing.has(id))
  const moving = new Set(next)
  let i = 0
  return current.map((id) => (moving.has(id) ? next[i++]! : id))
}
