import * as React from "react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { KaraokeView } from "@/components/player/karaoke-view"
import { ConfirmDialog } from "@/components/profile/confirm-dialog"
import { useConnect } from "@/hooks/useConnect"
import { useJam } from "@/hooks/useJam"
import { usePlayer } from "@/hooks/usePlayer"
import { centerInBox } from "@/lib/center-in-box"
import { formatTime } from "@/lib/format"
import { clearDraft, isStale, loadDraft, saveDraft } from "@/lib/lyrics-draft"
import { saveApprovedLyrics, submitLyrics } from "@/lib/song-lyrics"
import {
  clearMarks,
  isSung,
  linesToText,
  LYRICS_LIMITS,
  lyricsKind,
  markNext,
  markPause,
  nextUnmarkedIndex,
  pauseSpot,
  textToLines,
  unmarkLast,
  type LyricLine,
} from "@/lib/synced-lyrics"
import { friendlyError } from "@/lib/api-error"

/** Where to restart listening so the next line can be marked. */
const resumeAt = (lines: LyricLine[]) =>
  lines.reduce((max, line) => Math.max(max, (line.t ?? 0) - 3), 0)

/**
 * Writes the words of a song and times them to the music, in three steps:
 * text, mark (tap or Space as each line starts) and review. The work is kept
 * on the device until it is sent.
 */
