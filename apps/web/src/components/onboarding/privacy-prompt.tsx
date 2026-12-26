import * as React from "react"
import { Eye, EyeOff } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { ModalSheet } from "@/components/common/modal-sheet"
import { useAuth } from "@/hooks/useAuth"
import { supabase } from "@/lib/supabase"
import { toast } from "@/lib/toast"

/**
 * Asked once, after the welcome tour, to users who haven't chosen yet
 * (profiles.privacy_chosen = false: new accounts since migration 0043).
 * Until they answer, their activity stays hidden. Existing users count as
 * having chosen, and a database without the column never shows this.
 */
export function PrivacyPrompt() {
  const { user, profile, refreshProfile } = useAuth()
  const [choice, setChoice] = React.useState<boolean | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [dismissed, setDismissed] = React.useState(false)

  const open =
    !dismissed &&
    Boolean(user && profile) &&
    profile?.privacy_chosen === false &&
    profile.tour_completed_at !== null

  const save = async (share: boolean) => {
    if (!supabase || !user) return
    setSaving(true)
    const { error } = await supabase
      .from("profiles")
      .update({ share_activity: share, privacy_chosen: true })
      .eq("id", user.id)
    setSaving(false)
    if (error) {
      toast(
        "Não foi possível guardar",
        "Tenta outra vez, ou muda depois em Definições → Privacidade.",
        { tone: "error" }
      )
      return
    }
    setDismissed(true)
    await refreshProfile()
  }

  const options = [
    {
      value: true,
      icon: Eye,
      title: "Partilhar",
      body: "Os outros veem o teu nome e o que estás a ouvir em Utilizadores e nas estatísticas.",
    },
    {
      value: false,
      icon: EyeOff,
      title: "Manter privado",
      body: "As tuas músicas contam para os tops, mas ninguém vê que foste tu.",
    },
  ]

  return (
    <ModalSheet
      open={open}
      // Closing without answering keeps it private and asks again next time.
      onClose={() => setDismissed(true)}
      ariaLabel="Partilhar a tua atividade?"
      className="max-w-sm p-6"
      style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
    >
      <h2 className="text-foreground text-lg font-semibold tracking-tight">
        Partilhar a tua atividade?
      </h2>
      <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
        Podes mudar isto quando quiseres no teu perfil.
      </p>
      <div role="radiogroup" aria-label="Partilhar a tua atividade?" className="mt-4 flex flex-col gap-2">
        {options.map((option) => {
          const Icon = option.icon
          const selected = choice === option.value
          return (
            <button
              key={option.title}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setChoice(option.value)}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none",
                selected
                  ? "border-primary bg-primary/5"
                  : "border-border hover:bg-muted"
              )}
            >
              <Icon
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  selected ? "text-primary" : "text-muted-foreground"
                )}
                aria-hidden
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-foreground text-sm font-medium">
                  {option.title}
                </span>
                <span className="text-muted-foreground text-xs leading-relaxed">
                  {option.body}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <Button
        type="button"
        className="mt-5 w-full"
        disabled={choice === null || saving}
        onClick={() => choice !== null && void save(choice)}
      >
        {saving ? "A guardar…" : "Continuar"}
      </Button>
    </ModalSheet>
  )
}
