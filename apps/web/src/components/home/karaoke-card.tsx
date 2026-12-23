import { InstrumentalModeSegments } from "@/components/player/instrumental-button"

/**
 * Home, wide screens: says that songs now have synced lyrics and a version
 * without the voices, with the switch for the latter right there. It sets
 * the same mode as the player's own switch.
 */
export function KaraokeCard() {
  return (
    <section
      aria-labelledby="karaoke-card-title"
      className="border-border bg-card flex flex-col justify-center gap-2.5 rounded-2xl border px-6 py-5"
    >
      <h2
        id="karaoke-card-title"
        className="font-heading text-foreground text-lg font-bold tracking-tight"
      >
        Agora com karaoke e instrumental
      </h2>
      <p className="text-muted-foreground text-sm text-pretty">
        Canta com a letra sincronizada e ouve as músicas sem a voz.
      </p>
      <div className="mt-0.5 self-start">
        <InstrumentalModeSegments thumbId="home-instrumental-thumb" />
      </div>
    </section>
  )
}
