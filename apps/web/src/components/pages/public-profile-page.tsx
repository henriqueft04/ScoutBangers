import * as React from "react"
import { ArrowLeft, Loader2, ListMusic, UserRoundX } from "lucide-react"
import { Link, useNavigate, useParams } from "react-router-dom"

import { EmptyState } from "@/components/library/empty-state"
import { ListenerBadges } from "@/components/profile/listener-badges"
import { ListeningStats } from "@/components/profile/listening-stats"
import { ProfileTops } from "@/components/profile/profile-tops"
import { ProfileHeader } from "@/components/profile/profile-header"
import { useAuth } from "@/hooks/useAuth"
import { useWideLayout } from "@/hooks/useWideLayout"
import { useTopStats, useUserListeningStats } from "@/hooks/useTopStats"
import { useUserBadges } from "@/hooks/useUserBadges"
import { friendlyError, isUuid } from "@/lib/api-error"
import { formatJoinDate } from "@/lib/format-date"
import { supabase, supabaseConfigured } from "@/lib/supabase"
import { playlistDisplayName } from "@/lib/playlist-saves"

interface PublicProfile {
  id: string
  display_name: string | null
  avatar_url: string | null
  banner_url: string | null
  created_at: string
  share_activity: boolean
  regiao: string | null
  nucleo: string | null
  agrupamento_numero: number | null
  agrupamento_nome: string | null
}

interface PublicPlaylist {
  id: string
  name: string
  song_count: number
}

/**
 * Public-facing profile at /u/:userId. Anyone (signed in or not) can
 * view a user's avatar, name, join date, top stats, and any playlists
 * they've marked public.
 *
 * Distinct from /profile (the personal view) which has the privacy
 * toggle and sign-out controls. Visiting /u/:myId shows the same
 * read-only view a friend would see.
 */
