import * as React from "react"
import { ExternalLink, Music2, RefreshCw, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { KaraokeView } from "@/components/player/karaoke-view"
import { LyricsEditor } from "@/components/player/lyrics-editor"
import { ConfirmDialog } from "@/components/profile/confirm-dialog"
import { useAuth } from "@/hooks/useAuth"
import { useLyrics } from "@/hooks/useLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { useSongLyrics } from "@/hooks/useSongLyrics"
import { useTrackMetadata } from "@/hooks/useTrackMetadata"
import {
  getLyricsLinkFor,
  lyricsLastUpdatedAt,
  refreshLyrics,
} from "@/lib/lyrics"
import { fingerprint, loadDraft } from "@/lib/lyrics-draft"
import { displayTitle } from "@/lib/song-display"
import {
  deleteApprovedLyrics,
  forgetApprovedLyrics,
  hasPendingLyrics,
} from "@/lib/song-lyrics"
import {
  linesToText,
  lyricsKind,
  textToLines,
  type LyricLine,
} from "@/lib/synced-lyrics"

interface LyricsPanelProps {
  onClose?: () => void
  className?: string
  /**
   * `sheet` (default): mobile / fullscreen-player layout — small text,
   * left-aligned. `inline`: desktop center-column overlay — much larger
   * text, centered horizontally with a comfortable reading column.
   */
  variant?: "sheet" | "inline"
}

function formatRelative(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000)
  if (seconds < 60) return "agora mesmo"
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60)
    return `há ${m} min`
  }
  if (seconds < 86400) {
    const h = Math.floor(seconds / 3600)
    return `há ${h} h`
  }
  const d = Math.floor(seconds / 86400)
  return `há ${d} d${d === 1 ? "ia" : "ias"}`
}

/**
 * Bottom-sheet panel showing the lyrics for the currently playing
 * song. Mirrors the QueuePanel layout — same drag-handle hint,
 * same scroll behaviour.
 *
 * An approved version (lib/song-lyrics.ts) comes first: synced ones show as
 * karaoke. Otherwise lyrics come from the cached /api/lyrics map (see
 * lib/lyrics.ts). The map auto-refreshes every 24 h; the user can also force an
 * immediate refresh from the header. When the song has no entry in
 * the cache we display an "indisponível" state and trigger a
 * background refetch in case it's a newly added song.
 *
 * Signed in, the footer offers to add lyrics or suggest a synchronisation
 * (lyrics-editor.tsx); admins edit and delete the approved version.
 */