export function LyricsEditor({
  songId,
  initialLines,
  automatic = false,
  base,
  canSendTextOnly,
  isAdmin,
  onClose,
  onSent,
}: {
  songId: string
  /** Used only when there is no draft. */
  initialLines: LyricLine[]
  /** initialLines were heard by speech recognition: timed, words to check. */
  automatic?: boolean
  /** Fingerprint of the approved lyrics `initialLines` came from. */
  base: string
  canSendTextOnly: boolean
  /** Saves directly instead of suggesting. */
  isAdmin: boolean
  /** Keeps the draft. */
  onClose: () => void
  /** The draft is already cleared. */
  onSent: () => void
}) {
  const { songs, currentIndex, isPlaying, play, toggle, seek, getPosition } =
    usePlayer()
  const { outputElsewhere } = useConnect()
  const { status: jam } = useJam()

  const [draft, setDraft] = React.useState(
    () =>
      loadDraft(songId) ?? {
        text: linesToText(initialLines),
        lines: initialLines.length ? initialLines : null,
        base,
        automatic,
      }
  )
  // The draft's own word on it: it may have been started on another visit.
  const fromMachine = Boolean(draft.automatic)
  const [step, setStep] = React.useState<"text" | "mark" | "review">("text")
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [confirmingRestart, setConfirmingRestart] = React.useState(false)
  const listRef = React.useRef<HTMLOListElement>(null)
  const resume = React.useRef(false)
  // Where the latest instrumental added a blank line, so Anular can take it away.
  const pauseAdded = React.useRef<number | undefined>(undefined)

  const lines = draft.lines ?? []
  const next = nextUnmarkedIndex(lines)
  const isThisSong = currentIndex !== null && songs[currentIndex]?.id === songId
  const blocked = outputElsewhere || jam !== "idle"
  const canMark = isThisSong && !blocked
  const canPause = canMark && pauseSpot(lines) !== null

  const keep = (text: string, newLines: LyricLine[] | null) => {
    const updated = {
      text,
      lines: newLines,
      base: draft.base,
      automatic: draft.automatic,
    }
    setDraft(updated)
    saveDraft(songId, updated)
  }
  const keepMarks = (marked: LyricLine[]) => keep(draft.text, marked)

  /** The typed text as lines, or null after saying what is wrong with it. */
  const parse = (): LyricLine[] | null => {
    // A machine's lines get joined and split as they are corrected: their
    // times follow the words instead of being lost.
    const parsed = textToLines(draft.text, draft.lines ?? undefined, {
      realign: fromMachine,
    })
    if (parsed.length === 0) {
      setError("Escreve pelo menos uma linha.")
      return null
    }
    if (lyricsKind(clearMarks(parsed)) === null) {
      setError(
        `Máximo de ${LYRICS_LIMITS.maxLines} linhas, com ${LYRICS_LIMITS.maxLineChars} caracteres cada.`
      )
      return null
    }
    setError(null)
    return parsed
  }

  const send = async (toSend: LyricLine[]) => {
    setBusy(true)
    setError(null)
    try {
      await (isAdmin ? saveApprovedLyrics : submitLyrics)(songId, toSend)
      clearDraft(songId)
      onSent()
    } catch (e) {
      setError(friendlyError(e, "Não foi possível enviar."))
      setBusy(false)
    }
  }

  const startMarking = (from: LyricLine[]) => {
    setStep("mark")
    if (!canMark) return
    seek(resumeAt(from))
    if (!isPlaying) toggle()
  }

  const mark = () => {
    if (canMark && next !== -1) keepMarks(markNext(lines, getPosition()))
  }

  // Singing stops here. It may add a blank line, so the text follows the lines.
  const markInstrumental = () => {
    const spot = pauseSpot(lines)
    const marked = markPause(lines, getPosition())
    if (canMark && marked !== lines) {
      pauseAdded.current = spot?.insert ? spot.index : undefined
      keep(linesToText(marked), marked)
    }
  }

  const restart = () => {
    pauseAdded.current = undefined
    keepMarks(clearMarks(lines))
    if (canMark) seek(0)
  }

  // Back on this song after it had changed: carry on from the last mark.
  React.useEffect(() => {
    if (!isThisSong || !resume.current) return
    resume.current = false
    seek(resumeAt(draft.lines ?? []))
  }, [isThisSong, seek, draft.lines])

  // Space marks. Captured so the app's play/pause shortcut never sees it, and
  // re-bound on every render so it marks the lines as they are now.
  React.useEffect(() => {
    if (step !== "mark" || !canMark || confirmingRestart) return
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return
      // Someone typing elsewhere on the page (friends search) is not marking.
      const target = event.target as HTMLElement
      if (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName)) {
        return
      }
      // keyup too: that is when a focused button would click itself.
      event.preventDefault()
      event.stopPropagation()
      if (event.type === "keydown" && !event.repeat) mark()
    }
    window.addEventListener("keydown", onKey, { capture: true })
    window.addEventListener("keyup", onKey, { capture: true })
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true })
      window.removeEventListener("keyup", onKey, { capture: true })
    }
  })

  React.useEffect(() => {
    const list = listRef.current
    const item = list?.querySelector('[data-next="true"]')
    if (list && item) centerInBox(list, item)
  }, [next, step])

  const notice = blocked
    ? "Só dá para sincronizar no dispositivo que está a tocar, fora de um Jam."
    : !isThisSong
      ? "A música mudou. O rascunho está guardado."
      : null
  const warning = notice ? (
    <div className="border-border bg-muted flex flex-col items-start gap-2 border-b px-4 py-3 text-sm">
      <p role="status">{notice}</p>
      {!blocked && songs.some((song) => song.id === songId) ? (
        <Button
          type="button"
          size="sm"
          onClick={() => {
            resume.current = true
            play(songs.findIndex((song) => song.id === songId))
          }}
        >
          Voltar a esta música
        </Button>
      ) : null}
    </div>
  ) : null

  // Starting again from the lyric as it is now.
  const discard = () => {
    clearDraft(songId)
    setDraft({
      text: linesToText(initialLines),
      lines: initialLines.length ? initialLines : null,
      base,
      automatic,
    })
    setStep("text")
  }
  const staleNotice = isStale(draft, base) ? (
    <div className="border-border bg-muted flex flex-col items-start gap-2 border-b px-4 py-3 text-sm">
      <p role="status">A letra mudou desde que começaste este rascunho.</p>
      <Button type="button" size="sm" onClick={discard}>
        Descartar rascunho
      </Button>
    </div>
  ) : null

  const automaticNotice = fromMachine ? (
      <p
        role="status"
        className="border-border bg-muted border-b px-4 py-3 text-sm"
      >
        Rascunho automático: a letra foi ouvida por um modelo corrido no meu computador e já vem
        sincronizada, mas deve ter palavras erradas. Corrige-as, junta ou parte
        linhas à vontade: os tempos acompanham as palavras.
      </p>
    ) : null

  const errorText = error ? (
    <p role="alert" className="text-destructive text-sm">
      {error}
    </p>
  ) : null
  const footer =
    "border-border flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3"

  if (step === "text") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {staleNotice}
        {automaticNotice}
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3">
          <label
            htmlFor="lyrics-text"
            className="text-muted-foreground text-xs"
          >
            Uma linha por frase cantada. Repete o refrão as vezes que for
            cantado. Uma linha em branco separa estrofes.
          </label>
          <textarea
            id="lyrics-text"
            value={draft.text}
            onChange={(event) => keep(event.target.value, draft.lines)}
            className="border-border bg-background focus-visible:ring-ring min-h-0 w-full flex-1 resize-none rounded-md border p-3 text-base leading-relaxed outline-none focus-visible:ring-2"
          />
          {errorText}
        </div>
        <div className={footer}>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          {canSendTextOnly ? (
            <Button
              type="button"
              variant={fromMachine ? "default" : "outline"}
              disabled={busy}
              onClick={() => {
                const parsed = parse()
                if (!parsed) return
                // A machine's draft is sent with its times: "only the
                // words" here would throw the sync away without saying so.
                // The times go only if every line still has one.
                void send(
                  fromMachine && lyricsKind(parsed) === "synced"
                    ? parsed
                    : clearMarks(parsed)
                )
              }}
            >
              {fromMachine
                ? isAdmin
                  ? "Guardar"
                  : "Enviar"
                : isAdmin
                  ? "Guardar só a letra"
                  : "Enviar só a letra"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant={fromMachine ? "outline" : "default"}
            onClick={() => {
              const parsed = parse()
              if (!parsed) return
              // Not saved: nothing to lose until the first mark.
              pauseAdded.current = undefined
              setDraft({ ...draft, text: linesToText(parsed), lines: parsed })
              startMarking(parsed)
            }}
          >
            {fromMachine ? "Ajustar tempos" : "Sincronizar"}
          </Button>
        </div>
      </div>
    )
  }

  if (step === "review") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {warning}
        {staleNotice}
        <div className="min-h-0 flex-1">
          <KaraokeView lines={lines} active={canMark} />
        </div>
        <div className={footer}>
          {errorText}
          <Button
            type="button"
            variant="ghost"
            onClick={() => startMarking(lines)}
          >
            Voltar a marcar
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void send(lines)}
          >
            {isAdmin ? "Guardar" : "Enviar"}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {warning}
      {staleNotice}
      <ol
        ref={listRef}
        aria-label="Linhas"
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
      >
        {lines.map((line, i) =>
          isSung(line) ? (
            <li
              key={i}
              data-next={i === next}
              className={cn(
                "flex gap-3 rounded-md px-2 py-1.5",
                i === next
                  ? "bg-muted text-foreground font-semibold"
                  : "text-muted-foreground"
              )}
            >
              <span className="w-10 shrink-0 text-right text-xs leading-6 tabular-nums">
                {line.t === null ? "" : formatTime(line.t)}
              </span>
              <span className="min-w-0 break-words">{line.text}</span>
            </li>
          ) : line.t !== null ? (
            <li
              key={i}
              className="text-muted-foreground flex gap-3 rounded-md px-2 py-1.5"
            >
              <span className="w-10 shrink-0 text-right text-xs leading-6 tabular-nums">
                {formatTime(line.t)}
              </span>
              <span className="min-w-0">♪ Instrumental</span>
            </li>
          ) : (
            <li key={i} aria-hidden className="h-4" />
          )
        )}
      </ol>
      <div className="border-border flex flex-col gap-2 border-t px-4 py-3">
        <Button
          type="button"
          size="lg"
          className="h-14 w-full touch-manipulation text-base"
          disabled={!canMark || next === -1}
          onClick={mark}
        >
          Marcar
        </Button>
        <p className="text-muted-foreground line-clamp-2 text-center text-xs">
          {next === -1 ? (
            "Todas as linhas estão marcadas. Carrega em Rever."
          ) : (
            <>
              Carrega quando começar a cantar: «{lines[next].text}»
              <span className="hidden lg:inline"> (ou Espaço)</span>
            </>
          )}
        </p>
        {canPause ? (
          <p className="text-muted-foreground text-center text-xs">
            Instrumental: carrega quando a voz parar.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mr-auto"
            disabled={!canPause}
            onClick={markInstrumental}
          >
            Instrumental
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              const undone = unmarkLast(lines, pauseAdded.current)
              if (undone.seekTo === null) return
              if (undone.lines.length === lines.length) {
                keepMarks(undone.lines)
              } else {
                // The blank line went too: the text follows.
                pauseAdded.current = undefined
                keep(linesToText(undone.lines), undone.lines)
              }
              if (canMark) seek(undone.seekTo)
            }}
          >
            Anular
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              lines.some((line) => line.t !== null)
                ? setConfirmingRestart(true)
                : restart()
            }
          >
            Recomeçar
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep("text")}
          >
            Editar texto
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={next !== -1}
            onClick={() => {
              setStep("review")
              if (!canMark) return
              seek(0)
              if (!isPlaying) toggle()
            }}
          >
            Rever
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmingRestart}
        title="Recomeçar"
        description="Apaga todas as marcas e volta ao início da música."
        confirmLabel="Apagar marcas"
        destructive
        onCancel={() => setConfirmingRestart(false)}
        onConfirm={() => {
          setConfirmingRestart(false)
          restart()
        }}
      />
    </div>
  )
}
