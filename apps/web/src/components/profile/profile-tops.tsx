import * as React from "react"

import { TopArtists } from "@/components/stats/top-artists"
import { TopSongs } from "@/components/stats/top-songs"
import { usePlayer } from "@/hooks/usePlayer"
import type { TopArtist, TopSong } from "@/hooks/useTopStats"

interface ProfileTopsProps {
  /** `null` while loading. */
  topSongs: TopSong[] | null
  topArtists: TopArtist[] | null
  emptySongsMessage: string
  emptyArtistsMessage: string
}

/**
 * A listener's top 5 songs and artists, drawn with the same leaderboard
 * rows as the stats page (medal ranks, count bars, covers, tap to play).
 */
export function ProfileTops({
  topSongs,
  topArtists,
  emptySongsMessage,
  emptyArtistsMessage,
}: ProfileTopsProps) {
  const { songs } = usePlayer()
  const songsById = React.useMemo(
    () => new Map(songs.map((s) => [s.id, s])),
    [songs]
  )
  const songRows = React.useMemo(
    () =>
      topSongs?.map((s) => ({ song_id: s.id, play_count: s.playCount })) ??
      null,
    [topSongs]
  )
  const artistRows = React.useMemo(
    () =>
      topArtists?.map((a) => ({ artist: a.name, play_count: a.playCount })) ??
      null,
    [topArtists]
  )

  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="text-muted-foreground text-xs font-medium">
          Top 5 músicas
        </h2>
        <TopSongs
          rows={songRows}
          loading={songRows === null}
          songsById={songsById}
          emptyMessage={emptySongsMessage}
          placeholders={5}
        />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-muted-foreground text-xs font-medium">
          Top 5 artistas
        </h2>
        <TopArtists
          rows={artistRows}
          loading={artistRows === null}
          emptyMessage={emptyArtistsMessage}
          placeholders={5}
        />
      </section>
    </>
  )
}