export function LyricsPanel({
  onClose,
  className,
  variant = "sheet",
}: LyricsPanelProps) {
  const inline = variant === "inline"
  const { songs, currentIndex } = usePlayer()
  const song = currentIndex !== null ? songs[currentIndex] : undefined
  const meta = useTrackMetadata(song?.id, Boolean(song), song?.modifiedTime)
  const title = song ? displayTitle(song, meta) : null
  const lyrics = useLyrics(title ?? undefined)
  const approved = useSongLyrics(song?.id)
  const synced = approved && lyricsKind(approved) === "synced" ? approved : null
  const text = approved ? linesToText(approved) : lyrics
  const { user, profile } = useAuth()
  const isAdmin = Boolean(profile?.is_admin)
  // Kept apart from the current song: the editor stays on its own song when
  // playback moves on.
  const [editing, setEditing] = React.useState<{
    songId: string
    title: string
    initialLines: LyricLine[]
    base: string
    canSendTextOnly: boolean
  } | null>(null)
  const [signInOpen, setSignInOpen] = React.useState(false)
  // The song the dialog was opened for: playback may move on while it is open.
  const [confirmingDelete, setConfirmingDelete] = React.useState<string | null>(
    null
  )
  const [deleteError, setDeleteError] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState<string | null>(null)

  const songId = song?.id
  const userId = user?.id
  React.useEffect(() => {
    if (!songId || !userId) return
    let cancelled = false
    void hasPendingLyrics(songId, userId).then((found) => {
      if (!cancelled && found) setPending(`${userId}:${songId}`)
    })
    return () => {
      cancelled = true
    }
  }, [songId, userId])

  const openEditor = () => {
    if (!song || !title) return
    setDeleteError(null)
    setEditing({
      songId: song.id,
      title,
      initialLines: approved ?? textToLines(lyrics ?? ""),
      base: fingerprint(approved ?? null),
      // Others only add text where there is none at all.
      canSendTextOnly: isAdmin ? !synced : !approved && !lyrics,
    })
  }

  // `approved` is undefined while loading or without the database: then
  // nothing is offered.
  let actions: React.ReactNode = null
  if (song && approved !== undefined) {
    const hasDraft = loadDraft(song.id) !== null
    if (isAdmin && approved) {
      actions = (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openEditor}
          >
            {hasDraft ? "Continuar rascunho" : "Editar"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => setConfirmingDelete(song.id)}
          >
            Apagar
          </Button>
        </>
      )
    } else if (!synced && !user) {
      actions = (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSignInOpen(true)}
        >
          Inicia sessão para sugerir
        </Button>
      )
    } else if (!synced) {
      actions = (
        <>
          {pending === `${userId}:${song.id}` ? (
            <p className="text-muted-foreground text-xs">
              A tua sugestão está à espera de aprovação
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openEditor}
          >
            {hasDraft
              ? "Continuar rascunho"
              : text
                ? "Sugerir sincronização"
                : "Adicionar letra"}
          </Button>
        </>
      )
    }
  }
  const [refreshing, setRefreshing] = React.useState(false)
  const [updatedAt, setUpdatedAt] = React.useState(() => lyricsLastUpdatedAt())

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true)
    forgetApprovedLyrics()
    const next = await refreshLyrics()
    setUpdatedAt(next?.fetchedAt ?? null)
    setRefreshing(false)
  }, [])

  return (
    <div
      className={cn(
        "bg-background text-foreground flex h-full flex-col overflow-hidden",
        className
      )}
    >
      <header className="border-border flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex min-w-0 flex-col">
          <h2 className="text-foreground truncate text-base font-semibold tracking-tight">
            Letra
          </h2>
          {editing || title ? (
            <p className="text-muted-foreground truncate text-xs">
              {editing?.title ?? title}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {!editing && title && lyrics ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              asChild
              className="text-muted-foreground hover:text-foreground gap-1.5"
              title="Abrir o Cancioneiro nesta música (com acordes)"
            >
              <a
                href={getLyricsLinkFor(title)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="size-3.5" />
                Ver acordes
              </a>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleRefresh}
            disabled={refreshing}
            aria-label="Atualizar letras"
            title={
              updatedAt
                ? `Última atualização ${formatRelative(updatedAt)}`
                : "Atualizar letras"
            }
          >
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
          </Button>
          {onClose ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Fechar letra"
              onClick={onClose}
            >
              <X />
            </Button>
          ) : null}
        </div>
      </header>

      {editing ? (
        <LyricsEditor
          key={editing.songId}
          songId={editing.songId}
          initialLines={editing.initialLines}
          base={editing.base}
          canSendTextOnly={editing.canSendTextOnly}
          isAdmin={isAdmin}
          onClose={() => setEditing(null)}
          onSent={() => {
            if (!isAdmin) setPending(`${userId}:${editing.songId}`)
            setEditing(null)
          }}
        />
      ) : (
        <div
          className={cn(
            "min-h-0 flex-1",
            // The karaoke view scrolls (and pads) itself.
            !synced && ["overflow-y-auto", inline ? "px-6 py-10" : "px-5 py-4"]
          )}
        >
          {synced ? (
            <KaraokeView
              // A new song starts at the top.
              key={song?.id}
              lines={synced}
              active
              variant={variant}
            />
          ) : text ? (
            <pre
              className={cn(
                "text-foreground whitespace-pre-wrap font-sans",
                inline
                  ? "mx-auto max-w-5xl text-center text-base leading-relaxed lg:columns-2 lg:gap-12 lg:text-lg [&>*]:break-inside-avoid"
                  : "text-sm leading-relaxed"
              )}
            >
              {text}
            </pre>
          ) : (
            <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 py-10 text-center text-sm">
              <Music2 className="size-8 opacity-40" />
              <p>Letra indisponível para esta música.</p>
              <p className="text-xs opacity-80">
                {song
                  ? "Se foi adicionada recentemente ao Cancioneiro, atualiza."
                  : "Toca uma música para veres a letra."}
              </p>
            </div>
          )}
        </div>
      )}

      {!editing && actions ? (
        <footer className="border-border flex flex-wrap items-center justify-end gap-2 border-t px-4 py-2">
          {deleteError ? (
            <p role="alert" className="text-destructive text-xs">
              {deleteError}
            </p>
          ) : null}
          {actions}
        </footer>
      ) : null}

      <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
      <ConfirmDialog
        open={confirmingDelete !== null}
        title="Apagar letra"
        description="Apagar a letra desta música? Deixa de aparecer para toda a gente."
        confirmLabel="Apagar"
        destructive
        onCancel={() => setConfirmingDelete(null)}
        onConfirm={() => {
          const id = confirmingDelete
          setConfirmingDelete(null)
          if (!id) return
          setDeleteError(null)
          void deleteApprovedLyrics(id).catch((e: Error) =>
            setDeleteError(e.message)
          )
        }}
      />
    </div>
  )
}
