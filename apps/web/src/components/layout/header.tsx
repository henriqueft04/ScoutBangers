import * as React from "react"
import {
  CloudDownload,
  Loader2,
  Moon,
  Settings,
  Sun,
  ShieldAlert,
  Upload,
} from "lucide-react"
import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { SettingsSheet } from "@/components/profile/settings-sheet"
import { useAuth } from "@/hooks/useAuth"
import { useTheme } from "@/hooks/useTheme"
import { toast } from "@/lib/toast"
import { usePlayer } from "@/hooks/usePlayer"
import { triggerDriveSync, useIsAdmin } from "@/lib/admin-sync"
import { supabaseConfigured } from "@/lib/supabase"

interface HeaderProps {
  className?: string
}

export function Header({ className }: HeaderProps) {
  const { reload, loading } = usePlayer()
  const { user, profile } = useAuth()
  const isAdmin = useIsAdmin()
  const [signInOpen, setSignInOpen] = React.useState(false)
  const [syncing, setSyncing] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const { theme, toggle: toggleTheme } = useTheme()

  const handleAdminSync = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      await triggerDriveSync()
      await reload()
    } catch (err) {
      console.error("[admin sync]", err)
      toast(
        "Não foi possível atualizar as músicas",
        "A Drive não respondeu. Tenta outra vez daqui a pouco.",
        { tone: "error" }
      )
    } finally {
      setSyncing(false)
    }
  }

  // Its height (it grows with the phone's notch) for whatever sticks right
  // under it, such as the library's search bar.
  const headerRef = React.useRef<HTMLElement | null>(null)
  React.useLayoutEffect(() => {
    const header = headerRef.current
    if (!header) return
    const root = document.documentElement
    const publish = () =>
      root.style.setProperty("--header-height", `${header.offsetHeight}px`)
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(header)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--header-height")
    }
  }, [])

  return (
    <header
      ref={headerRef}
      className={cn(
        "border-border bg-background sticky top-0 z-20 border-b",
        "pt-[env(safe-area-inset-top)]",
        className
      )}
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-3 py-2 md:px-6 md:py-3 lg:justify-end lg:gap-2">
        <div className="lg:hidden">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <img
              src="/icon-header.png"
              alt=""
              width={45}
              height={36}
              className="h-9 w-auto rounded-md"
            />
            <span className="font-heading text-foreground text-base font-bold tracking-tight max-[360px]:sr-only md:text-lg">
              ScoutBangers
            </span>
          </Link>
        </div>
        <div className="flex items-center gap-1.5">
          {user ? (
            <Link
              to="/submit"
              data-tour-id="nav-submit"
              aria-label="Submeter música"
              className="hover:bg-muted focus-visible:ring-ring/50 inline-flex h-9 shrink-0 touch-manipulation items-center gap-1 rounded-lg px-2.5 text-sm font-medium transition-[background-color,transform] duration-150 focus-visible:ring-3 focus-visible:outline-none active:scale-[0.97]"
            >
              {/* An upload arrow, not "+": in a music app "+" reads as
                  "new playlist", and this opens the song submission form. */}
              <Upload className="size-4" />
              <span className="hidden sm:inline">Submeter</span>
            </Link>
          ) : null}
          {isAdmin ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Atualizar músicas (admin)"
              title="Atualizar músicas"
              onClick={handleAdminSync}
              disabled={syncing || loading}
              className="touch-target hidden size-9 touch-manipulation lg:inline-flex"
            >
              {syncing ? <Loader2 className="animate-spin" /> : <CloudDownload />}
            </Button>
          ) : null}
          {isAdmin ? (
            <Link
              to="/admin"
              title="Painel de admin"
              aria-label="Painel de admin"
              className="text-primary hover:bg-muted focus-visible:ring-ring/50 hidden size-9 lg:inline-flex shrink-0 touch-manipulation items-center justify-center rounded-lg transition-[background-color,transform] duration-150 focus-visible:ring-3 focus-visible:outline-none active:scale-[0.97]"
            >
              <ShieldAlert className="size-4" />
            </Link>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={theme === "dark" ? "Mudar para modo claro" : "Mudar para modo escuro"}
            title={theme === "dark" ? "Modo claro" : "Modo escuro"}
            onClick={toggleTheme}
            className="touch-target size-9 touch-manipulation"
          >
            {/* Shows the mode you'd switch to. */}
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Definições"
            title="Definições"
            onClick={() => setSettingsOpen(true)}
            className="touch-target size-9 touch-manipulation"
          >
            <Settings />
          </Button>
          {supabaseConfigured && !user ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setSignInOpen(true)}
              className="h-9 touch-manipulation px-3"
            >
              Entrar
            </Button>
          ) : null}
          {user ? (
            <Link
              to="/profile"
              aria-label="Abrir perfil"
              className="bg-primary text-primary-foreground ring-offset-background focus-visible:ring-ring/50 ml-1 inline-flex size-9 items-center justify-center overflow-hidden rounded-full text-sm font-semibold transition-transform duration-150 focus-visible:ring-3 focus-visible:outline-none active:scale-[0.95] lg:size-8"
            >
              {profile?.avatar_url || user.user_metadata?.avatar_url ? (
                <img
                  src={profile?.avatar_url ?? user.user_metadata?.avatar_url}
                  alt=""
                  className="size-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                (profile?.display_name ?? user.email ?? "U").charAt(0).toUpperCase()
              )}
            </Link>
          ) : null}
        </div>
        <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
        />
      </div>
    </header>
  )
}
