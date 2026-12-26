import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import { formatCount } from "@/lib/format"
import { MAP_HEIGHT, MAP_WIDTH, REGION_SHAPES } from "@/lib/region-shapes"

const INSETS = [
  { label: "Açores", x: 2, y: 128, w: 120, h: 72 },
  { label: "Madeira", x: 2, y: 276, w: 120, h: 66 },
]

/** How many leading regiões get a numbered marker on the map. */
const MARKED = 5

interface RegionMapProps {
  /** Total per região name (as stored on profiles). */
  totals: Map<string, number>
  /** Unit for the caption, singular and plural. */
  unit: [string, string]
  loading?: boolean
}

/**
 * Choropleth of the CNE regiões: darker maroon = more. The top five carry
 * their rank on the map itself, and tapping a região shows its rank and
 * figure underneath. Starts on the leader.
 */
export function RegionMap({ totals, unit, loading }: RegionMapProps) {
  const ranked = React.useMemo(
    () =>
      [...totals.entries()]
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([name]) => name),
    [totals]
  )
  const rankOf = React.useCallback(
    (name: string) => {
      const i = ranked.indexOf(name)
      return i === -1 ? null : i + 1
    },
    [ranked]
  )
  const max = totals.get(ranked[0] ?? "") ?? 1
  const [selected, setSelected] = React.useState<string | null>(null)
  const active = selected ?? ranked[0] ?? null
  const activeValue = active ? (totals.get(active) ?? 0) : 0
  const activeRank = active ? rankOf(active) : null

  if (loading) {
    return (
      // The bottom margin holds the place of the legend and the caption. The
      // key keeps the map from reusing this element, which the browser
      // would count as a layout shift.
      <div
        key="loading"
        className="bg-muted mx-auto mb-[4.625rem] w-full max-w-xs animate-pulse rounded-xl"
        style={{ aspectRatio: `${MAP_WIDTH} / ${MAP_HEIGHT}` }}
      />
    )
  }

  // Draw the active região last so its outline isn't covered by neighbours.
  const shapes = [...REGION_SHAPES].sort(
    (a, b) => Number(a.name === active) - Number(b.name === active)
  )

  return (
    <div className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        className="mx-auto block w-full max-w-xs touch-manipulation"
        role="group"
        aria-label="Mapa das regiões"
      >
        {/* Island insets, framed so they read as "not to scale, over here". */}
        {INSETS.map((inset) => (
          <g key={inset.label} pointerEvents="none">
            <rect
              x={inset.x}
              y={inset.y}
              width={inset.w}
              height={inset.h}
              rx={6}
              className="stroke-border fill-none"
              strokeWidth={1}
            />
            <text
              x={inset.x + 7}
              y={inset.y + 13}
              className="fill-muted-foreground"
              style={{ fontSize: 10 }}
            >
              {inset.label}
            </text>
          </g>
        ))}
        {shapes.map((shape) => {
          const value = totals.get(shape.name) ?? 0
          // sqrt so mid-sized regiões still read, not just the leader.
          const strength =
            value > 0 ? Math.round(12 + Math.sqrt(value / max) * 88) : 0
          const isActive = shape.name === active
          const rank = rankOf(shape.name)
          const island = shape.name === "Açores" || shape.name === "Madeira"
          return (
            <path
              key={shape.name}
              d={shape.d}
              role="button"
              tabIndex={0}
              aria-label={`${shape.name}: ${rank ? `${rank}.º, ` : ""}${formatCount(value)} ${value === 1 ? unit[0] : unit[1]}`}
              aria-pressed={isActive}
              onClick={() => setSelected(shape.name)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  setSelected(shape.name)
                }
              }}
              className={cn(
                "cursor-pointer outline-none transition-[fill,stroke-width] duration-150",
                isActive
                  ? "stroke-foreground"
                  : island
                    ? "stroke-muted-foreground/50"
                    : "stroke-background"
              )}
              style={{
                fill:
                  value > 0
                    ? `color-mix(in srgb, var(--primary) ${strength}%, var(--card))`
                    : "var(--muted)",
                // Islands are a few units wide: a thick outline would hide them.
                strokeWidth: island
                  ? isActive
                    ? 1.2
                    : 0.5
                  : isActive
                    ? 2.2
                    : 1,
                strokeLinejoin: "round",
              }}
            />
          )
        })}
        {REGION_SHAPES.map((shape) => {
          const rank = rankOf(shape.name)
          if (!rank || rank > MARKED) return null
          return (
            <g
              key={shape.name}
              pointerEvents="none"
              transform={`translate(${shape.cx} ${shape.cy})`}
            >
              <circle r={10} className="fill-background" />
              <text
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-foreground font-semibold"
                style={{ fontSize: 11 }}
              >
                {rank}
              </text>
            </g>
          )
        })}
      </svg>

      {/* Legend for the shading. */}
      <div
        aria-hidden
        className="text-muted-foreground mx-auto flex w-full max-w-xs items-center gap-2 text-[11px]"
      >
        <span>Menos</span>
        <span
          className="h-1.5 flex-1 rounded-full"
          style={{
            backgroundImage:
              "linear-gradient(to right, color-mix(in srgb, var(--primary) 12%, var(--card)), var(--primary))",
          }}
        />
        <span>Mais</span>
      </div>

      <div
        className="mx-auto flex w-full max-w-xs items-baseline gap-2 border-t pt-3"
        aria-live="polite"
      >
        {activeRank ? (
          <span className="text-muted-foreground w-7 shrink-0 text-sm tabular-nums">
            {activeRank}.º
          </span>
        ) : null}
        <span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
          {active ?? "Sem dados"}
        </span>
        <span className="text-foreground shrink-0 text-sm tabular-nums">
          {formatCount(activeValue)}{" "}
          <span className="text-muted-foreground text-xs">
            {activeValue === 1 ? unit[0] : unit[1]}
          </span>
        </span>
      </div>
    </div>
  )
}
