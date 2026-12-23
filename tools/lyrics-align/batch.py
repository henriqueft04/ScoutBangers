"""
The whole catalogue: an instrumental for every song, and an automatic sync
for every song with Cancioneiro lyrics.

  .venv/bin/python batch.py [--pass instrumentals|syncs|all] [--limit N]

Pass 1, instrumentals: each song is downloaded from the audio bucket, its
instrumental made (align.make_instrumental, tagged like the song) and
uploaded to the Drive "Instrumentais" folder (publish.py), from where the
sync worker publishes it to the app. Songs that already have one on Drive
are skipped.

Pass 2, syncs: for the songs the app finds Cancioneiro lyrics for (see
map-lyrics.mjs), the voices are separated, transcribed and matched to the
lyrics. Each sync is saved as work/batch/<id>/lines.json with a score, and
listed in work/batch/syncs.json, best first. Nothing goes into the app's
database: these are for review.

The passes are separate so the separator and Whisper never share the GPU,
and Whisper stays loaded across songs. Everything is resumable: progress is
kept in work/batch/state.json, so a crash or a restart picks up where it
stopped. One line per song goes to work/batch/batch.log.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import time
import traceback
import urllib.request
from pathlib import Path

import align
import publish

HERE = Path(__file__).resolve().parent
WORK = HERE / "work" / "batch"
AUDIO = "https://audio.scoutbangers.com"
STATE = WORK / "state.json"
LOG = WORK / "batch.log"


def log(message: str) -> None:
    line = f"{time.strftime('%H:%M:%S')} {message}"
    print(line, flush=True)
    with LOG.open("a") as f:
        f.write(line + "\n")


def load_state() -> dict:
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save_state(state: dict) -> None:
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1))
    tmp.replace(STATE)


def fetch_json(url: str):
    request = urllib.request.Request(url, headers={"User-Agent": "scoutbangers-batch"})
    with urllib.request.urlopen(request) as response:
        return json.load(response)


def download(song_id: str, target: Path) -> Path:
    if not target.exists():
        request = urllib.request.Request(f"{AUDIO}/{song_id}", headers={"User-Agent": "scoutbangers-batch"})
        with urllib.request.urlopen(request) as response:
            target.with_suffix(".part").write_bytes(response.read())
        target.with_suffix(".part").replace(target)
    return target


class Drive:
    """publish.py's Drive access, with the token renewed before it expires."""

    def __init__(self) -> None:
        self.env = publish.read_env()
        self.token_at = 0.0
        self.token = ""
        self.folder = publish.instrumentals_folder(self.fresh_token(), self.env["DRIVE_FOLDER_ID"])

    def fresh_token(self) -> str:
        if time.time() - self.token_at > 45 * 60:
            self.token = publish.access_token(self.env)
            self.token_at = time.time()
        return self.token

    def songs_with_instrumental(self) -> set[str]:
        files = publish.find_files(self.fresh_token(), f"'{self.folder}' in parents",
                                   fields="id,name,appProperties")
        return {f["appProperties"]["songId"] for f in files if f.get("appProperties", {}).get("songId")}

    def upload(self, song: dict, file: Path) -> None:
        token = self.fresh_token()
        existing = publish.find_files(
            token,
            f"'{self.folder}' in parents and appProperties has {{ key='songId' and value='{song['id']}' }}",
        )
        metadata = {
            "name": f"{song['title']} (Instrumental).mp3",
            "mimeType": "audio/mpeg",
            "appProperties": {"songId": song["id"], "madeFrom": song["modifiedTime"]},
        }
        if existing:
            publish.upload(token, file=file, metadata=metadata, replace=existing[0]["id"])
        else:
            publish.upload(token, file=file, metadata={**metadata, "parents": [self.folder]}, replace=None)


def instrumentals(songs: list[dict], state: dict, limit: int | None) -> None:
    drive = Drive()
    on_drive = drive.songs_with_instrumental()
    todo = [s for s in songs
            if s["id"] not in on_drive and state.get(s["id"], {}).get("instrumental") != "uploaded"]
    log(f"instrumentals: {len(on_drive)} already on Drive, {len(todo)} to make")
    for n, song in enumerate(todo[:limit] if limit else todo, 1):
        entry = state.setdefault(song["id"], {"title": song["title"]})
        out = WORK / song["id"]
        out.mkdir(parents=True, exist_ok=True)
        started = time.time()
        try:
            source = download(song["id"], out / "song.mp3")
            made = align.make_instrumental(source, out)
            drive.upload(song, made)
            entry["instrumental"] = "uploaded"
            entry.pop("instrumental_error", None)
            log(f"[{n}/{len(todo)}] instrumental {song['title']} ({time.time() - started:.0f}s)")
        except Exception as error:  # one bad song mustn't stop the batch
            entry["instrumental"] = "failed"
            entry["instrumental_error"] = str(error)[:300]
            log(f"[{n}/{len(todo)}] FAILED instrumental {song['title']}: {error}")
            with LOG.open("a") as f:
                f.write(traceback.format_exc())
        save_state(state)


