/**
 * Scrolls `box` so that `item` sits `anchor` of the way down it (0.5: the
 * middle). Only the box moves: `scrollIntoView` would drag the surrounding
 * sheet and page too.
 */
export function centerInBox(
  box: HTMLElement,
  item: Element,
  anchor = 0.5
): void {
  const outer = box.getBoundingClientRect()
  const inner = item.getBoundingClientRect()
  box.scrollTo({
    top:
      box.scrollTop +
      inner.top -
      outer.top -
      (outer.height - inner.height) * anchor,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  })
}
