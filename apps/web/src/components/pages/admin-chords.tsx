import * as React from "react"
import { Check, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"

import { ChordPreview } from "@/components/player/chorded-lyrics"
import { usePendingList } from "@/hooks/usePendingList"
import { useSongLyrics } from "@/hooks/useSongLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { visibleChords } from "@/lib/chord-sheet"
import {
  approveChords,
  fetchPendingChords,
  rejectChords,
  type PendingChords,
} from "@/lib/song-chords"
import { forgetApprovedLyrics } from "@/lib/song-lyrics"

/** One suggestion: the approved lyric with the suggested chords over it. */
function ChordCard({
  item,
  title,
  busy,
  onDecide,
}: {
  item: PendingChords
  title: string
  busy: boolean
  onDecide: (action: () => Promise<void>) => void
}) {
  // undefined: loading or unreadable (retry); null: no approved lyric.
  const lines = useSongLyrics(item.songId)
  const shown = React.useMemo(
    () => visibleChords(item.chords, lines ?? null),
    [item.chords, lines]
  )
  const hidden = item.chords.length - shown.size

  return (
    <li className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4 shadow-sm">
      <div className="min-w-0">
        <p className="text-foreground truncate text-sm font-semibold">
          {title}
        </p>
        <p className="text-muted-foreground text-xs">
          {item.author} · {new Date(item.createdAt).toLocaleDateString("pt-PT")}
        </p>
      </div>
      {lines === undefined ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-muted-foreground text-sm">A carregar letra...</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => forgetApprovedLyrics(item.songId)}
          >
            Tentar de novo
          </Button>
        </div>
      ) : lines ? (
        // Dark surface: the chord gold is made for it and unreadable on the light page.
        <div className="max-h-96 overflow-y-auto rounded-lg bg-neutral-900 p-4 text-base leading-[2.2] text-white">
          <ChordPreview lines={lines} marks={shown} />
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          Esta música já não tem letra aprovada.
        </p>
      )}
      {lines && shown.size === 0 ? (
        <p className="text-muted-foreground text-xs">
          Nenhum acorde bate com a letra atual.
        </p>
      ) : lines && hidden > 0 ? (
        <p className="text-muted-foreground text-xs">
          {hidden} {hidden === 1 ? "linha já não bate" : "linhas já não batem"}{" "}
          com a letra
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || lines === undefined}
          onClick={() => onDecide(() => rejectChords(item.id))}
        >
          <X className="size-4" />
          Rejeitar
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || !lines || shown.size === 0}
          onClick={() => onDecide(() => approveChords(item))}
        >
          <Check className="size-4" />
          Aprovar
        </Button>
      </div>
    </li>
  )
}

/** Admin tab: chord suggestions waiting for approval. */
export function AdminChords() {
  const { songs } = usePlayer()
  const { items, error, busyId, decide } = usePendingList(fetchPendingChords)

  if (!items && !error) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        A carregar acordes...
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {items?.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          Sem acordes por aprovar.
        </p>
      ) : null}
      <ul aria-label="Acordes por aprovar" className="flex flex-col gap-4">
        {items?.map((item) => (
          <ChordCard
            key={item.id}
            item={item}
            title={
              songs.find((song) => song.id === item.songId)?.title ??
              "Música desconhecida"
            }
            busy={busyId === item.id}
            onDecide={(action) => void decide(item.id, action)}
          />
        ))}
      </ul>
    </div>
  )
}
