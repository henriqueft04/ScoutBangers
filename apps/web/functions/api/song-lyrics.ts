import { songLayerHandler } from "./_lib/song-layer"

/** `GET /api/song-lyrics?id=<song id>`: the approved lyrics of a song (see songLayerHandler). */
export const onRequestGet = songLayerHandler("get_song_lyrics")
