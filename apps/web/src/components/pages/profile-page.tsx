import * as React from "react"
import { Clock, Heart, Info, Loader2, Medal, Settings, Trophy } from "lucide-react"
import { Link, useSearchParams } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { EmptyState } from "@/components/library/empty-state"
import { ImageCropper } from "@/components/profile/image-cropper"
import { ListenerBadges } from "@/components/profile/listener-badges"
import { ListeningStats } from "@/components/profile/listening-stats"
import { PrivacySection } from "@/components/profile/privacy-section"
import { ProfileTops } from "@/components/profile/profile-tops"
import { ProfileEditSection } from "@/components/profile/profile-edit-section"
import { ProfileHeader } from "@/components/profile/profile-header"
import { AppPreferences } from "@/components/profile/app-preferences"
import { SettingsSheet } from "@/components/profile/settings-sheet"
import { DOWNLOADS_SECTION_ID } from "@/components/profile/storage-section"
import { StorageSection } from "@/components/profile/storage-section"
import { WrappedBanner } from "@/components/wrapped/wrapped-banner"
import { useAuth } from "@/hooks/useAuth"
import { useWideLayout } from "@/hooks/useWideLayout"
import { useTopStats, useUserListeningStats } from "@/hooks/useTopStats"
import { useUserBadges } from "@/hooks/useUserBadges"
import {
  AVATAR_SIZE,
  BANNER_HEIGHT,
  BANNER_WIDTH,
  uploadAvatarBlob,
  uploadBannerBlob,
} from "@/lib/avatar-upload"
import { formatJoinDate } from "@/lib/format-date"
import { supabase, supabaseConfigured } from "@/lib/supabase"
import { PageTitle } from "@/components/common/page-title"
import { friendlyError } from "@/lib/api-error"

