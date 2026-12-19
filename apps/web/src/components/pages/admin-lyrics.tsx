import * as React from "react"
import { Check, Play, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"

import { KaraokeView } from "@/components/player/karaoke-view"
import { usePlayer } from "@/hooks/usePlayer"
import {
  approveLyrics,
  fetchPendingLyrics,
  rejectLyrics,
  type PendingLyrics,
} from "@/lib/song-lyrics"
import { linesToText, lyricsKind } from "@/lib/synced-lyrics"

/** Admin tab: lyrics and synchronisations waiting for approval. */
export function AdminLyrics() {
  const { songs, currentIndex, play } = usePlayer()
  const [items, setItems] = React.useState<PendingLyrics[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [reload, setReload] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    fetchPendingLyrics()
      .then((rows) => {
        if (!cancelled) setItems(rows)
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(
            reason instanceof Error ? reason.message : "Erro ao carregar."
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [reload])

  // Reloads even after a failure: someone else may have decided meanwhile.
  const decide = async (id: string, action: () => Promise<void>) => {
    setBusyId(id)
    setError(null)
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro.")
    } finally {
      setBusyId(null)
      setReload((n) => n + 1)
    }
  }

  if (!items && !error) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        A carregar letras...
      </p>
    )
  }
  const currentId = currentIndex === null ? undefined : songs[currentIndex]?.id
  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {items?.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          Sem letras por aprovar.
        </p>
      ) : null}
      <ul aria-label="Letras por aprovar" className="flex flex-col gap-4">
        {items?.map((item) => {
          const index = songs.findIndex((song) => song.id === item.songId)
          const synced = lyricsKind(item.lines) === "synced"
          return (
            <li
              key={item.id}
              className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4 shadow-sm"
            >
              <div className="min-w-0">
                <p className="text-foreground truncate text-sm font-semibold">
                  {songs[index]?.title ?? "Música desconhecida"}
                </p>
                <p className="text-muted-foreground text-xs">
                  {item.author} · {synced ? "Sincronizada" : "Só texto"} ·{" "}
                  {new Date(item.createdAt).toLocaleDateString("pt-PT")}
                </p>
              </div>
              {openId === item.id ? (
                synced ? (
                  <div className="border-border h-64 rounded-md border">
                    <KaraokeView
                      lines={item.lines}
                      active={currentId === item.songId}
                      variant="compact"
                    />
                  </div>
                ) : (
                  <pre className="border-border max-h-64 overflow-y-auto rounded-md border p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap">
                    {linesToText(item.lines)}
                  </pre>
                )
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={index === -1}
                  onClick={() => {
                    setOpenId(item.id)
                    play(index)
                  }}
                >
                  <Play className="size-4" />
                  Ouvir
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyId === item.id}
                  onClick={() =>
                    void decide(item.id, () => rejectLyrics(item.id))
                  }
                >
                  <X className="size-4" />
                  Rejeitar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() =>
                    void decide(item.id, () => approveLyrics(item))
                  }
                >
                  <Check className="size-4" />
                  Aprovar
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
