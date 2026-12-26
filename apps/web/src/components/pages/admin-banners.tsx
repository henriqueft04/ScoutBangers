import * as React from "react"
import { Check, RotateCcw, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"

import { AdminSubtabs, type AdminView } from "@/components/pages/admin-subtabs"
import {
  decideBanner,
  listPendingBanners,
  listRejectedBanners,
  restoreBanner,
  type PendingBanner,
} from "@/lib/artist-banners"
import { friendlyError } from "@/lib/api-error"

/** Admin tab: artist banner suggestions waiting for approval, or rejected. */
export function AdminBanners() {
  const [view, setView] = React.useState<AdminView>("pending")
  const [banners, setBanners] = React.useState<PendingBanner[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    ;(view === "pending" ? listPendingBanners() : listRejectedBanners())
      .then((rows) => {
        if (!cancelled) setBanners(rows)
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(
            friendlyError(reason, "Erro ao carregar.")
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [view])

  const decide = async (
    id: string,
    decision: "approve" | "reject" | "restore"
  ) => {
    setBusyId(id)
    setError(null)
    try {
      if (decision === "restore") await restoreBanner(id)
      else await decideBanner(id, decision)
      setBanners((rows) => rows?.filter((row) => row.id !== id) ?? null)
    } catch (reason) {
      setError(friendlyError(reason, "Erro."))
    } finally {
      setBusyId(null)
    }
  }

  const rejected = view === "rejected"
  return (
    <div className="flex flex-col gap-4">
      <AdminSubtabs
        view={view}
        onChange={(next) => {
          setBanners(null)
          setError(null)
          setView(next)
        }}
        options={[
          { value: "pending", text: "Por aprovar" },
          { value: "rejected", text: "Rejeitados" },
        ]}
        label="Estado dos banners"
      />
      {!banners && !error ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          A carregar banners...
        </p>
      ) : null}
      {error ? <p className="text-destructive text-sm">{error}</p> : null}
      {banners?.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          {rejected
            ? "Nenhum banner rejeitado nos últimos 7 dias."
            : "Não há banners à espera de aprovação."}
        </p>
      ) : null}
      {banners?.map((banner) => (
        <div
          key={banner.id}
          className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4 shadow-sm"
        >
          <img
            src={banner.imageUrl}
            alt={`Banner sugerido para ${banner.artistName}`}
            className="aspect-[1200/742] w-full rounded-md object-cover"
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-foreground min-w-0 truncate text-sm font-semibold">
              {banner.artistName}
            </p>
            <div className="flex shrink-0 gap-2">
              {rejected ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyId === banner.id}
                  onClick={() => void decide(banner.id, "restore")}
                >
                  <RotateCcw className="size-4" />
                  Repor
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === banner.id}
                    onClick={() => void decide(banner.id, "reject")}
                  >
                    <X className="size-4" />
                    Rejeitar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyId === banner.id}
                    onClick={() => void decide(banner.id, "approve")}
                  >
                    <Check className="size-4" />
                    Aprovar
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
