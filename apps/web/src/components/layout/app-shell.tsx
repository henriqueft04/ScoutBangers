import * as React from "react"
import type { ReactNode } from "react"

import { BottomNav } from "./bottom-nav"
import { DesktopSidebar } from "./desktop-sidebar"
import { FriendsRail, type RailTab } from "./friends-rail"
import { Header } from "./header"
import { KeyboardShortcuts } from "./keyboard-shortcuts"
import { NewSongsBanner } from "@/components/library/new-songs-banner"
import { InstallBubble } from "@/components/onboarding/install-bubble"
import { InstallPrompt } from "@/components/onboarding/install-prompt"
import { PrivacyPrompt } from "@/components/onboarding/privacy-prompt"
import { FullscreenPlayer } from "@/components/player/fullscreen-player"
import { Toaster } from "@/components/common/toaster"
import { QueuePanel } from "@/components/player/queue-panel"
import { BottomSheet } from "@/components/player/bottom-sheet"
import { AnimatePresence } from "framer-motion"
import { LyricsPanel } from "@/components/player/lyrics-panel"
import { PlayerBar } from "@/components/player/player-bar"
import { useBackToClose } from "@/hooks/useBackToClose"
import { useMediaSession } from "@/hooks/useMediaSession"
import { usePlayTracking } from "@/hooks/usePlayTracking"
import { useTour } from "@/hooks/useTour"
import { RAIL_TOURS, railShows } from "@/components/tour/rail-tours"

interface AppShellProps {
  children: ReactNode
}

/**
 * Top-level layout: sticky header + scrollable route content + sticky bottom
 * stack (player bar above bottom nav). Bridges the player to the OS Media
 * Session so audio keeps playing in the background and lock-screen controls
 * work.
 *
 * Owns the boolean state for the fullscreen "Now Playing" sheet — kept here
 * (rather than in PlayerProvider) because it's a UI concern that doesn't
 * affect playback.
 */
export function AppShell({ children }: AppShellProps) {
  useMediaSession()
  usePlayTracking()


  const [fullscreen, setFullscreen] = React.useState(false)
  const [initialPanel, setInitialPanel] = React.useState<"lyrics" | null>(null)
  // Desktop-only: when set, the center column shows this panel inline
  // (Spotify-style) instead of routing through the fullscreen sheet.
  const [desktopPanel, setDesktopPanel] = React.useState<"lyrics" | null>(null)
  // The queue opens as a sheet over whatever page is showing.
  const [queueOpen, setQueueOpen] = React.useState(false)

  const isDesktop = React.useCallback(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches,
    []
  )

  // Where the right rail shows (xl+), "full screen" is its "A tocar" tab:
  // the same cover, lyrics and queue without covering the page. Most tours
  // still walk through the real full-screen player; the ones written for
  // the rail open its tab instead of toggling it.
  const [railTab, setRailTab] = React.useState<RailTab>("users")
  const { activeTourId } = useTour()
  const open = React.useCallback(() => {
    const rail = railShows()
    if (rail && activeTourId === null) {
      setRailTab((tab) => (tab === "playing" ? "users" : "playing"))
      return
    }
    if (rail && activeTourId !== null && RAIL_TOURS.has(activeTourId)) {
      setRailTab("playing")
      return
    }
    setInitialPanel(null)
    setFullscreen(true)
  }, [activeTourId])
  const openQueue = React.useCallback(() => setQueueOpen((v) => !v), [])
  const closeQueue = React.useCallback(() => setQueueOpen(false), [])

  // Escape and the back button close the queue sheet.
  useBackToClose(queueOpen, "queueSheet", closeQueue)
  React.useEffect(() => {
    if (!queueOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setQueueOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [queueOpen])
  const openLyrics = React.useCallback(() => {
    if (isDesktop()) {
      setDesktopPanel("lyrics")
      return
    }
    setInitialPanel("lyrics")
    setFullscreen(true)
  }, [isDesktop])
  const close = React.useCallback(() => setFullscreen(false), [])
  const closeDesktopPanel = React.useCallback(() => setDesktopPanel(null), [])

  // Drop the inline panel if the viewport falls below lg — the layout
  // would otherwise hide the sidebars and leave the panel orphaned.
  React.useEffect(() => {
    if (!desktopPanel) return
    const mq = window.matchMedia("(min-width: 1024px)")
    const onChange = () => {
      if (!mq.matches) setDesktopPanel(null)
    }
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [desktopPanel])

  return (
    <div className="bg-background text-foreground flex min-h-svh flex-col">
      <a
        href="#conteudo"
        // Nowhere to skip to while something covers or replaces the page.
        inert={fullscreen || desktopPanel === "lyrics"}
        onClick={(event) => {
          // Focus only: the hash would add a step to the browser's history.
          event.preventDefault()
          document.getElementById("conteudo")?.focus()
        }}
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-4 py-2 text-sm font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Saltar para o conteúdo
      </a>
      {/* Behind the fullscreen player the page is out of reach: no tab
          stops, no screen-reader browsing into it. */}
      <div
        className="flex min-h-svh flex-1 flex-col lg:flex-row"
        inert={fullscreen}
      >
        <DesktopSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          {desktopPanel === "lyrics" ? (
            <LyricsPanel
              onClose={closeDesktopPanel}
              variant="inline"
              // As tall as the screen above the player bar, so the lyrics
              // scroll in their own box instead of growing the page.
              className="sticky top-0 h-[calc(100svh-6rem)]"
            />
          ) : (
            <>
              <Header />
              <NewSongsBanner />
              <main
                id="conteudo"
                tabIndex={-1}
                className="flex-1 pb-2 outline-none lg:pb-28"
              >{children}</main>
            </>
          )}
        </div>
        <FriendsRail
          tab={railTab}
          onTabChange={setRailTab}
          onOpenLyrics={openLyrics}
          onOpenQueue={openQueue}
        />
      </div>
      {/* Fixed at lg+: in flow, its height would push the full-height side
          rails up at the end of the page. */}
      <div className="sticky inset-x-0 bottom-0 z-20 lg:fixed" inert={fullscreen}>
        <PlayerBar
          onExpand={open}
          onOpenQueue={openQueue}
          onOpenLyrics={openLyrics}
        />
        <BottomNav />
      </div>
      <AnimatePresence>
        {queueOpen ? (
          <BottomSheet
            key="queue"
            open
            onClose={closeQueue}
            ariaLabel="Fila"
            overlayClassName="fixed z-50"
          >
            <QueuePanel onClose={closeQueue} />
          </BottomSheet>
        ) : null}
      </AnimatePresence>
      <FullscreenPlayer
        open={fullscreen}
        onClose={close}
        initialPanel={initialPanel}
      />
      <InstallPrompt />
      <InstallBubble />
      <PrivacyPrompt />
      <KeyboardShortcuts onOpenQueue={openQueue} />
      <Toaster />
    </div>
  )
}
