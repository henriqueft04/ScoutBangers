import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { BarChart3 } from "lucide-react"
import { Link } from "react-router-dom"

import { cn } from "@workspace/ui/lib/utils"

import { FriendsFeed } from "@/components/library/friends-feed"
import { NowPlayingPanel } from "@/components/player/now-playing-panel"
import { supabaseConfigured } from "@/lib/supabase"

/** iOS-like sheet curve: quick to start, long gentle settle. */
const EASE_DRAWER = [0.32, 0.72, 0, 1] as const

export type RailTab = "playing" | "users"

const TABS: { value: RailTab; label: string }[] = [
  { value: "playing", label: "A tocar" },
  { value: "users", label: "Utilizadores" },
]

interface FriendsRailProps {
  tab: RailTab
  onTabChange: (tab: RailTab) => void
  onOpenLyrics: () => void
  onOpenQueue: () => void
}

/**
 * Persistent right rail at xl+, with two tabs: the song that is playing
 * (the desktop's stand-in for the full-screen player) and what other
 * people are listening to, as in Spotify's Friend Activity. Hidden when
 * Supabase isn't configured (the feed is a no-op in that case).
 */
export function FriendsRail({
  tab,
  onTabChange,
  onOpenLyrics,
  onOpenQueue,
}: FriendsRailProps) {
  const reduceMotion = useReducedMotion()
  if (!supabaseConfigured) return null
  const playing = tab === "playing"
  return (
    <aside
      aria-label={playing ? "A tocar agora" : "Atividade dos utilizadores"}
      // One width for both tabs, so switching never moves the page.
      className="bg-background/60 border-border sticky top-0 hidden h-svh w-96 shrink-0 flex-col gap-3 border-l pt-4 xl:flex"
    >
      <div
        role="tablist"
        aria-label="Painel lateral"
        className="bg-foreground/[0.08] mx-4 flex shrink-0 rounded-full p-0.5 text-xs font-semibold"
      >
        {TABS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => onTabChange(value)}
            className={cn(
              "relative h-8 flex-1 rounded-full transition-colors duration-200 focus-visible:ring-ring/50 focus-visible:ring-3 focus-visible:outline-none",
              tab === value
                ? "text-background"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {/* The pill slides to the chosen tab, with the panel below. */}
            {tab === value ? (
              <motion.span
                layoutId="rail-tab-pill"
                aria-hidden
                className="bg-foreground absolute inset-0 rounded-full"
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.35, ease: EASE_DRAWER }
                }
              />
            ) : null}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* Utilizadores stays underneath, keeping its place in the list,
            and "A tocar" slides over it from the screen's edge. */}
        <div
          inert={playing}
          className="absolute inset-0 flex flex-col gap-3 overflow-y-auto px-4 pt-1 pb-28"
        >
          <Link
            to="/estatisticas"
            className="bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80 flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-sm font-semibold shadow-sm transition-colors touch-manipulation"
          >
            <BarChart3 className="size-4" aria-hidden />
            Ver estatísticas
          </Link>
          <FriendsFeed variant="rail" />
        </div>
        <AnimatePresence initial={false}>
          {playing ? (
            <motion.div
              key="playing"
              className="bg-background border-border absolute inset-0 flex flex-col overflow-hidden border-t px-4 pt-3 pb-28 shadow-[-12px_0_32px_rgb(0_0_0/0.18)]"
              initial={reduceMotion ? { opacity: 0 } : { x: "100%" }}
              animate={
                reduceMotion
                  ? { opacity: 1, transition: { duration: 0.15 } }
                  : { x: 0, transition: { duration: 0.4, ease: EASE_DRAWER } }
              }
              // Out a little faster than in: the person is moving on.
              exit={
                reduceMotion
                  ? { opacity: 0, transition: { duration: 0.15 } }
                  : {
                      x: "100%",
                      transition: { duration: 0.28, ease: EASE_DRAWER },
                    }
              }
            >
              <NowPlayingPanel
                onOpenLyrics={onOpenLyrics}
                onOpenQueue={onOpenQueue}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </aside>
  )
}
