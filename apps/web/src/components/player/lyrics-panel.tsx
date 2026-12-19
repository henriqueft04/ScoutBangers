import * as React from "react"
import {
  ChevronDown,
  ExternalLink,
  Music2,
  Pause,
  Play,
  RefreshCw,
  X,
} from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { useArtworkTint } from "@/hooks/useArtworkTint"
import { useChords, useLyrics } from "@/hooks/useLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { useTrackMetadata } from "@/hooks/useTrackMetadata"
import {
  getLyricsLinkFor,
  lyricsLastUpdatedAt,
  parseChordLine,
  refreshLyrics,
} from "@/lib/lyrics"
import { displayArtist, displayTitle } from "@/lib/song-display"

import { lyricsSurfaceStyle } from "./lyrics-surface"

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

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-sans text-[0.62em] font-semibold tracking-[0.08em] text-white/65 uppercase">
      {children}
    </span>
  )
}

const CHORDS_KEY = "scoutbangers:lyrics-chords"
/**
 * Chord colour: a soft gold that reads on every lyrics surface (the
 * cover's tint or maroon, always dark enough for white text) and sits
 * with the warm brand, instead of the Doc's cyan.
 */
const CHORD_INK = "#f6cf7e"

function readChordsPref(): boolean {
  try {
    return localStorage.getItem(CHORDS_KEY) === "1"
  } catch {
    return false
  }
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
                {parseChordLine(section ? section.rest.trimStart() : line).map((part, k) =>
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
 * Full lyrics for the current song, in the same style as the card under
 * the fullscreen player's controls: the cover's colour behind large bold
 * white type.
 *
 * Lyrics come from the cached /api/lyrics map (see lib/lyrics.ts), which
 * refreshes every 24 h; the header's refresh button forces it now. A
 * song with no entry shows an "indisponível" state.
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
  const lyrics = useLyrics(title ?? undefined)
  const chordText = useChords(title ?? undefined)
  const [chordsOn, setChordsOn] = React.useState(readChordsPref)
  const showChords = chordsOn && Boolean(chordText)
  const toggleChords = () => {
    const next = !chordsOn
    setChordsOn(next)
    try {
      localStorage.setItem(CHORDS_KEY, next ? "1" : "0")
    } catch {
      /* private mode: lasts this session */
    }
  }
  const stanzas = React.useMemo(
    () => (lyrics ? lyrics.trim().split(/\n\s*\n/) : []),
    [lyrics]
  )
  const tint = useArtworkTint(meta?.thumbUrl ?? meta?.pictureUrl)
  const [refreshing, setRefreshing] = React.useState(false)
  const [updatedAt, setUpdatedAt] = React.useState(() => lyricsLastUpdatedAt())

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true)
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
            className={SURFACE_BUTTON}
          >
            {/* Sheet slides down to close; the desktop panel just goes away. */}
            {inline ? <X /> : <ChevronDown />}
          </Button>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-sm font-semibold">{title ?? "Letra"}</h2>
          {artist ? (
            <p className="truncate text-xs text-white/70">{artist}</p>
          ) : null}
        </div>
        {chordText ? (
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
        {title && lyrics ? (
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

      <div
        className={cn(
          "flex-1 overflow-y-auto overscroll-contain",
          inline ? "px-6 py-8 md:px-10" : "px-6 pt-4 pb-12"
        )}
      >
        {showChords && chordText ? (
          <ChordSheet text={chordText} inline={inline} />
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
    </div>
  )
}