export function ProfilePage() {
  const { user, profile, loading: authLoading, refreshProfile } =
    useAuth()
  const { topSongs, topArtists } = useTopStats(user?.id ?? null, {
    refetchOnVisibility: true,
  })
  const listeningStats = useUserListeningStats(user?.id ?? null, {
    refetchOnVisibility: true,
  })
  const badgeCounts = useUserBadges(user?.id ?? null)
  const [signInOpen, setSignInOpen] = React.useState(false)
  const wide = useWideLayout()
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [searchParams, setSearchParams] = useSearchParams()

  // `?abrir=transferencias` (the new-songs banner): show the downloads
  // section. Signed in, it lives in the Settings sheet, which the link
  // keeps open until it's closed; as a guest it's on this page. Either
  // way, scroll it into view once it's there (the sheet slides in first).
  const showDownloads = searchParams.get("abrir") === DOWNLOADS_SECTION_ID
  React.useEffect(() => {
    if (authLoading || !showDownloads) return
    const timer = window.setTimeout(
      () => {
        document
          .getElementById(DOWNLOADS_SECTION_ID)
          ?.scrollIntoView({ behavior: "smooth", block: "start" })
      },
      user ? 350 : 0
    )
    return () => window.clearTimeout(timer)
  }, [authLoading, showDownloads, user])
  const closeSettings = () => {
    setSettingsOpen(false)
    if (!showDownloads) return
    setSearchParams(
      (params) => {
        params.delete("abrir")
        return params
      },
      { replace: true }
    )
  }
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false)
  const [uploadingBanner, setUploadingBanner] = React.useState(false)
  const [imageError, setImageError] = React.useState<string | null>(null)
  // Picked image waiting to be positioned before it's uploaded.
  const [pendingCrop, setPendingCrop] = React.useState<{
    kind: "avatar" | "banner"
    file: File
  } | null>(null)
  const avatarInputRef = React.useRef<HTMLInputElement | null>(null)
  const bannerInputRef = React.useRef<HTMLInputElement | null>(null)

  const handleAvatarPick = () => {
    if (uploadingAvatar) return
    avatarInputRef.current?.click()
  }
  const handleBannerPick = () => {
    if (uploadingBanner) return
    bannerInputRef.current?.click()
  }

  const runUpload = async (
    file: Blob,
    field: "avatar_url" | "banner_url",
    upload: (file: Blob) => Promise<string>,
    setBusy: (busy: boolean) => void
  ) => {
    if (!supabase || !user) return
    setImageError(null)
    setBusy(true)
    try {
      const url = await upload(file)
      const patch =
        field === "avatar_url" ? { avatar_url: url } : { banner_url: url }
      const { error: dbError } = await supabase
        .from("profiles")
        .update(patch)
        .eq("id", user.id)
      if (dbError) throw dbError
      await refreshProfile()
    } catch (err) {
      setImageError(
        friendlyError(err, "Falhou o carregamento da imagem.")
      )
    } finally {
      setBusy(false)
    }
  }

  const handleAvatarChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) setPendingCrop({ kind: "avatar", file })
  }
  const handleBannerChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) setPendingCrop({ kind: "banner", file })
  }


  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 pt-6 md:px-6">
        <Loader2 className="text-muted-foreground mx-auto size-6 animate-spin" />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 pt-6 md:px-6">
        <PageTitle>
          Perfil
        </PageTitle>
        {supabaseConfigured ? (
          <section className="border-border bg-card flex flex-col gap-4 rounded-xl border p-5">
            <div className="flex flex-col gap-1">
              <h2 className="text-foreground text-base font-semibold tracking-tight">
                O teu perfil de escuteiro
              </h2>
              <p className="text-muted-foreground text-sm text-pretty">
                Inicia sessão para veres as tuas estatísticas e favoritos.
              </p>
            </div>
            <ul className="flex flex-col gap-2.5 text-sm">
              {[
                { Icon: Clock, text: "Quanto tempo já ouviste, em dias, horas e minutos" },
                { Icon: Trophy, text: "O teu top 5 de músicas e artistas" },
                { Icon: Medal, text: "Distinções semanais para os maiores ouvintes" },
                { Icon: Heart, text: "Favoritos e playlists em todos os teus dispositivos" },
              ].map(({ Icon, text }) => (
                <li key={text} className="text-foreground flex items-center gap-3">
                  <Icon className="text-primary size-4 shrink-0" aria-hidden />
                  {text}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              className="self-start"
              onClick={() => setSignInOpen(true)}
            >
              Iniciar sessão
            </Button>
          </section>
        ) : (
          <EmptyState
            variant="empty"
            message="A autenticação ainda não está configurada."
          />
        )}
        <StorageSection />
        <AppPreferences />
        <Link
          to="/sobre"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 self-start py-1 text-sm"
        >
          <Info className="size-4" />
          Sobre o ScoutBangers
        </Link>
        <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
      </div>
    )
  }

  const displayName =
    profile?.display_name ??
    user.user_metadata?.name ??
    user.email?.split("@")[0] ??
    "Ouvinte"
  const avatarUrl = profile?.avatar_url ?? user.user_metadata?.avatar_url ?? null
  const bannerUrl = profile?.banner_url ?? null
  const joined = formatJoinDate(user.created_at)

  return (
    // Wide screens: who you are on the left, what you listened to beside it.
    <div className="mx-auto w-full max-w-3xl pb-4 2xl:grid 2xl:max-w-[96rem] 2xl:grid-cols-[26rem_minmax(0,1fr)] 2xl:items-start 2xl:gap-10 2xl:px-10 2xl:pt-6">
      <div className="2xl:sticky 2xl:top-[calc(var(--header-height,3.5rem)+1.5rem)] 2xl:flex 2xl:flex-col 2xl:gap-6">
      {/* Wide: one card for who this is — banner, name and distinctions. */}
      <div className="2xl:border-border 2xl:overflow-hidden 2xl:rounded-2xl 2xl:border 2xl:pb-5">
      <ProfileHeader
        displayName={displayName}
        avatarUrl={avatarUrl}
        bannerUrl={bannerUrl}
        regiao={profile?.regiao ?? null}
        nucleo={profile?.nucleo ?? null}
        agrupamentoNumero={profile?.agrupamento_numero ?? null}
        agrupamentoNome={profile?.agrupamento_nome ?? null}
        subtitle={`Inscreveu-se em ${joined}`}
        column
        editable={{
          onAvatarPick: handleAvatarPick,
          onBannerPick: handleBannerPick,
          uploadingAvatar,
          uploadingBanner,
        }}
        bottomSlot={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            className="text-muted-foreground hover:text-foreground"
          >
            <Settings className="size-3.5" />
            Definições
          </Button>
        }
      />
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleAvatarChange}
      />
      <input
        ref={bannerInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleBannerChange}
      />
      {wide ? (
        <div className="border-border mx-5 mt-5 border-t pt-5 empty:hidden">
          <ListenerBadges userId={user.id} counts={badgeCounts} />
        </div>
      ) : null}
      </div>
      {/* Wide: what others can see of you sits with who you are. */}
      {wide ? <PrivacySection /> : null}
      </div>

      {pendingCrop ? (
        <ImageCropper
          file={pendingCrop.file}
          title={
            pendingCrop.kind === "avatar"
              ? "Ajustar foto de perfil"
              : "Ajustar imagem de capa"
          }
          aspect={pendingCrop.kind === "avatar" ? 1 : BANNER_WIDTH / BANNER_HEIGHT}
          outputWidth={pendingCrop.kind === "avatar" ? AVATAR_SIZE : BANNER_WIDTH}
          circle={pendingCrop.kind === "avatar"}
          onCancel={() => setPendingCrop(null)}
          onConfirm={async (blob) => {
            const { kind } = pendingCrop
            setPendingCrop(null)
            if (kind === "avatar") {
              await runUpload(blob, "avatar_url", uploadAvatarBlob, setUploadingAvatar)
            } else {
              await runUpload(blob, "banner_url", uploadBannerBlob, setUploadingBanner)
            }
          }}
        />
      ) : null}

      <div className="flex min-w-0 flex-col gap-6 px-3 pt-6 md:px-6 2xl:px-0 2xl:pt-0">
        {imageError ? (
          <p className="text-destructive text-center text-xs" role="alert">
            {imageError}
          </p>
        ) : null}

        <WrappedBanner />

        <ProfileEditSection />


      {wide ? null : <ListenerBadges userId={user.id} counts={badgeCounts} />}

      <ListeningStats stats={listeningStats} />

      <div className="flex flex-col gap-6 2xl:grid 2xl:grid-cols-2 2xl:items-start 2xl:gap-8 2xl:*:min-w-0">
      <ProfileTops
        topSongs={topSongs}
        topArtists={topArtists}
        emptySongsMessage="Ainda nada — ouve umas músicas para veres o teu top."
        emptyArtistsMessage="Ainda não há reproduções de artistas registadas."
      />
      </div>

      {wide ? null : <PrivacySection />}

      </div>

      <SettingsSheet
        open={settingsOpen || (Boolean(user) && showDownloads)}
        onClose={closeSettings}
      />
    </div>
  )
}
