import * as React from "react"
import {
  CloudDownload,
  Download,
  Loader2,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
} from "lucide-react"
import { Link } from "react-router-dom"

import { cn } from "@workspace/ui/lib/utils"

import { InstallDialog } from "@/components/onboarding/install-prompt"
import { usePlayer } from "@/hooks/usePlayer"
import { useTheme } from "@/hooks/useTheme"
import { triggerDriveSync, useIsAdmin } from "@/lib/admin-sync"
import { promptInstall, useInstall } from "@/lib/install"

/**
 * Device-level preferences (theme, refresh catalogue, install). These
 * used to be unlabeled icons in the header, competing with sign-in and
 * submit for 28px of space at the top of every screen. They're things
 * you set once, so they live here with labels instead.
 */
export function AppPreferences() {
  const { theme, toggle } = useTheme()
  const { reload, loading } = usePlayer()
  const { installed, canPrompt } = useInstall()
  const [installOpen, setInstallOpen] = React.useState(false)
  const isAdmin = useIsAdmin()
  const [syncing, setSyncing] = React.useState(false)
  const [syncError, setSyncError] = React.useState<string | null>(null)

  const handleSync = async () => {
    if (syncing) return
    setSyncing(true)
    setSyncError(null)
    try {
      await triggerDriveSync()
      await reload()
    } catch (err) {
      console.error("[admin sync]", err)
      setSyncError("A sincronização falhou. Tenta outra vez.")
    } finally {
      setSyncing(false)
    }
  }
  const dark = theme === "dark"

  const handleInstall = async () => {
    if (canPrompt && (await promptInstall())) return
    if (!canPrompt) setInstallOpen(true)
  }

  return (
    <section className="border-border bg-card flex flex-col rounded-xl border">
      <h3 className="text-muted-foreground px-4 pt-4 pb-1 text-xs font-medium">
        Nesta app
      </h3>

      <button
        type="button"
        onClick={toggle}
        aria-pressed={dark}
        className="hover:bg-accent/40 flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors"
      >
        {dark ? (
          <Moon className="text-muted-foreground size-4 shrink-0" />
        ) : (
          <Sun className="text-muted-foreground size-4 shrink-0" />
        )}
        <span className="text-foreground flex-1 text-sm font-medium">
          Modo escuro
        </span>
        <span
          role="presentation"
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200",
            dark ? "bg-primary" : "bg-muted"
          )}
        >
          <span
            className={cn(
              "bg-background size-5 rounded-full shadow-sm transition-transform duration-200 ease-[var(--ease-out)]",
              dark ? "translate-x-5" : "translate-x-0.5"
            )}
          />
        </span>
      </button>

      {/* Admins get one row that syncs the Drive and then reloads, so
          there aren't two near-identical "update" actions side by side. */}
      {isAdmin ? (
        <button
          type="button"
          onClick={() => void handleSync()}
          disabled={syncing || loading}
          className="border-border hover:bg-accent/40 flex min-h-12 w-full items-center gap-3 border-t px-4 py-2.5 text-left transition-colors disabled:opacity-60"
        >
          {syncing || loading ? (
            <Loader2 className="text-muted-foreground size-4 shrink-0 animate-spin" />
          ) : (
            <CloudDownload className="text-muted-foreground size-4 shrink-0" />
          )}
          <span className="flex flex-1 flex-col">
            <span className="text-foreground text-sm font-medium">
              Atualizar músicas
            </span>
            <span
              className={cn(
                "text-xs",
                syncError ? "text-destructive" : "text-muted-foreground"
              )}
            >
              {syncError ?? "Sincroniza a drive e vai buscar as faixas novas."}
            </span>
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void reload()}
          disabled={loading}
          className="border-border hover:bg-accent/40 flex min-h-12 w-full items-center gap-3 border-t px-4 py-2.5 text-left transition-colors disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="text-muted-foreground size-4 shrink-0 animate-spin" />
          ) : (
            <RefreshCw className="text-muted-foreground size-4 shrink-0" />
          )}
          <span className="flex flex-1 flex-col">
            <span className="text-foreground text-sm font-medium">
              Atualizar músicas
            </span>
            <span className="text-muted-foreground text-xs">
              Vai buscar as faixas novas da drive.
            </span>
          </span>
        </button>
      )}

      {/* Phones have "Instalar" in the header; desktop has no header
          button, so the row stays there. */}
      {!installed ? (
        <button
          type="button"
          onClick={() => void handleInstall()}
          className="border-border hover:bg-accent/40 hidden min-h-12 w-full items-center gap-3 border-t px-4 py-2.5 text-left transition-colors lg:flex"
        >
          <Download className="text-muted-foreground size-4 shrink-0" />
          <span className="flex flex-1 flex-col">
            <span className="text-foreground text-sm font-medium">
              Instalar app
            </span>
            <span className="text-muted-foreground text-xs">
              Abre como uma app e ouve offline.
            </span>
          </span>
        </button>
      ) : null}

      {isAdmin ? (
        // On phones the header has no room for the admin panel link;
        // desktop has it in the header.
        <Link
          to="/admin"
          className="border-border hover:bg-accent/40 flex min-h-12 w-full items-center gap-3 border-t px-4 py-2.5 text-left transition-colors lg:hidden"
        >
          <ShieldAlert className="text-primary size-4 shrink-0" />
          <span className="text-foreground flex-1 text-sm font-medium">
            Painel de admin
          </span>
        </Link>
      ) : null}

      <InstallDialog
        open={installOpen && !installed}
        onClose={() => setInstallOpen(false)}
      />
    </section>
  )
}
