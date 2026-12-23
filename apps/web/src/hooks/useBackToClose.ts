import * as React from "react"

type Layers = Record<string, true>

/**
 * While `active`, the browser/OS back button closes this layer (a sheet,
 * panel or modal) instead of leaving the page.
 *
 * A history entry marked `{ [layer]: true, ...parents }` is pushed on open.
 * Back pops it and calls `onBack`; a back that lands on another entry still
 * marked with this layer (a deeper layer closing) is ignored. Closing the
 * layer any other way pops its entry again, so history doesn't fill up.
 *
 * `parents` are the layers this one sits on, so their own listeners see
 * their marker still in place and stay open.
 */
export function useBackToClose(
  active: boolean,
  layer: string,
  onBack: () => void,
  parents: readonly string[] = []
): void {
  const onBackRef = React.useRef(onBack)
  React.useEffect(() => {
    onBackRef.current = onBack
  }, [onBack])

  const parentKey = parents.join(",")
  React.useEffect(() => {
    if (!active) return
    const marker: Layers = { [layer]: true }
    for (const parent of parentKey ? parentKey.split(",") : []) marker[parent] = true
    window.history.pushState(marker, "")
    const isOurs = (state: unknown) =>
      typeof state === "object" && state !== null && (state as Layers)[layer] === true
    const onPop = (event: PopStateEvent) => {
      if (isOurs(event.state)) return
      onBackRef.current()
    }
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      if (isOurs(window.history.state)) window.history.back()
    }
  }, [active, layer, parentKey])
}
