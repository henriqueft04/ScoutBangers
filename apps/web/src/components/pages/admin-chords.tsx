import * as React from "react"
import { Check, Pencil, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"

import { ChordPreview } from "@/components/player/chorded-lyrics"
import { ChordSheetEditor } from "@/components/player/chord-sheet-editor"
import { usePendingList } from "@/hooks/usePendingList"
import { useSongLyrics } from "@/hooks/useSongLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { visibleChords } from "@/lib/chord-sheet"
import {
  amendChords,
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
  onAmended,
}: {
  item: PendingChords
  title: string
  busy: boolean
  onDecide: (action: () => Promise<void>) => void
  /** The suggestion was corrected: load it again. */
  onAmended: () => void
}) {
  const [fixing, setFixing] = React.useState(false)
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
      ) : lines && fixing ? (
        // The same sheet editor people use, saving over the suggestion.
        <div className="border-border flex h-[40rem] flex-col overflow-hidden rounded-lg border">
          <ChordSheetEditor
            songId={item.songId}
            lines={lines}
            layer={item.chords}
            isAdmin
            onClose={() => setFixing(false)}
            onSent={() => {
              setFixing(false)
              onAmended()
            }}
            onSave={(layer) => amendChords(item.id, layer)}
            saveLabel="Guardar correção"
          />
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
      <div className="flex flex-wrap justify-end gap-2" hidden={fixing}>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy || !lines}
          onClick={() => setFixing(true)}
        >
          <Pencil className="size-4" />
          Corrigir
        </Button>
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
  const { items, error, busyId, decide, refresh } =
    usePendingList(fetchPendingChords)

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
            onAmended={refresh}
          />
        ))}
      </ul>
    </div>
  )
}
