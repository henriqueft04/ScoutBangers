import * as React from "react"
import {
  BrowserRouter,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom"

import { AppShell } from "@/components/layout/app-shell"
import { AuthProvider } from "@/components/auth/auth-provider"
import { PageBoundary } from "@/components/common/page-boundary"
import { HomePage } from "@/components/pages/home-page"
import { NotFoundPage } from "@/components/pages/not-found-page"
import { ConnectProvider } from "@/components/player/connect-provider"
import { JamProvider } from "@/components/player/jam-provider"
import { PlayerProvider } from "@/components/player/player-provider"
import { TourProvider } from "@/components/tour/tour-provider"
import { pageTitle } from "@/lib/page-title"

/**
 * After a deploy, the cached index.html (served by the service worker
 * or held by the browser HTTP cache) can reference Vite chunk hashes
 * that the host has since pruned. Any client-side route change that
 * needs a lazy chunk then fails with "Failed to fetch dynamically
 * imported module" / 404, and React's Suspense — whose fallback is
 * null — silently shows nothing. Result: from the user's POV, only
 * the eager-loaded home route works; tapping anything else does
 * nothing.
 *
 * `lazyWithReload` recovers automatically: if the import rejects, we
 * force a full reload. A full navigation hits the SW's
 * network-first `handleNavigation`, which fetches the live
 * index.html (with current chunk hashes) and overwrites the cached
 * copy. Second attempt succeeds.
 *
 * A session-scoped flag prevents reload loops if the failure is
 * something other than stale hashes (offline + uncached, broken
 * deploy). The flag clears as soon as any lazy chunk loads
 * successfully, so future deploys remain self-healing for the same
 * tab.
 */
const RELOAD_KEY = "scoutbangers:chunk-reload"

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null
  } catch {
    return null
  }
}

/**
 * Shown while a route's code loads: the shape every page shares (a title
 * and a list), so the switch doesn't flash an empty screen. Fades in after
 * a beat, so a fast load never shows it at all.
 */
function RouteSkeleton() {
  return (
    <div
      aria-busy
      aria-label="A carregar"
      className="animate-in fade-in fill-mode-both mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 pt-4 delay-150 duration-300 md:px-6"
    >
      <div className="bg-muted h-8 w-44 animate-pulse rounded-md" />
      <div className="bg-muted h-4 w-64 max-w-full animate-pulse rounded" />
      <div className="mt-2 flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="bg-muted size-10 shrink-0 animate-pulse rounded-md" />
            <div className="flex flex-1 flex-col gap-1.5">
              <div className="bg-muted h-3.5 w-1/2 animate-pulse rounded" />
              <div className="bg-muted h-3 w-1/3 animate-pulse rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function lazyWithReload<T extends React.ComponentType<unknown>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      const mod = await factory()
      safeSessionStorage()?.removeItem(RELOAD_KEY)
      return mod
    } catch (err) {
      const storage = safeSessionStorage()
      const playing = [...document.querySelectorAll("audio")].some(
        (audio) => !audio.paused
      )
      if (storage?.getItem(RELOAD_KEY) === "1" || !navigator.onLine || playing) {
        // Reloading didn't help, can't help, or would cut the music:
        // PageBoundary says so and leaves the reload to the user.
        throw err
      }
      try {
        storage?.setItem(RELOAD_KEY, "1")
      } catch {
        /* private mode / quota — best-effort */
      }
      if (typeof window !== "undefined") {
        window.location.reload()
      }
      // Suspend forever so React doesn't render an error frame before
      // the reload kicks in.
      return await new Promise<never>(() => {})
    }
  })
}

