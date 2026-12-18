import * as React from "react"
import { HardDrive, Trash2, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"

import { formatBytes } from "@/lib/format"
import type { Song } from "@/lib/types"
import { ModalSheet } from "@/components/common/modal-sheet"

interface DownloadedSongsModalProps {
  open: boolean
  onClose: () => void
  cachedIds: Set<string>
  songs: Song[]
  onEvict?: (songId: string) => Promise<void>
}

/**
 * Lists every song currently stored in the offline audio cache.
 * Click outside / X / Escape to close. Includes a footer note
 * explaining that the data lives in the browser's storage rather
 * than a regular file-system folder — there's no path the user can
 * navigate to outside the app.
 */
export function DownloadedSongsModal({
  open,
  onClose,
  cachedIds,
  songs,
  onEvict,
}: DownloadedSongsModalProps) {
  const [evicting, setEvicting] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [open, onClose])


  const cached = songs.filter((s) => cachedIds.has(s.id))
  const totalBytes = cached.reduce((acc, s) => acc + (s.size || 0), 0)

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      ariaLabel="Músicas transferidas"
      className="flex max-h-[85vh] max-w-md flex-col overflow-hidden pt-3 md:pt-0"
      style={{ paddingBottom: "max(0px, env(safe-area-inset-bottom))" }}
    >
      <header className="border-border flex shrink-0 items-center justify-between border-b px-5 py-4">
        <div className="flex flex-col">
          <h2 className="text-foreground text-base font-semibold tracking-tight">
            Músicas transferidas
          </h2>
          <p className="text-muted-foreground text-xs">
            {cached.length} {cached.length === 1 ? "música" : "músicas"} · {formatBytes(totalBytes)}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Fechar"
        >
          <X />
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {cached.length === 0 ? (
          <div className="text-muted-foreground px-6 py-10 text-center text-sm">
            Ainda não há nada transferido. Usa o botão Transferir para
            guardar as músicas para reprodução offline.
          </div>
        ) : (
          <ol className="flex flex-col">
            {cached.map((song) => (
              <li
                key={song.id}
                className="border-border flex items-center gap-3 border-b px-5 py-2.5 last:border-b-0"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-foreground truncate text-sm font-medium">
                    {song.title}
                  </span>
                  {song.artist ? (
                    <span className="text-muted-foreground truncate text-xs">
                      {song.artist}
                    </span>
                  ) : null}
                </div>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {formatBytes(song.size)}
                </span>
                {onEvict ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remover transferência"
                    disabled={evicting === song.id}
                    onClick={async () => {
                      setEvicting(song.id)
                      await onEvict(song.id).catch(() => undefined)
                      setEvicting(null)
                    }}
                    className="text-muted-foreground hover:text-destructive shrink-0"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>

      <footer className="border-border bg-muted/30 text-muted-foreground flex shrink-0 items-start gap-2 border-t px-5 py-3 text-xs">
        <HardDrive className="mt-0.5 size-3.5 shrink-0" />
        <p className="leading-relaxed">
          Guardado na cache offline deste navegador, neste dispositivo. Não
          está numa pasta normal que possas abrir — limpar os dados do
          navegador ou desinstalar a app remove as transferências.
        </p>
      </footer>
    </ModalSheet>
  )
}
