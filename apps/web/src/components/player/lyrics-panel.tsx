import * as React from "react"
import {
  ChevronDown,
  ExternalLink,
  Music2,
  Pause,
  Play,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import {
  CHORD_INK,
  ChordedLyrics,
} from "@/components/player/chorded-lyrics"
import { ChordSheetEditor } from "@/components/player/chord-sheet-editor"
import { KaraokeView } from "@/components/player/karaoke-view"
import { LyricsEditor } from "@/components/player/lyrics-editor"
import { ConfirmDialog } from "@/components/profile/confirm-dialog"
import { useArtworkTint } from "@/hooks/useArtworkTint"
import { useAuth } from "@/hooks/useAuth"
import { useAutoLyrics } from "@/hooks/useAutoLyrics"
import { useChords, useLyrics } from "@/hooks/useLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { useSongChords } from "@/hooks/useSongChords"
import { useSongLyrics } from "@/hooks/useSongLyrics"
import { useTrackMetadata } from "@/hooks/useTrackMetadata"
import {
  getLyricsLinkFor,
  lyricsLastUpdatedAt,
  parseChordLine,
  refreshLyrics,
  readChordsPreference,
  writeChordsPreference,
} from "@/lib/lyrics"
import { loadChordDraft } from "@/lib/chord-draft"
import { visibleChords, type ChordEntry } from "@/lib/chord-sheet"
import { fetchAutoLyrics } from "@/lib/auto-lyrics"
import { fingerprint, loadDraft } from "@/lib/lyrics-draft"
import { forgetApprovedChords, hasPendingChords } from "@/lib/song-chords"
import { displayArtist, displayTitle } from "@/lib/song-display"
import {
  deleteApprovedLyrics,
  forgetApprovedLyrics,
  hasPendingLyrics,
} from "@/lib/song-lyrics"
import {
  clearMarks,
  linesToText,
  lyricsKind,
  realignMarks,
  textToLines,
  type LyricLine,
} from "@/lib/synced-lyrics"

import { InstrumentalSwitch } from "./instrumental-button"
import { lyricsSurfaceStyle } from "./lyrics-surface"
import { friendlyError } from "@/lib/api-error"

interface LyricsPanelProps {
  onClose?: () => void
  className?: string
  /**
   * `sheet` (default): over the fullscreen player on phones.
   * `inline`: the desktop centre column (no safe-area padding, X to close).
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
 * "Intro:", "Pré-Refrão:", "Capo:"… The Cancioneiro marks sections with a
 * short label line; set apart from the sung words so it isn't read as one.
 * Returns the label (without the colon) and what follows it on the line.
 */
const SECTION_LABEL_RE =
  /^(\s*)((?:pré[- ]?)?(?:intro|refrão|capo|bridge|ponte|instrumental|outro|final|solo|coro|verso|estrofe(?: final)?|interlúdio)(?: \d)?)\s*:(.*)$/i

/** After a label only chords or tab may follow: "Intro: Am - C - G",
 *  "Capo: 4º", "intro: 9-11-12". */
const LABEL_TAIL_TOKEN_RE =
  /^(?:[A-G][#b]?(?:m|maj|min|sus|aug|dim)?\d{0,2}(?:sus[24]|add\d{1,2})?(?:\/[A-G][#b]?)?|(?:Do|Ré|Re|Mi|Fá|Fa|Sol|Lá|La|Si)[#b]?(?:m|-)?\d{0,2}|[\d\-–]+º?|[-–(),x×|/]+)$/

function splitSectionLabel(
  line: string
): { indent: string; label: string; rest: string } | null {
  const m = SECTION_LABEL_RE.exec(line)
  if (!m) return null
  const rest = m[3] ?? ""
  const words = rest
    .replace(/\uE000[0-9a-f]{6}[^\uE001]*\uE001/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.every((w) => LABEL_TAIL_TOKEN_RE.test(w))) return null
  return { indent: m[1] ?? "", label: m[2]!, rest }
}

/**
 * The Cancioneiro text as a starting point for typed or synced lyrics:
 * section labels ("Refrão:", "Capo: 4º") aren't sung, so they don't become
 * lines to time.
 */
function cancioneiroToLines(text: string): LyricLine[] {
  return textToLines(
    text
      .split("\n")
      .filter((line) => !splitSectionLabel(line))
      .join("\n")
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-sans text-[0.62em] font-semibold tracking-[0.08em] text-white/65 uppercase">
      {children}
    </span>
  )
}

/**
 * Lyrics with chords, laid out like the Cancioneiro: each chord line
 * over its lyric line, spacing kept exactly so chords stay over their
 * syllables, chords in gold so they separate from the words at a glance. Lines never wrap, since a wrapped line would move
 * its chords; a line too wide for the screen scrolls sideways instead.
 */
function ChordSheet({ text, inline }: { text: string; inline: boolean }) {
  const stanzas = React.useMemo(() => text.split(/\n\s*\n/), [text])
  return (
    <div className="overflow-x-auto overscroll-x-contain">
      <div
        className={cn(
          "mx-auto w-max text-left text-[15px] leading-snug font-medium md:text-base",
          inline && "lg:w-full lg:max-w-6xl lg:columns-2 lg:gap-x-16"
        )}
      >
        {stanzas.map((stanza, i) => (
          <div key={i} className="mb-[1.4em] break-inside-avoid">
            {stanza.split("\n").map((line, j) => {
              const section = splitSectionLabel(line)
              return (
                <div key={j} className="min-h-[1lh] whitespace-pre">
                  {section ? (
                    <>
                      {section.indent}
                      <SectionLabel>{section.label}</SectionLabel>{" "}
                    </>
                  ) : null}
                  {parseChordLine(
                    section ? section.rest.trimStart() : line
                  ).map((part, k) =>
                    part.chord ? (
                      <span
                        key={k}
                        className="font-semibold"
                        style={{ color: CHORD_INK }}
                      >
                        {part.text}
                      </span>
                    ) : (
                      <React.Fragment key={k}>{part.text}</React.Fragment>
                    )
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Icon buttons on the coloured surface: white, with a soft dark wash. */
const SURFACE_BUTTON =
  "text-white/85 hover:bg-white/10 hover:text-white focus-visible:ring-white/40"

/**
 * Whether this person has a suggestion waiting on this song, asked again when
 * `again` changes. `mark` sets it right after sending one.
 */
function usePending(
  check: (songId: string, userId: string) => Promise<boolean>,
  songId: string | undefined,
  userId: string | undefined,
  enabled: boolean,
  again: unknown
): [boolean, (songId: string) => void] {
  const [pending, setPending] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!songId || !userId || !enabled) return
    let cancelled = false
    void check(songId, userId).then((found) => {
      if (!cancelled) setPending(found ? `${userId}:${songId}` : null)
    })
    return () => {
      cancelled = true
    }
  }, [check, songId, userId, enabled, again])
  return [
    pending === `${userId}:${songId}`,
    (id) => setPending(`${userId}:${id}`),
  ]
}

/** What a signed-in person can suggest here, or the way to sign in first. */
function SuggestAction({
  signedIn,
  pending,
  pendingText,
  signInLabel,
  label,
  onOpen,
  onSignIn,
}: {
  signedIn: boolean
  pending: boolean
  pendingText: string
  signInLabel: string
  label: string
  onOpen: () => void
  onSignIn: () => void
}) {
  return (
    <>
      {signedIn && pending ? (
        <p className="text-xs text-white/70">{pendingText}</p>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={signedIn ? onOpen : onSignIn}
        className={cn("bg-white/10", SURFACE_BUTTON)}
      >
        {signedIn ? label : signInLabel}
      </Button>
    </>
  )
}

/**
 * Full lyrics for the current song, in the same style as the card under
 * the fullscreen player's controls: the cover's colour behind large bold
 * white type.
 *
 * An approved version (lib/song-lyrics.ts) comes first: synced ones show as
 * karaoke. Otherwise lyrics come from the cached /api/lyrics map (see
 * lib/lyrics.ts), which refreshes every 24 h; the header's refresh button forces it now. A
 * song with no entry shows an "indisponível" state.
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
  const { songs, currentIndex, isPlaying, toggle } = usePlayer()
  const song = currentIndex !== null ? songs[currentIndex] : undefined
  const meta = useTrackMetadata(song?.id, Boolean(song), song?.modifiedTime)
  const title = song ? displayTitle(song, meta) : null
  const artist = song ? displayArtist(song, meta) : null
  const cancioneiro = useLyrics(title ?? undefined)
  const approved = useSongLyrics(song?.id)
  const approvedVersion = fingerprint(approved ?? null)
  const synced = approved && lyricsKind(approved) === "synced" ? approved : null
  // With no words anywhere, what the machine heard shows, under a warning,
  // until someone corrects it. Only once it is known that nothing was approved.
  const draft = useAutoLyrics(
    approved === null && !cancioneiro ? song?.id : undefined
  )
  const lyrics = approved ? linesToText(approved) : cancioneiro
  // The Cancioneiro chords stay on offer when a version was approved here
  // (a synced Cancioneiro song keeps its chord sheet). They carry their own
  // words, so they show as the Cancioneiro's sheet, not over the approved lines.
  const chordText = useChords(title ?? undefined)
  // Chords added by users belong to an approved version; only its lines still
  // matching their text show.
  const chordLayer = useSongChords(approved ? song?.id : undefined)
  const layerChords = React.useMemo(
    () => visibleChords(chordLayer ?? null, approved ?? null),
    [chordLayer, approved]
  )
  const hasChords = Boolean(chordText) || layerChords.size > 0
  const [chordsOn, setChordsOn] = React.useState(readChordsPreference)
  const showChords = chordsOn && hasChords
  // Chords added here belong to the approved lines and win; otherwise the
  // Cancioneiro's sheet, even over karaoke.
  const cancioneiroSheet = showChords && Boolean(chordText) && layerChords.size === 0
  const karaoke = synced && !cancioneiroSheet ? synced : draft
  const toggleChords = () => {
    const next = !chordsOn
    setChordsOn(next)
    writeChordsPreference(next)
  }
  const stanzas = React.useMemo(
    () => (lyrics ? lyrics.trim().split(/\n\s*\n/) : []),
    [lyrics]
  )
  const tint = useArtworkTint(meta?.thumbUrl ?? meta?.pictureUrl)
  const { user, profile } = useAuth()
  const isAdmin = Boolean(profile?.is_admin)
  // Kept apart from the current song: the editor stays on its own song when
  // playback moves on.
  const [editing, setEditing] = React.useState<{
    songId: string
    title: string
    initialLines: LyricLine[]
    /** initialLines is an automatic transcription, to be corrected. */
    automatic: boolean
    base: string
    canSendTextOnly: boolean
  } | null>(null)
  const [editingChords, setEditingChords] = React.useState<{
    songId: string
    title: string
    lines: LyricLine[]
    layer: ChordEntry[] | null
  } | null>(null)
  // Either editor fills the panel: the header and footer controls step aside.
  const busy = Boolean(editing || editingChords)
  const [signInOpen, setSignInOpen] = React.useState(false)
  // The song the dialog was opened for: playback may move on while it is open.
  const [confirmingDelete, setConfirmingDelete] = React.useState<string | null>(
    null
  )
  const [deleteError, setDeleteError] = React.useState<string | null>(null)
  const songId = song?.id
  const userId = user?.id
  // Asked again when the approved version changes: that is when a suggestion gets decided.
  const [pending, markPending] = usePending(
    hasPendingLyrics,
    songId,
    userId,
    true,
    approvedVersion
  )
  // Chords are only offered over an approved lyric: without one there is nothing to ask.
  const [pendingChords, markPendingChords] = usePending(
    hasPendingChords,
    songId,
    userId,
    Boolean(approved),
    chordLayer
  )

  const openEditor = async () => {
    if (!song || !title) return
    setDeleteError(null)
    // A song with no words anywhere starts from what the machine heard, timed,
    // for the person to correct (unless they already have a draft of their own).
    let automatic: LyricLine[] | null = null
    if (!loadDraft(song.id)) {
      if (!approved && !cancioneiro) {
        automatic = await fetchAutoLyrics(song.id)
      } else if (approved && !synced) {
        // Words saved without times, on a song the machine also heard: its
        // times are put on the saved words, so the sync isn't done by hand.
        const heard = await fetchAutoLyrics(song.id)
        automatic = heard ? realignMarks(approved, heard) : null
      }
    }
    setEditing({
      songId: song.id,
      title,
      // Someone re-timing a synced song starts from its words with no marks;
      // an admin editing keeps them to adjust.
      initialLines:
        automatic ??
        (synced && !isAdmin
          ? clearMarks(synced)
          : (approved ?? cancioneiroToLines(cancioneiro ?? ""))),
      automatic: automatic !== null,
      base: fingerprint(approved ?? null),
      // Others only add text where there is none at all.
      canSendTextOnly: isAdmin ? !synced : !approved && !cancioneiro,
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
            variant="ghost"
            size="sm"
            onClick={() => void openEditor()}
            className={cn("bg-white/10", SURFACE_BUTTON)}
          >
            {hasDraft ? "Continuar rascunho" : "Editar"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setConfirmingDelete(song.id)}
            className="text-red-200 hover:bg-white/10 hover:text-red-100 focus-visible:ring-white/40"
          >
            Apagar
          </Button>
        </>
      )
    } else {
      actions = (
        <SuggestAction
          signedIn={Boolean(user)}
          pending={pending}
          pendingText="A tua sugestão está à espera de aprovação"
          signInLabel="Inicia sessão para sugerir"
          label={
            hasDraft
              ? "Continuar rascunho"
              : synced
                ? "Sugerir nova sincronização"
                : lyrics
                  ? "Sugerir sincronização"
                  : draft
                    ? "Corrigir letra"
                    : "Adicionar letra"
          }
          onOpen={() => void openEditor()}
          onSignIn={() => setSignInOpen(true)}
        />
      )
    }
  }

  // Chords go over an approved lyric only. Offered once the current chords
  // have loaded, so the editor never starts blank over an existing layer.
  let chordActions: React.ReactNode = null
  // Not where the Cancioneiro already has chords and none were added here:
  // its sheet is what shows, so a second set would only compete with it.
  if (
    song &&
    title &&
    approved &&
    chordLayer !== undefined &&
    (chordLayer || !chordText)
  ) {
    chordActions = (
      <SuggestAction
        signedIn={Boolean(user)}
        pending={pendingChords}
        pendingText="A tua sugestão de acordes está à espera de aprovação"
        signInLabel="Inicia sessão para sugerir acordes"
        label={
          loadChordDraft(song.id) !== null
            ? "Continuar acordes"
            : chordLayer
              ? "Editar acordes"
              : "Adicionar acordes"
        }
        onOpen={() => {
          setDeleteError(null)
          setEditingChords({
            songId: song.id,
            title,
            lines: approved,
            layer: chordLayer,
          })
        }}
        onSignIn={() => setSignInOpen(true)}
      />
    )
  }
  const [refreshing, setRefreshing] = React.useState(false)
  const [updatedAt, setUpdatedAt] = React.useState(() => lyricsLastUpdatedAt())

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true)
    forgetApprovedLyrics()
    forgetApprovedChords()
    const next = await refreshLyrics()
    setUpdatedAt(next?.fetchedAt ?? null)
    setRefreshing(false)
  }, [])

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden text-white",
        !tint && "bg-primary",
        className
      )}
      style={lyricsSurfaceStyle(tint)}
    >
      <header
        className="flex items-center gap-2 px-3 py-3 md:px-6"
        style={
          inline
            ? undefined
            : { paddingTop: "max(0.75rem, env(safe-area-inset-top))" }
        }
      >
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Fechar letra"
            onClick={onClose}
            data-tour-id="lyrics-close"
            className={SURFACE_BUTTON}
          >
            {/* Sheet slides down to close; the desktop panel just goes away. */}
            {inline ? <X /> : <ChevronDown />}
          </Button>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-sm font-semibold">
            {editing?.title ?? editingChords?.title ?? title ?? "Letra"}
          </h2>
          {artist && !busy ? (
            <p className="truncate text-xs text-white/70">{artist}</p>
          ) : null}
        </div>
        {song && !busy ? (
          <InstrumentalSwitch songId={song.id} />
        ) : null}
        {hasChords && !busy ? (
          <button
            type="button"
            role="switch"
            data-tour-id="lyrics-chords"
            aria-checked={chordsOn}
            onClick={toggleChords}
            className="touch-target relative flex h-8 shrink-0 items-center gap-2 rounded-full bg-white/10 py-1 pr-1.5 pl-3 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:ring-3 focus-visible:ring-white/40 focus-visible:outline-none"
          >
            Acordes
            <span
              aria-hidden
              className={cn(
                "relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200",
                chordsOn ? "bg-white" : "bg-white/25"
              )}
            >
              <span
                className={cn(
                  "size-4 rounded-full shadow-sm transition-transform duration-200 ease-out",
                  chordsOn
                    ? "translate-x-[1.125rem] bg-[#c99a3e]"
                    : "translate-x-0.5 bg-white"
                )}
              />
            </span>
          </button>
        ) : null}
        {title && cancioneiro && !busy ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            asChild
            className={SURFACE_BUTTON}
            title="Abrir no Cancioneiro"
          >
            <a
              href={getLyricsLinkFor(title)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Abrir esta música no Cancioneiro"
            >
              <ExternalLink className="size-4" />
            </a>
          </Button>
        ) : null}
        {/* On phones the sheet covers every control: pausing shouldn't
            mean closing the lyrics first. The desktop panel keeps the
            player bar in view, so it doesn't need one. */}
        {!inline && song ? (
          <Button
            type="button"
            size="icon"
            onClick={toggle}
            aria-label={isPlaying ? "Pausar" : "Reproduzir"}
            className="touch-target rounded-full bg-white text-black hover:bg-white/90"
          >
            {isPlaying ? (
              <Pause className="size-4 fill-current" />
            ) : (
              <Play className="size-4 translate-x-px fill-current" />
            )}
          </Button>
        ) : null}
      </header>

      {editing ? (
        // The editor is made for the app's own colours, not the cover's.
        <div className="bg-background text-foreground flex min-h-0 flex-1 flex-col">
          <LyricsEditor
            key={editing.songId}
            songId={editing.songId}
            initialLines={editing.initialLines}
            automatic={editing.automatic}
            base={editing.base}
            canSendTextOnly={editing.canSendTextOnly}
            isAdmin={isAdmin}
            onClose={() => setEditing(null)}
            onSent={() => {
              if (!isAdmin) markPending(editing.songId)
              setEditing(null)
            }}
          />
        </div>
      ) : editingChords ? (
        <div className="bg-background text-foreground flex min-h-0 flex-1 flex-col">
          <ChordSheetEditor
            key={editingChords.songId}
            songId={editingChords.songId}
            lines={editingChords.lines}
            layer={editingChords.layer}
            isAdmin={isAdmin}
            onClose={() => setEditingChords(null)}
            onSent={() => {
              if (!isAdmin) markPendingChords(editingChords.songId)
              setEditingChords(null)
            }}
          />
        </div>
      ) : (
        <>
        {draft ? (
          <p
            role="note"
            className="mx-3 mb-1 flex items-start gap-2 rounded-lg bg-black/25 px-3 py-2 text-xs leading-snug text-white md:mx-6"
          >
            <TriangleAlert aria-hidden className="mt-px size-4 shrink-0" />
            <span>
              <strong className="font-semibold">Letra por corrigir.</strong>{" "}
              Foi ouvida por um modelo no meu computador e deve ter palavras erradas.
            </span>
          </p>
        ) : null}
        <div
          className={cn(
            "min-h-0 flex-1 overscroll-contain",
            // The karaoke view scrolls (and pads) itself.
            !karaoke && [
              "overflow-y-auto",
              inline ? "px-6 py-8 md:px-10" : "px-6 pt-4 pb-12",
            ]
          )}
        >
          {cancioneiroSheet && chordText ? (
            <ChordSheet text={chordText} inline={inline} />
          ) : karaoke ? (
            <KaraokeView
              // A new song starts at the top.
              key={song?.id}
              lines={karaoke}
              active
              variant={variant}
              chords={showChords ? layerChords : undefined}
            />
          ) : showChords && approved && layerChords.size > 0 ? (
            <ChordedLyrics lines={approved} chords={layerChords} />
          ) : lyrics ? (
            // Phones: one column, shrunk to its longest line and centred.
            // From md up: as many ~24rem columns as fit, so a whole song
            // shows at once; stanzas never split across columns.
            <div className="mx-auto w-fit max-w-xl font-heading text-left text-[1.6rem] leading-tight font-bold tracking-tight md:w-full md:max-w-6xl md:columns-[24rem] md:gap-x-12 md:text-2xl">
              {stanzas.map((stanza, i) => (
                <p
                  key={i}
                  className="mb-[1em] break-inside-avoid whitespace-pre-line"
                >
                  {stanza.split("\n").map((line, j) => {
                    const section = splitSectionLabel(line)
                    return (
                      <React.Fragment key={j}>
                        {j > 0 ? "\n" : null}
                        {section ? (
                          <>
                            <SectionLabel>{section.label}</SectionLabel>
                            {section.rest.trim() ? (
                              <span className="text-[0.62em] font-semibold text-white/65">
                                {" "}
                                {section.rest.trim()}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          line
                        )}
                      </React.Fragment>
                    )
                  })}
                </p>
              ))}
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center text-sm text-white/75">
              <Music2 className="size-8 opacity-60" />
              <p className="font-medium text-white">
                Letra indisponível para esta música.
              </p>
              <p className="text-xs">
                {song
                  ? "Se foi adicionada recentemente ao Cancioneiro, atualiza."
                  : "Toca uma música para veres a letra."}
              </p>
              {song ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  title={
                    updatedAt
                      ? `Última atualização ${formatRelative(updatedAt)}`
                      : undefined
                  }
                  className={cn("mt-2 gap-2", SURFACE_BUTTON)}
                >
                  <RefreshCw
                    className={cn("size-4", refreshing && "animate-spin")}
                  />
                  {refreshing ? "A atualizar…" : "Atualizar letras"}
                </Button>
              ) : null}
            </div>
          )}
        </div>
        </>
      )}

      {!busy && (actions || chordActions) ? (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-white/15 px-4 py-2">
          {deleteError ? (
            <p role="alert" className="text-xs text-red-200">
              {deleteError}
            </p>
          ) : null}
          {actions}
          {chordActions}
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
          void deleteApprovedLyrics(id).catch((e: unknown) =>
            setDeleteError(friendlyError(e, "Não foi possível apagar a letra."))
          )
        }}
      />
    </div>
  )
}
