import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import { useAuth } from "@/hooks/useAuth"
import { useUserBadges } from "@/hooks/useUserBadges"
import { supabase } from "@/lib/supabase"

/** The privacy switches: activity sharing and, once earned, badges. */
export function PrivacySection() {
  const { user, profile, refreshProfile } = useAuth()
  const badgeCounts = useUserBadges(user?.id ?? null)
  const [savingPrivacy, setSavingPrivacy] = React.useState(false)
  const [savingBadges, setSavingBadges] = React.useState(false)

  const shareActivity = profile?.share_activity ?? false
  const showBadges = profile?.show_badges ?? true
  const hasAnyBadges =
    (badgeCounts?.gold ?? 0) +
      (badgeCounts?.silver ?? 0) +
      (badgeCounts?.bronze ?? 0) >
    0

  const togglePrivacy = async () => {
    if (!supabase || !user) return
    setSavingPrivacy(true)
    const next = !shareActivity
    await supabase
      .from("profiles")
      .update({ share_activity: next })
      .eq("id", user.id)
    await refreshProfile()
    setSavingPrivacy(false)
  }

  const toggleBadges = async () => {
    if (!supabase || !user) return
    setSavingBadges(true)
    const next = !showBadges
    await supabase
      .from("profiles")
      .update({ show_badges: next })
      .eq("id", user.id)
    await refreshProfile()
    setSavingBadges(false)
  }

  return (
    <section className="border-border bg-card flex flex-col gap-4 rounded-xl border p-4">
      <h3 className="text-muted-foreground text-xs font-medium">Privacidade</h3>
      <button
        type="button"
        onClick={togglePrivacy}
        disabled={savingPrivacy}
        className="flex w-full items-center justify-between gap-3 text-left"
        aria-pressed={shareActivity}
      >
        <span className="flex flex-col">
          <span className="text-foreground text-sm font-medium">
            Partilhar a minha atividade
          </span>
          <span className="text-muted-foreground text-xs">
            {shareActivity
              ? "Toda a gente na app consegue ver o que estás a ouvir."
              : "Oculto — as tuas reproduções continuam a contar, mas ninguém as vê."}
          </span>
        </span>
        <span
          role="presentation"
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
            shareActivity ? "bg-primary" : "bg-muted",
            savingPrivacy && "opacity-60"
          )}
        >
          <span
            className={cn(
              "bg-background size-5 rounded-full shadow transition-transform",
              shareActivity ? "translate-x-5" : "translate-x-0.5"
            )}
          />
        </span>
      </button>

      {hasAnyBadges ? (
        <button
          type="button"
          onClick={toggleBadges}
          disabled={savingBadges}
          className="flex w-full items-center justify-between gap-3 text-left"
          aria-pressed={showBadges}
        >
          <span className="flex flex-col">
            <span className="text-foreground text-sm font-medium">
              Mostrar distinções no perfil
            </span>
            <span className="text-muted-foreground text-xs">
              {showBadges
                ? "As tuas distinções semanais aparecem no teu perfil público."
                : "Ocultas — continuas a ganhá-las, mas mais ninguém as vê."}
            </span>
          </span>
          <span
            role="presentation"
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
              showBadges ? "bg-primary" : "bg-muted",
              savingBadges && "opacity-60"
            )}
          >
            <span
              className={cn(
                "bg-background size-5 rounded-full shadow transition-transform",
                showBadges ? "translate-x-5" : "translate-x-0.5"
              )}
            />
          </span>
        </button>
      ) : null}
    </section>
  )
}