// Routes that aren't the home page get code-split so the initial JS
// payload is lean — most users land on /, and the rest of the routes
// load on demand. The library page is also lazy because it pulls in
// the full song list rendering.
const LibraryPage = lazyWithReload(() =>
  import("@/components/pages/library-page").then((m) => ({
    default: m.LibraryPage,
  }))
)
const PlaylistsPage = lazyWithReload(() =>
  import("@/components/pages/playlists-page").then((m) => ({
    default: m.PlaylistsPage,
  }))
)
const PlaylistDetailPage = lazyWithReload(() =>
  import("@/components/pages/playlist-detail-page").then((m) => ({
    default: m.PlaylistDetailPage,
  }))
)
const ProfilePage = lazyWithReload(() =>
  import("@/components/pages/profile-page").then((m) => ({
    default: m.ProfilePage,
  }))
)
const AboutPage = lazyWithReload(() =>
  import("@/components/pages/about-page").then((m) => ({
    default: m.AboutPage,
  }))
)
const PublicProfilePage = lazyWithReload(() =>
  import("@/components/pages/public-profile-page").then((m) => ({
    default: m.PublicProfilePage,
  }))
)
const ArtistPage = lazyWithReload(() =>
  import("@/components/pages/artist-page").then((m) => ({
    default: m.ArtistPage,
  }))
)
const StatsPage = lazyWithReload(() =>
  import("@/components/pages/stats-page").then((m) => ({
    default: m.StatsPage,
  }))
)
const SubmitPage = lazyWithReload(() =>
  import("@/components/pages/submit-page").then((m) => ({
    default: m.SubmitPage,
  }))
)
const WrappedPage = lazyWithReload(() =>
  import("@/components/pages/wrapped-page").then((m) => ({
    default: m.WrappedPage,
  }))
)
const AdminPage = lazyWithReload(() =>
  import("@/components/pages/admin-page").then((m) => ({
    default: m.AdminPage,
  }))
)
// Eagerly fetch every lazy-loaded route chunk after first paint, so
// each chunk lands in the service worker's asset cache and tab
// switches work offline. Without this, an offline user who only
// visited "/" online would get a failed dynamic import when navigating
// to /music, /playlists, etc.
if (typeof window !== "undefined") {
  window.addEventListener("load", () => {
    const prefetch = () => {
      void import("@/components/pages/library-page")
      void import("@/components/pages/playlists-page")
      void import("@/components/pages/playlist-detail-page")
      void import("@/components/pages/profile-page")
      void import("@/components/pages/about-page")
      void import("@/components/pages/public-profile-page")
      void import("@/components/pages/artist-page")
      void import("@/components/pages/stats-page")
      void import("@/components/pages/submit-page")
      void import("@/components/pages/admin-page")
      void import("@/components/pages/wrapped-page")
    }
    if ("requestIdleCallback" in window) {
      ;(window as Window & typeof globalThis).requestIdleCallback(prefetch)
    } else {
      setTimeout(prefetch, 1500)
    }
  })
}

/**
 * A new page opens at its top, under its own title. Back and forward are left
 * to the browser, which returns to where the page was. In a layout effect so a page that
 * scrolls to one of its sections as it opens still has the last word.
 */
function PageChange() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()
  React.useLayoutEffect(() => {
    if (navigationType !== "POP") window.scrollTo(0, 0)
    // Only on a change of page: tabs and filters in the query stay put.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  React.useEffect(() => {
    document.title = pageTitle(pathname)
  }, [pathname])
  return null
}

function PageErrors({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  return <PageBoundary pathname={pathname}>{children}</PageBoundary>
}

/**
 * Routes:
 *   /                    → home (top 10)
 *   /music               → library / catalog
 *   /playlists           → user's playlists
 *   /playlists/:id       → individual playlist
 *   /profile             → profile + stats
 *   /sobre               → about page (PT)
 *   /artist/:name        → artist profile
 *   /wrapped             → year-in-listening story (Dec–Jan)
 */
export function App() {
  return (
    <BrowserRouter>
      <PageChange />
      <AuthProvider>
        <PlayerProvider>
          <JamProvider>
            <ConnectProvider>
              <TourProvider>
                <AppShell>
                  <PageErrors>
                    <React.Suspense fallback={<RouteSkeleton />}>
                      <Routes>
                        <Route path="/" element={<HomePage />} />
                        <Route path="/music" element={<LibraryPage />} />
                        <Route path="/playlists" element={<PlaylistsPage />} />
                        <Route
                          path="/playlists/:id"
                          element={<PlaylistDetailPage />}
                        />
                        <Route path="/profile" element={<ProfilePage />} />
                        <Route path="/sobre" element={<AboutPage />} />
                        <Route path="/u/:userId" element={<PublicProfilePage />} />
                        <Route path="/artist/:name" element={<ArtistPage />} />
                        <Route path="/estatisticas" element={<StatsPage />} />
                        <Route path="/submit" element={<SubmitPage />} />
                        <Route path="/admin" element={<AdminPage />} />
                        <Route path="/wrapped" element={<WrappedPage />} />
                        <Route path="*" element={<NotFoundPage />} />
                      </Routes>
                    </React.Suspense>
                  </PageErrors>
                </AppShell>
              </TourProvider>
            </ConnectProvider>
          </JamProvider>
        </PlayerProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
