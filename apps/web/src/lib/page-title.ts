const NAME = "ScoutBangers"

/** The routes of App.tsx; `/:` stands for the id or name after the slash. */
const TITLES: Record<string, string> = {
  music: "Músicas",
  playlists: "Playlists",
  "playlists/:": "Playlists",
  profile: "Perfil",
  sobre: "Sobre",
  "u/:": "Perfil",
  "artist/:": "Artista",
  estatisticas: "Estatísticas",
  submit: "Submeter música",
  admin: "Administração",
  wrapped: "Wrapped",
}

/** What the browser tab and a screen reader call the page at `pathname`. */
export function pageTitle(pathname: string): string {
  const [section, id, extra] = pathname.split("/").filter(Boolean)
  if (!section) return NAME
  let title = extra ? undefined : TITLES[id ? `${section}/:` : section]
  if (section === "artist" && title) {
    try {
      title = decodeURIComponent(id)
    } catch {
      /* a malformed link: keep "Artista" */
    }
  }
  return `${title ?? "Página não encontrada"} · ${NAME}`
}
