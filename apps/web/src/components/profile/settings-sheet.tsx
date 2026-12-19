import * as React from "react"
import { Compass, Info, LogOut, X } from "lucide-react"
import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"

import { ModalSheet } from "@/components/common/modal-sheet"
import { AppPreferences } from "@/components/profile/app-preferences"
import { ConfirmDialog } from "@/components/profile/confirm-dialog"
import { PrivacySection } from "@/components/profile/privacy-section"
import { StorageSection } from "@/components/profile/storage-section"
import { useAuth } from "@/hooks/useAuth"
import { useTour } from "@/hooks/useTour"

interface SettingsSheetProps {
  open: boolean
  onClose: () => void
}

/**
 * Everything on the profile that is a setting rather than who you are,
 * most-used first: privacy, app preferences, offline downloads, the tour,
 * and signing out. Keeping them here leaves the profile page about the listener.
 * Signing out sits last, away from where a thumb lands.
 */
export function SettingsSheet({ open, onClose }: SettingsSheetProps) {
  const { start: startTour } = useTour()
  const { user, signOut } = useAuth()
  const [confirmSignOut, setConfirmSignOut] = React.useState(false)

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      ariaLabel="Definições"
      className="flex max-h-[90vh] flex-col gap-4 overflow-y-auto rounded-t-3xl px-4 pt-6 md:w-[32rem] md:rounded-3xl md:pt-4"
      style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
    >
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-foreground text-lg font-semibold tracking-tight">
          Definições
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Fechar definições"
          onClick={onClose}
        >
          <X />
        </Button>
      </header>

      {user ? <PrivacySection /> : null}

      <AppPreferences />

      <StorageSection />

      <section className="border-border bg-card rounded-xl border p-4">
        <h3 className="text-muted-foreground mb-2 text-xs font-medium">
          Tutorial
        </h3>
        <div className="flex items-center justify-between gap-3">
          <span className="flex flex-col">
            <span className="text-foreground text-sm font-medium">
              Passeio guiado
            </span>
            <span className="text-muted-foreground text-xs">
              Volta a ver a apresentação interativa das funcionalidades da app.
            </span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              onClose()
              startTour("main")
            }}
            className="shrink-0"
          >
            <Compass className="size-4" />
            Iniciar
          </Button>
        </div>
      </section>

      <Link
        to="/sobre"
        onClick={onClose}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 self-start px-1 text-sm"
      >
        <Info className="size-4" />
        Sobre o ScoutBangers
      </Link>

      {user ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => setConfirmSignOut(true)}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive justify-start"
        >
          <LogOut className="size-4" />
          Terminar sessão
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirmSignOut}
        title="Terminar sessão?"
        description="As tuas playlists e estatísticas ficam guardadas. As músicas transferidas continuam neste dispositivo."
        confirmLabel="Terminar sessão"
        onConfirm={() => {
          setConfirmSignOut(false)
          onClose()
          void signOut()
        }}
        onCancel={() => setConfirmSignOut(false)}
      />
    </ModalSheet>
  )
}
