import * as React from "react"
import type { ReactNode } from "react"

import { BottomNav } from "./bottom-nav"
import { DesktopSidebar } from "./desktop-sidebar"
import { FriendsRail } from "./friends-rail"
import { Header } from "./header"
import { KeyboardShortcuts } from "./keyboard-shortcuts"
import { NewSongsBanner } from "@/components/library/new-songs-banner"
import { InstallBubble } from "@/components/onboarding/install-bubble"
import { InstallPrompt } from "@/components/onboarding/install-prompt"
import { PrivacyPrompt } from "@/components/onboarding/privacy-prompt"
import { FullscreenPlayer } from "@/components/player/fullscreen-player"
import { Toaster } from "@/components/common/toaster"
import { LyricsPanel } from "@/components/player/lyrics-panel"
import { PlayerBar } from "@/components/player/player-bar"
import { useMediaSession } from "@/hooks/useMediaSession"
import { usePlayTracking } from "@/hooks/usePlayTracking"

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
  const [initialPanel, setInitialPanel] = React.useState<
    "queue" | "lyrics" | null
  >(null)
  // Desktop-only: when set, the center column shows this panel inline
  // (Spotify-style) instead of routing through the fullscreen sheet.
  const [desktopPanel, setDesktopPanel] = React.useState<"lyrics" | null>(null)

  const isDesktop = React.useCallback(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches,
    []
  )

  const open = React.useCallback(() => {
    setInitialPanel(null)
    setFullscreen(true)
  }, [])
  const openQueue = React.useCallback(() => {
    setInitialPanel("queue")
    setFullscreen(true)
  }, [])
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
              <main className="flex-1 pb-2">{children}</main>
            </>
          )}
        </div>
        <FriendsRail />
      </div>
      <div className="sticky inset-x-0 bottom-0 z-20" inert={fullscreen}>
        <PlayerBar
          onExpand={open}
          onOpenQueue={openQueue}
          onOpenLyrics={openLyrics}
        />
        <BottomNav />
      </div>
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
