import { supabaseConfigured } from "@/lib/supabase"

/** Tours that show the player in the "A tocar" panel where it's on screen. */
export const RAIL_TOURS: ReadonlySet<string> = new Set(["karaoke"])

/** Whether the "A tocar" panel is on screen (computers, xl+). */
export function railShows(): boolean {
  return (
    supabaseConfigured && window.matchMedia("(min-width: 1280px)").matches
  )
}
