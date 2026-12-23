"""
Draft lyrics for the songs with no Cancioneiro entry: what Whisper hears,
cut into timed lines, for a person to correct before anyone sees it.

  .venv/bin/python drafts.py transcribe   # GPU, about 30 s a song
  .venv/bin/python drafts.py lines        # transcripts -> drafts, instant

transcribe: the voices of every song first (Demucs), then Whisper, loaded
fresh for each song (kept loaded, it ran the 8 GB GPU out of memory in the
batch). Resumable: a song with a transcript.json is done.

lines: each transcript becomes work/batch/<id>/draft.json in the app's
format, cut at Whisper's phrases, long pauses and the line length lyrics
usually have, with a timed blank where the singing stops for a while.
Songs where almost nothing was heard (instrumentals) get no draft.
drafts.json lists them all; Whisper gets about 1 word in 5 wrong.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import time
from pathlib import Path

import align

WORK = Path(__file__).resolve().parent / "work" / "batch"
LOG = WORK / "drafts.log"

MIN_WORDS = 25  # fewer heard: an instrumental, or Whisper hearing the music
MAX_LINE_WORDS = 9
LINE_PAUSE = 0.8  # seconds of silence that end a line
# What Whisper writes over music with nobody singing: subtitle credits and
# sign-offs from the videos it learnt from.
NOISE = re.compile(r"^\W*(?:tchau|(?:m[uú]sica\W*)+|obrigad[oa]|(?:e a[ií]\W*)+|legendas?\b.*)\W*$", re.I)


def log(message: str) -> None:
    line = f"{time.strftime('%H:%M:%S')} {message}"
    print(line, flush=True)
    with LOG.open("a") as f:
        f.write(line + "\n")


def songs_without_lyrics() -> list[dict]:
    songs = json.loads((WORK / "songs.json").read_text())
    lyrics = json.loads((WORK / "lyrics-map.json").read_text())
    return [s for s in songs if s["id"] not in lyrics]


def transcribe() -> None:
    todo = [s for s in songs_without_lyrics() if not (WORK / s["id"] / "transcript.json").exists()]
    log(f"drafts: {len(todo)} songs to transcribe")
    voiced = []
    for n, song in enumerate(todo, 1):
        out = WORK / song["id"]
        try:
            voiced.append((song, align.make_vocals(out / "song.mp3", out)))
        except Exception as error:
            log(f"[{n}/{len(todo)}] FAILED voices {song['title']}: {error}")
    log(f"drafts: voices ready for {len(voiced)} songs")
    align.KEEP_MODELS = False
    for n, (song, vocals) in enumerate(voiced, 1):
        out = WORK / song["id"]
        started = time.time()
        try:
            words = align.transcribe(vocals, out)
            log(f"[{n}/{len(voiced)}] {len(words)} words, {time.time() - started:.0f}s  {song['title']}")
        except Exception as error:
            log(f"[{n}/{len(voiced)}] FAILED transcribe {song['title']}: {error}")
        subprocess.run(["rm", "-rf", str(out / "htdemucs")], check=False)
    log("drafts: transcribed")


def cut_lines(words: list[dict]) -> list[dict]:
    lines: list[dict] = []
    current: list[dict] = []

    def close() -> None:
        if current:
            text = " ".join(w["word"].strip() for w in current).strip()
            text = text[:1].upper() + text[1:]
            lines.append({"t": current[0]["start"], "end": current[-1]["end"], "text": text.rstrip(",;")})
            current.clear()

    for word in words:
        if current:
            last = current[-1]
            if (word.get("phrase") != last.get("phrase")
                    or word["start"] - last["end"] >= LINE_PAUSE
                    or last["word"].rstrip().endswith((".", "!", "?"))
                    or len(current) >= MAX_LINE_WORDS):
                close()
        current.append(word)
    close()

    lines = [line for line in lines if not NOISE.match(line["text"])]
    out: list[dict] = []
    for i, line in enumerate(lines):
        if i > 0 and line["t"] - lines[i - 1]["end"] >= align.INSTRUMENTAL_GAP:
            out.append({"t": round(lines[i - 1]["end"] + 0.5, 2), "text": ""})
        out.append({"t": round(line["t"], 2), "text": line["text"][:200]})
    return out


def make_lines() -> None:
    rows = []
    for song in songs_without_lyrics():
        transcript = WORK / song["id"] / "transcript.json"
        if not transcript.exists():
            continue
        words = json.loads(transcript.read_text())
        row = {"id": song["id"], "title": song["title"], "words": len(words)}
        if len(words) < MIN_WORDS:
            row["draft"] = False
        else:
            lines = cut_lines(words)
            (WORK / song["id"] / "draft.json").write_text(json.dumps(lines, ensure_ascii=False, indent=1))
            row.update(draft=True, lines=sum(1 for l in lines if l["text"]))
        rows.append(row)
    rows.sort(key=lambda r: (not r["draft"], r["title"]))
    (WORK / "drafts.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    made = [r for r in rows if r["draft"]]
    print(f"{len(made)} drafts, {len(rows) - len(made)} songs with too little singing")


if __name__ == "__main__":
    {"transcribe": transcribe, "lines": make_lines}[sys.argv[1]]()
