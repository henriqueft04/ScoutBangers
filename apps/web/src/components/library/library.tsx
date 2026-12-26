import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import { useAlbums } from "@/hooks/useAlbums"
import { useFavorites } from "@/hooks/useFavorites"
import { useFilteredSongs } from "@/hooks/useFilteredSongs"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { usePlayFromList } from "@/hooks/usePlayFromList"
import { formatCount } from "@/lib/format"
import { usePlayer } from "@/hooks/usePlayer"
import { useSongPlayCounts } from "@/hooks/useSongPlayCounts"
import { useWideLayout } from "@/hooks/useWideLayout"
import { inspectCache } from "@/lib/audio-cache"

import { OneTimeHint } from "@/components/common/one-time-hint"
import { PageTitle } from "@/components/common/page-title"

import { AlbumsStrip } from "./albums-strip"
import { EmptyState } from "./empty-state"
import { SearchInput } from "./search-input"
import { SongList } from "./song-list"
import { SongTable } from "./song-table"
import { SortSelect } from "./sort-select"

type Filter = "all" | "favorites" | "downloaded"

const NO_COUNTS: ReadonlyMap<string, number> = new Map()

/** The table's play counts; only asked for where the table shows. */
function WideSongTable(props: Omit<React.ComponentProps<typeof SongTable>, "playCounts">) {
  const playCounts = useSongPlayCounts()
  return <SongTable {...props} playCounts={playCounts ?? NO_COUNTS} />
}

/**
 * The library view: search input + filtered song list. State is read directly
 * from {@link usePlayer}, so no props are needed. On a wide screen the list
 * is a table, with chips to narrow it to favourites or downloaded songs.
 */
export function Library() {
  const {
    songs,
    search,
    setSearch,
    currentIndex,
    isPlaying,
    loading,
    error,
  } = usePlayer()
  const playFromList = usePlayFromList()

  const debouncedSearch = useDebouncedValue(search, 120)
  const searched = useFilteredSongs(songs, debouncedSearch)
  const albums = useAlbums(songs)
  const [albumKey, setAlbumKey] = React.useState<string | null>(null)
  // The chosen album narrows the search results; one that has since
  // disappeared (e.g. its tags changed) is ignored.
  const album = albums.find((candidate) => candidate.key === albumKey)
  // While searching, only albums with a matching song: a strip of every
  // album above "Nenhuma música corresponde" contradicted the search.
  const visibleAlbums = React.useMemo(() => {
    if (!debouncedSearch.trim()) return albums
    const ids = new Set(searched.map((song) => song.id))
    return albums.filter((candidate) =>
      candidate.songs.some((song) => ids.has(song.id))
    )
  }, [albums, searched, debouncedSearch])
  const wide = useWideLayout()
  const { isFavorite, disabled: favoritesOff } = useFavorites()
  const [chosenFilter, setFilter] = React.useState<Filter>("all")
  // The chips only exist on the wide layout: a narrower window shows all.
  const filter: Filter =
    !wide || (chosenFilter === "favorites" && favoritesOff)
      ? "all"
      : chosenFilter
  const [downloaded, setDownloaded] = React.useState<Set<string> | null>(null)
  React.useEffect(() => {
    if (filter !== "downloaded") return
    let cancelled = false
    const manifest = new Map(songs.map((s) => [s.id, s.modifiedTime]))
    void inspectCache(manifest).then(({ cachedIds }) => {
      if (!cancelled) setDownloaded(cachedIds)
    })
    return () => {
      cancelled = true
    }
  }, [filter, songs])
  const inAlbum = React.useMemo(() => {
    if (!album) return searched
    const ids = new Set(album.songs.map((song) => song.id))
    return searched.filter((song) => ids.has(song.id))
  }, [searched, album])
  const filtered =
    filter === "favorites"
      ? inAlbum.filter((song) => isFavorite(song.id))
      : filter === "downloaded"
        ? inAlbum.filter((song) => downloaded?.has(song.id))
        : inAlbum
  const narrowed = Boolean(search || album || filter !== "all")
  const chips: { value: Filter; label: string }[] = [
    { value: "all", label: "Todas" },
    ...(favoritesOff
      ? []
      : [{ value: "favorites" as const, label: "Favoritas" }]),
    { value: "downloaded", label: "Transferidas" },
  ]
  const listProps = {
    songs: filtered,
    currentIndex:
      currentIndex !== null
        ? filtered.findIndex((song) => song.id === songs[currentIndex]?.id)
        : null,
    isPlaying,
    onPlay: (filteredIndex: number) => {
      const song = filtered[filteredIndex]
      if (song) playFromList(song, filtered)
    },
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pt-3 pb-4 md:px-6 md:pt-4 2xl:max-w-[96rem] 2xl:gap-6 2xl:px-10 2xl:pt-6">
      <PageTitle
        meta={songs.length > 0 ? `${formatCount(songs.length)} músicas` : null}
      >
        Músicas
      </PageTitle>
      {/* Always in reach: stays under the header (and the row kept free for
          the "Instalar" pill, see globals.css) while the list scrolls. That
          row is kept solid there, so songs don't show through above it. */}
      <div
        className="bg-background sticky top-[calc(var(--header-height,3.5rem)+var(--install-pill-row,0px))] z-10 -mx-3 -my-2 flex items-center gap-2 px-3 py-2 md:-mx-6 md:px-6 2xl:-mx-10 2xl:px-10"
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          className="flex-1 2xl:max-w-md"
        />
        {wide ? (
          <div role="group" aria-label="Mostrar" className="flex gap-1.5">
            {chips.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  "h-9 rounded-full border px-3.5 text-sm font-medium transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97]",
                  filter === value
                    ? "bg-foreground text-background border-transparent"
                    : "border-border text-foreground hover:bg-muted"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        <SortSelect className="2xl:ml-auto" />
      </div>

      {visibleAlbums.length > 0 ? (
        <AlbumsStrip
          albums={visibleAlbums}
          selectedKey={album?.key ?? null}
          onSelect={setAlbumKey}
        />
      ) : null}

      {loading && songs.length === 0 ? (
        <EmptyState
          variant="loading"
          title="A carregar músicas"
          message="A buscar as faixas mais recentes da drive…"
        />
      ) : error && songs.length === 0 ? (
        <EmptyState
          variant="error"
          title="Não foi possível carregar as músicas"
          message="Verifica a tua ligação e tenta atualizar."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          variant="empty"
          title={narrowed ? undefined : "Ainda não há músicas"}
          message={
            search
              ? `Nenhuma música corresponde a "${search}".`
              : filter === "favorites"
                ? "Ainda não tens músicas favoritas aqui. Toca no coração de uma música para a guardares."
                : filter === "downloaded"
                  ? "Ainda não transferiste músicas para ouvir sem internet."
                  : album
                    ? "Nenhuma música neste álbum."
                    : "Quando alguém submeter uma música, aparece aqui."
          }
          action={
            narrowed ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("")
                  setAlbumKey(null)
                  setFilter("all")
                }}
                className="text-primary text-sm font-medium underline underline-offset-4"
              >
                {search ? "Limpar pesquisa" : "Ver todas as músicas"}
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
        <OneTimeHint id="swipe-to-queue" touchOnly>
          Desliza uma música para a direita para a pôr na fila.
        </OneTimeHint>
        {wide ? <WideSongTable {...listProps} /> : <SongList {...listProps} />}
        </>
      )}
    </div>
  )
}
