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
import { useLyrics } from "@/hooks/useLyrics"
import { usePlayer } from "@/hooks/usePlayer"
import { useTrackMetadata } from "@/hooks/useTrackMetadata"
import {
  getLyricsLinkFor,
  lyricsLastUpdatedAt,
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
        {title && lyrics ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            asChild
            className={cn("gap-1.5", SURFACE_BUTTON)}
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
          aria-label={
            updatedAt
              ? `Atualizar letras (última vez ${formatRelative(updatedAt)})`
              : "Atualizar letras"
          }
          title={
            updatedAt
              ? `Última atualização ${formatRelative(updatedAt)}`
              : "Atualizar letras"
          }
          className={SURFACE_BUTTON}
        >
          <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
        </Button>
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
        {lyrics ? (
          // Phones: one column, shrunk to its longest line and centred.
          // From md up: as many ~24rem columns as fit, so a whole song
          // shows at once; stanzas never split across columns.
          <div className="mx-auto w-fit max-w-xl text-left text-[1.6rem] leading-tight font-bold tracking-tight md:w-full md:max-w-6xl md:columns-[24rem] md:gap-x-12 md:text-2xl">
            {stanzas.map((stanza, i) => (
              <p
                key={i}
                className="mb-[1em] break-inside-avoid whitespace-pre-line"
              >
                {stanza}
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
          </div>
        )}
      </div>
    </div>
  )
}