def score(lines: list[str], found: list[dict]) -> dict:
    """How much of the lyrics were placed, and how well they matched."""
    wanted = set(lines)
    placed = {f["text"] for f in found} & wanted
    mean = sum(f["similarity"] for f in found) / len(found) if found else 0.0
    coverage = len(placed) / len(wanted) if wanted else 0.0
    verdict = "good" if coverage >= 0.8 and mean >= 0.85 else "review"
    return {"coverage": round(coverage, 2), "similarity": round(mean, 2),
            "placed": len(placed), "lines": len(wanted), "verdict": verdict}


def syncs(songs: list[dict], state: dict, lyrics: dict[str, str], limit: int | None) -> None:
    """In two stages, so Demucs and Whisper never share the GPU: the voices
    of every song first, then Whisper, loaded once, for all of them."""
    def needs_sync(song: dict) -> bool:
        done = state.get(song["id"], {}).get("sync")
        return song["id"] in lyrics and (done is None or done.get("verdict") == "failed")

    todo = [s for s in songs if needs_sync(s)]
    todo = todo[:limit] if limit else todo
    log(f"syncs: {len(lyrics)} songs have lyrics, {len(todo)} to sync")

    voiced = []
    for n, song in enumerate(todo, 1):
        out = WORK / song["id"]
        out.mkdir(parents=True, exist_ok=True)
        try:
            source = download(song["id"], out / "song.mp3")
            voiced.append((song, align.make_vocals(source, out)))
        except Exception as error:
            fail_sync(state, song, f"[{n}/{len(todo)}] FAILED voices", error)
    log(f"syncs: voices ready for {len(voiced)} songs")

    # Whisper is loaded fresh for each song: kept between songs, its memory
    # grew until a long song ran the 8 GB GPU out (and broke CUDA for the rest).
    align.KEEP_MODELS = False
    for n, (song, vocals) in enumerate(voiced, 1):
        entry = state.setdefault(song["id"], {"title": song["title"]})
        out = WORK / song["id"]
        started = time.time()
        try:
            lines = align.clean_lyrics(lyrics[song["id"]])
            words = align.transcribe(vocals, out)
            synced, found = align.match(lines, words)
            (out / "lines.json").write_text(json.dumps(synced, ensure_ascii=False, indent=1))
            entry["sync"] = score(lines, found)
            subprocess.run(["rm", "-rf", str(out / "htdemucs")], check=False)
            s = entry["sync"]
            log(f"[{n}/{len(voiced)}] sync {song['title']}: {s['placed']}/{s['lines']} lines, "
                f"similarity {s['similarity']}, {s['verdict']} ({time.time() - started:.0f}s)")
        except Exception as error:
            fail_sync(state, song, f"[{n}/{len(voiced)}] FAILED sync", error)
        save_state(state)
    write_sync_report(songs, state)


def fail_sync(state: dict, song: dict, label: str, error: Exception) -> None:
    entry = state.setdefault(song["id"], {"title": song["title"]})
    entry["sync"] = {"verdict": "failed", "error": str(error)[:300]}
    log(f"{label} {song['title']}: {error}")
    with LOG.open("a") as f:
        f.write(traceback.format_exc())
    save_state(state)


def write_sync_report(songs: list[dict], state: dict) -> None:
    titles = {s["id"]: s["title"] for s in songs}
    rows = [{"id": i, "title": titles.get(i, e.get("title")), **e["sync"]}
            for i, e in state.items() if "sync" in e]
    order = {"good": 0, "review": 1, "failed": 2}
    rows.sort(key=lambda r: (order.get(r["verdict"], 3), -r.get("coverage", 0)))
    (WORK / "syncs.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pass", dest="which", choices=["instrumentals", "syncs", "all"], default="all")
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)

    songs = fetch_json("https://scoutbangers.com/api/songs")
    (WORK / "songs.json").write_text(json.dumps(songs, ensure_ascii=False))
    lyrics_payload = fetch_json("https://scoutbangers.com/api/lyrics")
    (WORK / "lyrics.json").write_text(json.dumps(lyrics_payload, ensure_ascii=False))
    mapped = subprocess.run(
        ["node", str(HERE / "map-lyrics.mjs"), str(WORK / "songs.json"), str(WORK / "lyrics.json")],
        capture_output=True, text=True, check=True, cwd=HERE,
    )
    lyrics = json.loads(mapped.stdout)

    state = load_state()
    log(f"batch: {len(songs)} songs, {len(lyrics)} with lyrics, pass {args.which}")
    if args.which in ("instrumentals", "all"):
        instrumentals(songs, state, args.limit)
    if args.which in ("syncs", "all"):
        syncs(songs, state, lyrics, args.limit)
    log("batch: done")


if __name__ == "__main__":
    main()
