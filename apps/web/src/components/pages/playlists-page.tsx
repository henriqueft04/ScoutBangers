import * as React from "react"
import { Globe, Loader2, Lock, Plus, Users } from "lucide-react"
import { useSearchParams } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { EmptyState } from "@/components/library/empty-state"
import { DiscoverPlaylists } from "@/components/playlists/discover-playlists"
import { PlaylistInvites } from "@/components/playlists/playlist-invites"
import {
  PLAYLIST_GRID,
  PlaylistRow,
  PlaylistTile,
} from "@/components/playlists/playlist-row"
import { SavedPlaylistsSection } from "@/components/playlists/saved-playlists-section"
import { useAuth } from "@/hooks/useAuth"
import { useWideLayout } from "@/hooks/useWideLayout"
import { friendlyError } from "@/lib/api-error"
import { FAVORITES_PLAYLIST_NAME, myPlaylistsOverview } from "@/lib/playlist-saves"
import { getCached, getStaleCached, setCached } from "@/lib/storage"
import { supabase } from "@/lib/supabase"
import { PageTitle } from "@/components/common/page-title"

interface PlaylistRow {
  id: string
  name: string
  is_public: boolean
  created_at: string
  song_count: number
  save_count: number
  cover_url: string | null
  preview_song_ids: string[]
  // Missing in caches written before collaborators existed.
  owner_name?: string
  is_collaborator?: boolean
}

const CACHE_TTL_MS = 5 * 60 * 1000
const playlistsCacheKey = (userId: string) => `scoutbangers:playlists:${userId}`

const TABS = [
  ["minhas", "As minhas"],
  ["descobrir", "Descobrir"],
] as const

/**
 * Tab strip whose underline slides to the selected tab instead of jumping.
 * The underline is measured from the active button; it only animates after
 * the first measurement so it doesn't fly in from the left on load.
 */
