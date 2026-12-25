import * as React from "react"
import { GripVertical } from "lucide-react"
import { Reorder, useDragControls } from "framer-motion"

import { Button } from "@workspace/ui/components/button"

import { TrackArtwork } from "@/components/library/track-artwork"
import { useTrackVisuals } from "@/hooks/useTrackVisuals"
import { displayArtist, displayTitle } from "@/lib/song-display"
import type { Song } from "@/lib/types"

interface PlaylistReorderListProps {
  songs: Song[]
  /** Resolves once saved, or once the failure was shown. */
  onSave: (songIds: string[]) => Promise<void>
  onCancel: () => void
}

/**
 * A playlist's songs with a grip each. Nothing is stored until "Guardar", so
 * a drag by mistake costs nothing.
 */
export function PlaylistReorderList({
  songs,
  onSave,
  onCancel,
}: PlaylistReorderListProps) {
  const [ids, setOrder] = React.useState(() => songs.map((song) => song.id))
  const [saving, setSaving] = React.useState(false)
  const [announcement, setAnnouncement] = React.useState("")
  const byId = new Map(songs.map((song) => [song.id, song]))
  // Songs can come and go underneath: "Adicionar músicas" stays in the menu,
  // and the page may refresh.
  const known = new Set(ids)
  const order = [
    ...ids.filter((id) => byId.has(id)),
    ...songs.map((song) => song.id).filter((id) => !known.has(id)),
  ]
  const changed = order.some((id, i) => id !== songs[i]?.id)

  // The list sits below the cover: bring it into view when it opens.
  const rootRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    rootRef.current?.scrollIntoView({ block: "start" })
    rootRef.current?.focus({ preventScroll: true })
  }, [])

  const move = (id: string, step: -1 | 1) => {
    const from = order.indexOf(id)
    const to = from + step
    if (to < 0 || to >= order.length) return
    const next = [...order]
    next.splice(from, 1)
    next.splice(to, 0, id)
    setOrder(next)
    setAnnouncement(`Posição ${to + 1} de ${next.length}`)
  }

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="Reordenar músicas"
      tabIndex={-1}
      className="scroll-mt-14 outline-none"
    >
      <div className="bg-background sticky top-[calc(var(--header-height,3.5rem)+var(--install-pill-row,0px))] z-10 flex items-center gap-2 py-2">
        <p className="text-muted-foreground min-w-0 flex-1 text-sm">
          Arrasta para mudar a ordem
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={saving}
          onClick={onCancel}
        >
          Cancelar
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving || !changed}
          onClick={async () => {
            setSaving(true)
            await onSave(order)
            setSaving(false)
          }}
        >
          {saving ? "A guardar…" : "Guardar"}
        </Button>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <Reorder.Group
        axis="y"
        values={order}
        onReorder={setOrder}
        className="flex flex-col"
      >
        {order.map((id) => (
          <ReorderRow
            key={id}
            song={byId.get(id)!}
            disabled={saving}
            onMove={(step) => move(id, step)}
          />
        ))}
      </Reorder.Group>
    </div>
  )
}

function ReorderRow({
  song,
  disabled,
  onMove,
}: {
  song: Song
  disabled: boolean
  onMove: (step: -1 | 1) => void
}) {
  const { ref, meta } = useTrackVisuals<HTMLDivElement>(
    song.id,
    true,
    song.modifiedTime
  )
  const dragControls = useDragControls()
  const title = displayTitle(song, meta)
  const artist = displayArtist(song, meta)

  return (
    <Reorder.Item
      value={song.id}
      // Only the grip drags, so the rest of the row still scrolls the page.
      dragListener={false}
      dragControls={dragControls}
      dragElastic={0}
      dragMomentum={false}
      whileDrag={{ boxShadow: "0 8px 24px rgba(0,0,0,0.15)" }}
      className="bg-background relative rounded-md"
    >
      <div ref={ref} className="flex min-w-0 items-center gap-3 py-1.5 pl-2">
        <TrackArtwork meta={meta} label={title} className="size-10" />
        <div className="min-w-0 flex-1">
          <p className="text-foreground truncate text-sm font-medium">{title}</p>
          {artist ? (
            <p className="text-muted-foreground truncate text-xs">{artist}</p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Mover ${title}. Usa as setas para cima e para baixo.`}
          onPointerDown={(event) => dragControls.start(event)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
            event.preventDefault()
            const grip = event.currentTarget
            onMove(event.key === "ArrowUp" ? -1 : 1)
            // Moving the row in the page can drop its focus.
            requestAnimationFrame(() => grip.focus())
          }}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/40 flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing"
        >
          <GripVertical className="size-5" />
        </button>
      </div>
    </Reorder.Item>
  )
}
