import * as React from "react"

import { useAlbums } from "@/hooks/useAlbums"
import { useFilteredSongs } from "@/hooks/useFilteredSongs"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { usePlayFromList } from "@/hooks/usePlayFromList"
import { formatCount } from "@/lib/format"
import { usePlayer } from "@/hooks/usePlayer"

import { OneTimeHint } from "@/components/common/one-time-hint"
import { PageTitle } from "@/components/common/page-title"

import { AlbumsStrip } from "./albums-strip"
import { EmptyState } from "./empty-state"
import { SearchInput } from "./search-input"
import { SongList } from "./song-list"
import { SortSelect } from "./sort-select"

/**
 * The library view: search input + filtered song list. State is read directly
 * from {@link usePlayer}, so no props are needed.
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
  const filtered = React.useMemo(() => {
    if (!album) return searched
    const ids = new Set(album.songs.map((song) => song.id))
    return searched.filter((song) => ids.has(song.id))
  }, [searched, album])

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pt-3 pb-4 md:px-6 md:pt-4">
      <PageTitle
        meta={songs.length > 0 ? `${formatCount(songs.length)} músicas` : null}
      >
        Músicas
      </PageTitle>
      <div className="flex items-center gap-2">
        <SearchInput value={search} onChange={setSearch} className="flex-1" />
        <SortSelect />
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
          title={search || album ? undefined : "Ainda não há músicas"}
          message={
            search
              ? `Nenhuma música corresponde a "${search}".`
              : album
                ? "Nenhuma música neste álbum."
                : "Quando alguém submeter uma música, aparece aqui."
          }
          action={
            search || album ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("")
                  setAlbumKey(null)
                }}
                className="text-primary text-sm font-medium underline underline-offset-4"
              >
                Limpar pesquisa
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
        <OneTimeHint id="swipe-to-queue" touchOnly>
          Desliza uma música para a direita para a pôr na fila.
        </OneTimeHint>
        <SongList
          songs={filtered}
          currentIndex={
            currentIndex !== null
              ? filtered.findIndex((song) => song.id === songs[currentIndex]?.id)
              : null
          }
          isPlaying={isPlaying}
          onPlay={(filteredIndex) => {
            const song = filtered[filteredIndex]
            if (song) playFromList(song, filtered)
          }}
        />
        </>
      )}
    </div>
  )
}