function TabBar({
  tab,
  onChange,
}: {
  tab: "minhas" | "descobrir"
  onChange: (next: "minhas" | "descobrir") => void
}) {
  const buttons = React.useRef<Record<string, HTMLButtonElement | null>>({})
  const [bar, setBar] = React.useState<{ left: number; width: number } | null>(
    null
  )
  const [animate, setAnimate] = React.useState(false)

  React.useLayoutEffect(() => {
    const el = buttons.current[tab]
    if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth })
  }, [tab])

  const measured = bar !== null
  React.useEffect(() => {
    if (!measured) return
    const frame = requestAnimationFrame(() => setAnimate(true))
    return () => cancelAnimationFrame(frame)
  }, [measured])

  return (
    <div
      role="tablist"
      data-tour-id="playlists-tabs"
      className="border-border relative flex gap-4 border-b"
    >
      {TABS.map(([value, label]) => (
        <button
          key={value}
          ref={(el) => {
            buttons.current[value] = el
          }}
          type="button"
          role="tab"
          aria-selected={tab === value}
          onClick={() => onChange(value)}
          className={cn(
            "px-1 pb-2.5 text-sm font-medium transition-colors",
            tab === value
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {label}
        </button>
      ))}
      {bar ? (
        <span
          aria-hidden
          className={cn(
            "bg-primary pointer-events-none absolute -bottom-px left-0 h-0.5 rounded-full",
            animate && "transition-[transform,width] duration-300 ease-out"
          )}
          style={{
            width: bar.width,
            transform: `translateX(${bar.left}px)`,
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * Lists the signed-in user's playlists. Sign-in CTA when anonymous.
 * Each row links to /playlists/:id where the songs live and can be played.
 *
 * Stale-while-revalidate, same pattern as useSongs(): the last-fetched list
 * is cached in localStorage so re-opening the page (including offline)
 * shows it immediately instead of an empty/loading state, while a fresh
 * fetch runs in the background whenever there's a connection.
 */
export function PlaylistsPage() {
  const { user, loading: authLoading } = useAuth()
  const [playlists, setPlaylists] = React.useState<PlaylistRow[] | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [signInOpen, setSignInOpen] = React.useState(false)
  const [creating, setCreating] = React.useState(false)
  const [createError, setCreateError] = React.useState<string | null>(null)
  const closeCreate = () => {
    setCreating(false)
    setNewName("")
    setCreateError(null)
  }
  const [newName, setNewName] = React.useState("")
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get("tab") === "descobrir" ? "descobrir" : "minhas"
  const setTab = (next: "minhas" | "descobrir") =>
    setSearchParams(next === "minhas" ? {} : { tab: next }, { replace: true })
  // Wide screens show both lists on one page, as sections, with no tabs.
  const wide = useWideLayout()
  const Item = wide ? PlaylistTile : PlaylistRow
  const discoverRef = React.useRef<HTMLElement | null>(null)
  // A link to the "descobrir" tab lands on that section instead.
  React.useEffect(() => {
    if (wide && tab === "descobrir" && user) {
      discoverRef.current?.scrollIntoView({ block: "start" })
    }
  }, [wide, tab, user])

  // Hydrate from cache the moment we know who the user is — before the
  // network fetch below even starts. Prefer fresh cache, fall back to
  // stale (ignores TTL) so the list still appears when reopened offline
  // well past the 5-minute window.
  React.useEffect(() => {
    if (!user) return
    const key = playlistsCacheKey(user.id)
    const cached =
      getCached<PlaylistRow[]>(key) ?? getStaleCached<PlaylistRow[]>(key)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cached) setPlaylists(cached)
  }, [user])

  const reload = React.useCallback(async () => {
    if (!supabase || !user) return
    setLoading(true)
    setError(null)
    const overview = await myPlaylistsOverview(user.id)
    if (!overview) {
      setLoading(false)
      // Keep showing whatever's cached rather than blanking the page —
      // only surface the error when there's truly nothing to fall back
      // to (e.g. first-ever visit while offline).
      const key = playlistsCacheKey(user.id)
      const hasFallback = Boolean(
        getCached<PlaylistRow[]>(key) ?? getStaleCached<PlaylistRow[]>(key)
      )
      setError(hasFallback ? null : "Não foi possível carregar as playlists.")
      return
    }
    const rows: PlaylistRow[] = overview.map((row) => ({
      id: row.id,
      name: row.name,
      is_public: row.isPublic,
      created_at: row.createdAt,
      song_count: row.songCount,
      save_count: row.saveCount,
      cover_url: row.coverUrl,
      preview_song_ids: row.previewSongIds,
      owner_name: row.ownerName,
      is_collaborator: row.isCollaborator,
    }))

    setPlaylists(rows)
    setCached(playlistsCacheKey(user.id), rows, CACHE_TTL_MS)
    setLoading(false)
  }, [user])

  React.useEffect(() => {
    if (!user) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [user, reload])

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase || !user || !newName.trim()) return
    // New playlists default to private. Owner can flip to public
    // from the detail page if they want it shared.
    const { error } = await supabase
      .from("playlists")
      .insert({ user_id: user.id, name: newName.trim(), is_public: false })
    if (error) {
      // Next to the field, not at the top of the list.
      setCreateError(friendlyError(error, "Não foi possível criar a playlist."))
      return
    }
    closeCreate()
    void reload()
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
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 pt-6 md:px-6 2xl:max-w-[96rem] 2xl:px-10">
        <PageTitle>
          Playlists
        </PageTitle>
        <div className="border-border bg-card flex items-center justify-between gap-4 rounded-xl border px-4 py-3">
          <p className="text-muted-foreground text-sm text-pretty">
            Inicia sessão para criar e guardar playlists.
          </p>
          <Button type="button" size="sm" onClick={() => setSignInOpen(true)}>
            Iniciar sessão
          </Button>
        </div>
        <DiscoverPlaylists />
        <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pt-3 pb-4 md:px-6 md:pt-4 2xl:max-w-[96rem] 2xl:gap-6 2xl:px-10 2xl:pt-6">
      <header className="flex items-center justify-between">
        <PageTitle>
          Playlists
        </PageTitle>
        {tab === "minhas" || wide ? (
          <Button
            type="button"
            size="sm"
            data-tour-id="playlists-new"
            onClick={() => (creating ? closeCreate() : setCreating(true))}
          >
            <Plus className="size-4" />
            Nova
          </Button>
        ) : null}
      </header>

      {wide ? (
        <h2
          data-tour-id="playlists-tabs"
          className="font-heading text-foreground self-start text-xl font-bold tracking-tight"
        >
          As minhas
        </h2>
      ) : (
        <TabBar tab={tab} onChange={setTab} />
      )}

      {tab === "descobrir" && !wide ? (
        <DiscoverPlaylists />
      ) : (
        <>
          {creating ? (
            <form
              onSubmit={handleCreate}
              onKeyDown={(event) => {
                if (event.key === "Escape") closeCreate()
              }}
              className="border-border bg-card flex flex-col gap-2 rounded-md border p-3"
            >
              <label
                htmlFor="new-playlist-name"
                className="text-foreground text-sm font-medium"
              >
                Nome da nova playlist
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="new-playlist-name"
                  autoFocus
                  type="text"
                  placeholder="Ex.: Para o acampamento"
                  value={newName}
                  maxLength={80}
                  onChange={(event) => {
                    setNewName(event.target.value)
                    setCreateError(null)
                  }}
                  aria-invalid={Boolean(createError)}
                  aria-describedby={createError ? "new-playlist-error" : undefined}
                  className="border-input bg-background focus-visible:ring-ring/40 min-w-0 flex-1 rounded-md border px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2"
                />
                <Button type="submit" size="sm" disabled={!newName.trim()}>
                  Criar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={closeCreate}
                >
                  Cancelar
                </Button>
              </div>
              {createError ? (
                <p id="new-playlist-error" className="text-destructive text-xs">
                  {createError}
                </p>
              ) : null}
            </form>
          ) : null}

          <PlaylistInvites onAccepted={() => void reload()} />

          {error && playlists && playlists.length > 0 ? (
            <p className="text-destructive text-xs">{error}</p>
          ) : null}

          {loading && !playlists ? (
            <EmptyState variant="loading" />
          ) : error && (!playlists || playlists.length === 0) ? (
            <EmptyState
              variant="error"
              title="Não foi possível carregar as playlists"
              message={error}
            />
          ) : !playlists || playlists.length === 0 ? (
            <EmptyState
              variant="empty"
              message="Ainda não tens playlists. Toca em Nova para criar a primeira."
            />
          ) : (
            <ul
              role="list"
              data-tour-id="playlists-list"
              className={wide ? PLAYLIST_GRID : "flex flex-col gap-1"}
            >
              {[...playlists]
                .sort(
                  (a, b) =>
                    Number(b.name === FAVORITES_PLAYLIST_NAME) -
                    Number(a.name === FAVORITES_PLAYLIST_NAME)
                )
                .map((playlist) => (
                  <li key={playlist.id} className="min-w-0">
                    <Item
                      id={playlist.id}
                      name={playlist.name}
                      ownerName={
                        playlist.is_collaborator
                          ? playlist.owner_name
                          : undefined
                      }
                      songCount={playlist.song_count}
                      saveCount={playlist.is_public ? playlist.save_count : 0}
                      coverUrl={playlist.cover_url}
                      previewSongIds={playlist.preview_song_ids}
                      kindLabel={
                        playlist.is_collaborator
                          ? "Colaborativa"
                          : playlist.is_public
                            ? "Pública"
                            : "Privada"
                      }
                      icon={
                        playlist.is_collaborator ? (
                          <Users
                            className="text-muted-foreground size-3.5 shrink-0"
                            aria-hidden
                          />
                        ) : playlist.is_public ? (
                          <Globe
                            className="text-muted-foreground size-3.5 shrink-0"
                            aria-hidden
                          />
                        ) : (
                          <Lock
                            className="text-muted-foreground size-3.5 shrink-0"
                            aria-hidden
                          />
                        )
                      }
                    />
                  </li>
                ))}
            </ul>
          )}

          <SavedPlaylistsSection userId={user.id} />
        </>
      )}

      {wide ? (
        <section
          ref={discoverRef}
          aria-labelledby="playlists-discover-title"
          className="mt-6 flex scroll-mt-6 flex-col gap-4"
        >
          <div className="flex items-baseline gap-2.5">
            <h2
              id="playlists-discover-title"
              className="font-heading text-foreground text-xl font-bold tracking-tight"
            >
              Descobrir
            </h2>
            <p className="text-muted-foreground text-sm">
              Playlists públicas de outras pessoas
            </p>
          </div>
          <DiscoverPlaylists />
        </section>
      ) : null}
    </div>
  )
}
