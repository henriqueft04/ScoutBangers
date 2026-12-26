import * as React from "react"
import { Heart } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

import { SignInDialog } from "@/components/auth/sign-in-dialog"
import { useFavorites } from "@/hooks/useFavorites"
import { supabaseConfigured } from "@/lib/supabase"
import { toast } from "@/lib/toast"

import { AddToPlaylistDialog } from "./add-to-playlist-dialog"

interface FavoriteButtonProps {
  songId: string
  /** In lists, so each button says which song it is for. */
  songTitle?: string
  className?: string
  size?: "sm" | "md" | "lg"
  /** When true, stops the click from bubbling to a parent card/row. */
  stopPropagation?: boolean
}

/**
 * Heart button. Filled when the song is favorited, outlined otherwise.
 * A tap toggles Favoritos and says so in a toast: after liking, the toast
 * offers "Outra playlist" for the picker; after unliking, "Desfazer".
 * Signed out, it opens the sign-in dialog. Clicks never bubble to parent
 * rows, so liking a song doesn't start it.
 */
export function FavoriteButton({
  songId,
  songTitle,
  className,
  size = "md",
  stopPropagation = true,
}: FavoriteButtonProps) {
  const { isFavorite, toggle, disabled } = useFavorites()
  const [signInOpen, setSignInOpen] = React.useState(false)
  const [addOpen, setAddOpen] = React.useState(false)
  const [justLiked, setJustLiked] = React.useState(false)
  const fav = isFavorite(songId)
  // One small pop when a song is liked. Unliking stays instant: there's
  // nothing to celebrate.
  const [popping, setPopping] = React.useState(false)

  const iconSize = size === "sm" ? "size-4" : size === "lg" ? "size-7" : "size-5"
  const buttonSize = size === "sm" ? "size-7" : size === "lg" ? "size-12" : "size-9"

  return (
    <>
      <button
        type="button"
        aria-label={[
          fav ? "Remover" : "Guardar",
          songTitle,
          fav ? "dos Favoritos" : "nos Favoritos",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-pressed={fav}
        onClick={async (event) => {
          if (stopPropagation) event.stopPropagation()
          if (disabled) {
            if (supabaseConfigured) setSignInOpen(true)
            return
          }
          if (!fav) setPopping(true)
          if (!(await toggle(songId))) {
            setPopping(false)
            return
          }
          if (!fav) {
            toast("Guardada em Favoritos", undefined, {
              action: {
                label: "Outra playlist",
                onClick: () => {
                  setJustLiked(true)
                  setAddOpen(true)
                },
              },
            })
          } else {
            toast("Removida dos Favoritos", undefined, {
              action: { label: "Desfazer", onClick: () => void toggle(songId) },
            })
          }
        }}
        className={cn(
          "touch-target touch-manipulation inline-flex shrink-0 items-center justify-center rounded-full transition-[color,transform] duration-150 active:scale-90",
          "focus-visible:ring-ring/40 focus-visible:ring-2 focus-visible:outline-none",
          buttonSize,
          fav
            ? "text-primary hover:text-primary"
            : "text-muted-foreground hover:text-foreground",
          className
        )}
      >
        <Heart
          className={cn(iconSize, fav && "fill-current", fav && popping && "animate-heart-pop")}
          strokeWidth={fav ? 2 : 1.75}
          onAnimationEnd={() => setPopping(false)}
        />
      </button>
      <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
      <AddToPlaylistDialog
        open={addOpen}
        songId={songId}
        justFavorited={justLiked}
        onClose={() => setAddOpen(false)}
      />
    </>
  )
}
