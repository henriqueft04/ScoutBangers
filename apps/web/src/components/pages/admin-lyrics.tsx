import * as React from "react"
import { Check, Pencil, Play, RotateCcw, Trash2, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"

import { AdminSubtabs } from "@/components/pages/admin-subtabs"
import { KaraokeView } from "@/components/player/karaoke-view"
import { ConfirmDialog } from "@/components/profile/confirm-dialog"
import { usePendingList } from "@/hooks/usePendingList"
import { usePlayer } from "@/hooks/usePlayer"
import {
  amendLyrics,
  approveLyrics,
  deleteApprovedLyrics,
  fetchLyricsSuggestions,
  fetchPublishedLyrics,
  rejectLyrics,
  restoreLyrics,
  type PendingLyrics,
} from "@/lib/song-lyrics"
import {
  linesToText,
  lyricsKind,
  textToLines,
  type LyricLine,
} from "@/lib/synced-lyrics"
import { friendlyError } from "@/lib/api-error"

type View = "pending" | "published" | "rejected"

const VIEWS: { value: View; text: string }[] = [
  { value: "pending", text: "Por aprovar" },
  { value: "published", text: "Publicadas" },
  { value: "rejected", text: "Rejeitadas" },
]

const FETCH: Record<View, () => Promise<PendingLyrics[]>> = {
  pending: () => fetchLyricsSuggestions("pending"),
  published: fetchPublishedLyrics,
  rejected: () => fetchLyricsSuggestions("rejected"),
}

const EMPTY: Record<View, string> = {
  pending: "Sem letras por aprovar.",
  published: "Ainda não há letras publicadas.",
  rejected: "Nenhuma letra rejeitada nos últimos 7 dias.",
}

/**
 * Admin tab: lyrics and synchronisations waiting for approval, the ones that
 * are up (to remove), and those rejected in the last week (to restore).
 */
export function AdminLyrics() {
  const [view, setView] = React.useState<View>("pending")
  return (
    <div className="flex flex-col gap-4">
      <AdminSubtabs
        view={view}
        options={VIEWS}
        onChange={setView}
        label="Estado das letras"
      />
      {/* Keyed: each view starts from its own empty list. */}
      <LyricsList key={view} view={view} />
    </div>
  )
}

/**
 * An admin fixing a suggestion before approving it: its words as text, the
 * times kept (lines joined or split get theirs from the words around them).
 * Saved over the suggestion, which then waits to be approved as fixed.
 */
function LyricsFix({
  item,
  onCancel,
  onSaved,
}: {
  item: PendingLyrics
  onCancel: () => void
  onSaved: () => void
}) {
  const [text, setText] = React.useState(() => linesToText(item.lines))
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const synced = lyricsKind(item.lines) === "synced"

  const save = async () => {
    const fixed: LyricLine[] = synced
      ? textToLines(text, item.lines, { realign: true })
      : textToLines(text)
    const kind = lyricsKind(fixed)
    if (kind === null || (synced && kind !== "synced")) {
      setError(
        synced
          ? "Não deu para manter os tempos de todas as linhas. Corrige só as palavras, ou rejeita a sugestão."
          : "A letra ficou vazia ou passa dos limites."
      )
      return
    }
    setBusy(true)
    setError(null)
    try {
      await amendLyrics(item.id, fixed)
      onSaved()
    } catch (e) {
      setError(friendlyError(e, "Não foi possível guardar."))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={`fix-${item.id}`}
        className="text-muted-foreground text-xs"
      >
        {synced
          ? "Corrige as palavras. Os tempos mantêm-se, mesmo juntando ou partindo linhas."
          : "Corrige a letra. Uma linha em branco separa estrofes."}
      </label>
      <textarea
        id={`fix-${item.id}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={14}
        className="border-border bg-background focus-visible:ring-ring w-full resize-y rounded-md border p-3 text-sm leading-relaxed outline-none focus-visible:ring-2"
      />
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || text === linesToText(item.lines)}
          onClick={() => void save()}
        >
          Guardar correção
        </Button>
      </div>
    </div>
  )
}

function LyricsList({ view }: { view: View }) {
  const { songs, currentIndex, play } = usePlayer()
  const { items, error, busyId, decide, refresh } = usePendingList(
    FETCH[view]
  )
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [fixingId, setFixingId] = React.useState<string | null>(null)
  const [confirmingReject, setConfirmingReject] =
    React.useState<PendingLyrics | null>(null)
  const [confirmingDelete, setConfirmingDelete] =
    React.useState<PendingLyrics | null>(null)

  if (!items && !error) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        A carregar letras...
      </p>
    )
  }
  const currentId = currentIndex === null ? undefined : songs[currentIndex]?.id
  const titleOf = (songId: string | undefined) =>
    songs.find((song) => song.id === songId)?.title
  return (
    <>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {items?.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          {EMPTY[view]}
        </p>
      ) : null}
      <ul
        aria-label={VIEWS.find((option) => option.value === view)?.text}
        className="flex flex-col gap-4"
      >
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
                  {[
                    item.author,
                    synced ? "Sincronizada" : "Só texto",
                    new Date(item.createdAt).toLocaleDateString("pt-PT"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {item.replaces && view !== "published" ? (
                  <p className="text-muted-foreground mt-1 text-xs">
                    Esta música já tem letra publicada: aprovar substitui-a.
                  </p>
                ) : null}
              </div>
              {fixingId === item.id ? (
                <LyricsFix
                  item={item}
                  onCancel={() => setFixingId(null)}
                  onSaved={() => {
                    // Shown again, fixed, for a look before approving.
                    setFixingId(null)
                    setOpenId(item.id)
                    refresh()
                  }}
                />
              ) : openId === item.id ? (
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
              <div
                className="flex flex-wrap justify-end gap-2"
                hidden={fixingId === item.id}
              >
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
                {view === "published" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    disabled={busyId === item.id}
                    onClick={() => setConfirmingDelete(item)}
                  >
                    <Trash2 className="size-4" />
                    Apagar
                  </Button>
                ) : view === "rejected" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === item.id}
                    onClick={() =>
                      void decide(item.id, () => restoreLyrics(item.id))
                    }
                  >
                    <RotateCcw className="size-4" />
                    Repor
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busyId === item.id}
                      onClick={() => setFixingId(item.id)}
                    >
                      <Pencil className="size-4" />
                      Corrigir
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === item.id}
                      onClick={() => setConfirmingReject(item)}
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
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={confirmingReject !== null}
        title="Rejeitar letra"
        description="A sugestão sai da lista e não aparece a ninguém. Fica 7 dias em Rejeitadas, onde a podes repor."
        confirmLabel="Rejeitar"
        destructive
        onCancel={() => setConfirmingReject(null)}
        onConfirm={() => {
          const item = confirmingReject
          setConfirmingReject(null)
          if (item) void decide(item.id, () => rejectLyrics(item.id))
        }}
      />
      <ConfirmDialog
        open={confirmingDelete !== null}
        title="Apagar letra"
        description={`A letra de "${
          titleOf(confirmingDelete?.songId) ?? "esta música"
        }" deixa de aparecer a todos. Não dá para desfazer.`}
        confirmLabel="Apagar"
        destructive
        onCancel={() => setConfirmingDelete(null)}
        onConfirm={() => {
          const item = confirmingDelete
          setConfirmingDelete(null)
          if (item)
            void decide(item.id, () => deleteApprovedLyrics(item.songId))
        }}
      />
    </>
  )
}