export function PublicProfilePage() {
  const { userId } = useParams<{ userId: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const wide = useWideLayout()
  const handleBack = React.useCallback(() => {
    // Prefer browser-back so users land on whatever they came from
    // (a friends-feed click, a search result, etc). Fall back to the
    // home page when there's no history entry to pop.
    if (window.history.length > 1) navigate(-1)
    else navigate("/")
  }, [navigate])
  const { topSongs, topArtists } = useTopStats(userId ?? null)
  const listeningStats = useUserListeningStats(userId ?? null)
  const badgeCounts = useUserBadges(userId ?? null)
  const [profile, setProfile] = React.useState<PublicProfile | null>(null)
  const [playlists, setPlaylists] = React.useState<PublicPlaylist[] | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!supabase || !userId) return
    // Malformed links never reach the uuid column; render() shows the
    // not-found state for them directly.
    if (!isUuid(userId)) return
    let cancelled = false
    void (async () => {
      const sb = supabase!
      const profileRes = await sb
        .from("profiles")
        .select(
          "id, display_name, avatar_url, banner_url, created_at, share_activity, regiao, nucleo, agrupamento_numero, agrupamento_nome"
        )
        .eq("id", userId)
        .maybeSingle()
      if (cancelled) return
      if (profileRes.error) {
        setError(friendlyError(profileRes.error, "Não foi possível carregar este perfil."))
        setLoading(false)
        return
      }
      if (!profileRes.data) {
        setError("not-found")
        setLoading(false)
        return
      }
      setProfile(profileRes.data)

      const playlistsRes = await sb
        .from("playlists")
        .select("id, name")
        .eq("user_id", userId)
        .eq("is_public", true)
        .order("created_at", { ascending: false })
      if (cancelled) return

      if (!playlistsRes.error && playlistsRes.data) {
        const lists = playlistsRes.data
        const ids = lists.map((p) => p.id)
        const counts = new Map<string, number>()
        if (ids.length > 0) {
          const { data: rows } = await sb
            .from("playlist_songs")
            .select("playlist_id")
            .in("playlist_id", ids)
          if (rows) {
            for (const r of rows) {
              counts.set(r.playlist_id, (counts.get(r.playlist_id) ?? 0) + 1)
            }
          }
        }
        setPlaylists(
          lists.map((p) => ({
            id: p.id,
            name: p.name,
            song_count: counts.get(p.id) ?? 0,
          }))
        )
      } else {
        setPlaylists([])
      }

      setLoading(false)
    })()

    return () => {
      cancelled = true
    }
  }, [userId])

  if (!supabaseConfigured) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 pt-6 md:px-6">
        <EmptyState
          variant="empty"
          message="Os perfis estão indisponíveis — o Supabase não está configurado."
        />
      </div>
    )
  }

  const invalidId = !isUuid(userId)

  if (loading && !invalidId) {
    return (
      // The profile's own shape (banner, avatar, name, stats) instead of
      // a lone spinner.
      <div
        aria-busy
        aria-label="A carregar perfil"
        className="mx-auto w-full max-w-3xl"
      >
        <div className="bg-muted h-32 w-full animate-pulse md:h-44 md:rounded-b-xl" />
        <div className="flex flex-col gap-6 px-3 md:px-6">
          <div className="-mt-10 flex items-end gap-3">
            <div className="bg-muted border-background size-20 shrink-0 animate-pulse rounded-full border-4" />
            <div className="flex flex-col gap-2 pb-1">
              <div className="bg-muted h-6 w-40 animate-pulse rounded" />
              <div className="bg-muted h-3.5 w-28 animate-pulse rounded" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-muted h-24 animate-pulse rounded-lg" />
            <div className="bg-muted h-24 animate-pulse rounded-lg" />
          </div>
          <div className="bg-muted h-40 animate-pulse rounded-lg" />
        </div>
      </div>
    )
  }

  if (invalidId || error || !profile) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 pt-6 md:px-6">
        {!invalidId && error && error !== "not-found" ? (
          <EmptyState
            variant="error"
            title="Não foi possível abrir o perfil"
            message={error}
          />
        ) : (
          <EmptyState
            variant="empty"
            icon={UserRoundX}
            title="Não encontrámos este escuteiro"
            message="O link pode estar errado ou o perfil já não existe."
            action={
              <Link
                to="/"
                className="text-primary text-sm font-medium underline underline-offset-4"
              >
                Voltar ao início
              </Link>
            }
          />
        )}
      </div>
    )
  }

  const displayName = profile.display_name ?? "Ouvinte"
  const isSelf = user?.id === profile.id

  return (
    // Wide screens: the same two columns as the person's own profile page.
    <div className="mx-auto w-full max-w-3xl pb-4 2xl:grid 2xl:max-w-[96rem] 2xl:grid-cols-[26rem_minmax(0,1fr)] 2xl:items-start 2xl:gap-10 2xl:px-10 2xl:pt-6">
      <div className="2xl:sticky 2xl:top-[calc(var(--header-height,3.5rem)+1.5rem)]">
      {/* Wide: one card for who this is — banner, name and distinctions. */}
      <div className="2xl:border-border 2xl:overflow-hidden 2xl:rounded-2xl 2xl:border 2xl:pb-5">
      <ProfileHeader
        column
        displayName={displayName}
        avatarUrl={profile.avatar_url}
        bannerUrl={profile.banner_url}
        regiao={profile.regiao}
        nucleo={profile.nucleo}
        agrupamentoNumero={profile.agrupamento_numero}
        agrupamentoNome={profile.agrupamento_nome}
        subtitle={`Inscreveu-se em ${formatJoinDate(profile.created_at)}`}
        topLeftSlot={
          <button
            type="button"
            onClick={handleBack}
            className="bg-card/90 text-foreground hover:bg-card inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm shadow-sm backdrop-blur"
            aria-label="Voltar"
          >
            <ArrowLeft className="size-4" />
            Voltar
          </button>
        }
        bottomSlot={
          isSelf ? (
            <Link
              to="/profile"
              className="text-muted-foreground hover:text-foreground text-xs underline"
            >
              Editar perfil
            </Link>
          ) : null
        }
      />
      {wide ? (
        <div className="border-border mx-5 mt-5 border-t pt-5 empty:hidden">
          <ListenerBadges userId={userId} counts={badgeCounts} />
        </div>
      ) : null}
      </div>
      </div>

      <div className="flex min-w-0 flex-col gap-6 px-3 pt-6 md:px-6 2xl:px-0 2xl:pt-0">
      {wide ? null : <ListenerBadges userId={userId} counts={badgeCounts} />}

      <ListeningStats stats={listeningStats} />

      <div className="flex flex-col gap-6 2xl:grid 2xl:grid-cols-2 2xl:items-start 2xl:gap-8 2xl:*:min-w-0">
      <ProfileTops
        topSongs={topSongs}
        topArtists={topArtists}
        emptySongsMessage="Ainda não há reproduções."
        emptyArtistsMessage="Ainda não há reproduções de artistas."
      />
      </div>


      <section className="flex flex-col gap-2">
        <h2 className="text-muted-foreground text-xs font-medium">
          Playlists públicas
        </h2>
        {playlists === null ? (
          <Loader2 className="text-muted-foreground size-4 animate-spin" />
        ) : playlists.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Ainda não há playlists públicas.
          </p>
        ) : (
          <ul role="list" className="flex flex-col gap-1">
            {playlists.map((playlist) => (
              <li key={playlist.id}>
                <Link
                  to={`/playlists/${playlist.id}`}
                  className="hover:bg-accent/40 flex items-center justify-between rounded-md px-3 py-2.5 transition-colors"
                >
                  <span className="text-foreground flex items-center gap-2 text-sm font-medium">
                    <ListMusic className="text-muted-foreground size-4" />
                    {playlistDisplayName(playlist.name)}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {playlist.song_count}{" "}
                    {playlist.song_count === 1 ? "música" : "músicas"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
    </div>
  )
}
