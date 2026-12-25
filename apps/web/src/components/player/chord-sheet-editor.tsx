import * as React from "react"

import { Button } from "@workspace/ui/components/button"

import { ChordPreview } from "@/components/player/chorded-lyrics"
import { ConfirmDialog } from "@/components/profile/confirm-dialog"
import {
  chordsValid,
  layerToSheet,
  parseSheet,
  type ChordEntry,
} from "@/lib/chord-sheet"
import {
  clearChordDraft,
  loadChordDraft,
  saveChordDraft,
} from "@/lib/chord-draft"
import {
  deleteApprovedChords,
  saveApprovedChords,
  submitChords,
} from "@/lib/song-chords"
import type { LyricLine } from "@/lib/synced-lyrics"
import { friendlyError } from "@/lib/api-error"

const SKIPPED_REASON = {
  "no-lyric": "Só acordes, sem letra por baixo",
  "no-match": "Não bate com a letra aprovada",
} as const

/**
 * "Colar acordes": a chord sheet (chords on the line above the words) pasted or
 * typed over the approved lyric. What it turns into shows live under the box,
 * with the lines it could not place. Kept on the device until it is sent.
 */
export function ChordSheetEditor({
  songId,
  lines,
  layer,
  isAdmin,
  onClose,
  onSent,
  onSave,
  saveLabel,
}: {
  songId: string
  /** The approved lyric. */
  lines: LyricLine[]
  /** The approved chords, used only when there is no draft. */
  layer: ChordEntry[] | null
  /** Saves directly instead of suggesting. */
  isAdmin: boolean
  /** Keeps the draft. */
  onClose: () => void
  /** The draft is already cleared. */
  onSent: () => void
  /**
   * Saves the chords here instead (an admin correcting a suggestion). Then
   * nothing is kept on the device and there is no deleting.
   */
  onSave?: (layer: ChordEntry[]) => Promise<void>
  saveLabel?: string
}) {
  const drafts = !onSave
  // A draft written against an older lyric still loads: its changed lines show as not matching.
  const [sheet, setSheet] = React.useState(
    () => (drafts ? loadChordDraft(songId) : null) ?? layerToSheet(layer, lines)
  )
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [confirmingDelete, setConfirmingDelete] = React.useState(false)
  const [confirmingRestart, setConfirmingRestart] = React.useState(false)

  const parsed = React.useMemo(() => parseSheet(sheet, lines), [sheet, lines])
  const marksByLine = React.useMemo(
    () => new Map(parsed.layer.map((e) => [e.line, e.marks])),
    [parsed]
  )
  const hasChords = parsed.layer.length > 0
  // parseSheet does not truncate: the limits are checked here, not left to the database.
  const valid = hasChords && chordsValid(parsed.layer)

  const keep = (next: string) => {
    setSheet(next)
    if (drafts) saveChordDraft(songId, next)
  }

  const send = async () => {
    if (!valid) return
    setBusy(true)
    setError(null)
    try {
      if (onSave) await onSave(parsed.layer)
      else {
        await (isAdmin ? saveApprovedChords : submitChords)(songId, parsed.layer)
        clearChordDraft(songId)
      }
      onSent()
    } catch (e) {
      setError(friendlyError(e, "Não foi possível enviar."))
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await deleteApprovedChords(songId)
      clearChordDraft(songId)
      onClose()
    } catch (e) {
      setError(friendlyError(e, "Não foi possível apagar."))
      setBusy(false)
    }
  }

  const blank = layerToSheet(null, lines)
  const restart = () =>
    sheet === blank ? keep(blank) : setConfirmingRestart(true)

  const count = parsed.layer.length
  const out = parsed.skipped.length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        <label htmlFor="chord-sheet" className="text-muted-foreground text-xs">
          Cola os acordes aqui: os acordes na linha por cima das palavras, ou
          entre parênteses retos dentro da frase, como em [Am].
        </label>
        <textarea
          id="chord-sheet"
          value={sheet}
          onChange={(event) => keep(event.target.value)}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          rows={12}
          className="border-border bg-background focus-visible:ring-ring w-full shrink-0 resize-y overflow-x-auto rounded-md border p-3 font-mono text-sm leading-relaxed whitespace-pre outline-none focus-visible:ring-2"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm">
            {count} {count === 1 ? "linha" : "linhas"} com acordes
            {out > 0 ? ` · ${out} de fora` : ""}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={restart}
          >
            Começar de novo só com a letra
          </Button>
        </div>
        {hasChords && !valid ? (
          <p role="alert" className="text-destructive text-sm">
            Há demasiados acordes numa linha ou na música.
          </p>
        ) : null}
        {out > 0 ? (
          <ul aria-label="Linhas de fora" className="flex flex-col gap-1.5">
            {parsed.skipped.map((line, i) => (
              <li
                key={i}
                className="border-border bg-muted rounded-md border px-3 py-2 text-xs"
              >
                <p className="text-muted-foreground">
                  {SKIPPED_REASON[line.reason]}
                </p>
                <p className="overflow-x-auto font-mono whitespace-pre">
                  {line.text}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        <h3 className="text-sm font-semibold">Assim vai aparecer</h3>
        {/* The lyrics surface, so the chords show in the colour listeners see. */}
        <div className="bg-primary rounded-md px-4 py-3 text-lg leading-[2.2] font-bold text-white">
          <ChordPreview lines={lines} marks={marksByLine} />
        </div>
      </div>
      <div className="border-border flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
        {error ? (
          <p role="alert" className="text-destructive mr-auto text-sm">
            {error}
          </p>
        ) : null}
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        {isAdmin && layer && drafts ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            className="text-destructive"
            onClick={() => setConfirmingDelete(true)}
          >
            Apagar acordes
          </Button>
        ) : null}
        <Button
          type="button"
          disabled={busy || !valid}
          onClick={() => void send()}
        >
          {saveLabel ?? (isAdmin ? "Guardar" : "Enviar para aprovação")}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmingDelete}
        title="Apagar acordes"
        description="Apagar os acordes desta música? Deixam de aparecer para toda a gente."
        confirmLabel="Apagar"
        destructive
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={() => {
          setConfirmingDelete(false)
          void remove()
        }}
      />
      <ConfirmDialog
        open={confirmingRestart}
        title="Começar de novo"
        description="Isto apaga os acordes que estão na caixa. Continuar?"
        confirmLabel="Começar de novo"
        destructive
        onCancel={() => setConfirmingRestart(false)}
        onConfirm={() => {
          setConfirmingRestart(false)
          keep(blank)
        }}
      />
    </div>
  )
}
