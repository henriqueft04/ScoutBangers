import { songLayerHandler } from "./_lib/song-layer"

/** `GET /api/song-chords?id=<song id>`: the approved chords of a song (see songLayerHandler). */
export const onRequestGet = songLayerHandler("get_song_chords")
