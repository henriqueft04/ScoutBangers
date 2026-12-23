"""
Automatic karaoke sync and instrumental for one song (prototype).

  .venv/bin/python align.py SONG.mp3 LYRICS.txt --out OUT_DIR [--reference REF.json]

1. The instrumental: the "instrumental_balanced" ensemble of audio-separator
   (two RoFormer models), at half precision, saved as OUT_DIR/instrumental.mp3.
   It beat BS-RoFormer, Mel-Band RoFormer Inst V2 and Demucs by ear on a
   studio, a choir and a live song, and half precision sounded the same at
   about twice the speed.
2. The vocals for transcription: Demucs (fast, and what the sync was
   measured with). WhisperX transcribes them (Portuguese) with a time per word.
3. The transcript is matched to the Cancioneiro lines with a fuzzy search
   that lets lines repeat and be skipped, so "(4x)", "(Bis)" and choruses
   written once need no expanding. Each matched line takes the time of its
   first word. Long silences become instrumental breaks.
4. OUT_DIR/lines.json is in the app's format: [{"t": seconds, "text": "..."}].

With --reference (the app's lines of a hand-made sync) it prints how far
the automatic times are from the human ones.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

# ---------------------------------------------------------------- lyrics

_LABEL = r"\[?\s*(?:pr[eé][- ]?)?(?:intro|refr[aã]o|capo|bridge|ponte|instrumental|outro|final|solo|coro|verso|estrofe|interl[uú]dio)(?:\s*\d+)?\s*\]?"
# "Intro:", "[Refrão]:", "Capo: 2" and the rest of a line after them.
LABEL_RE = re.compile(r"^\s*" + _LABEL + r"\s*:", re.I)

REPEAT_RE = re.compile(r"\(\s*(?:\d+\s*x|x\s*\d+|\d+\s*vezes|bis)\s*\)", re.I)


def clean_lyrics(text: str) -> list[str]:
    """The sung lines of a Cancioneiro entry, for display and matching."""
    lines = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if LABEL_RE.match(line) or is_direction(line):
            continue  # "Intro:", "Capo:", "[Refrão] Acapella", "-HOMENS:"
        letters = sum(ch.isalpha() for ch in line)
        if letters < len(line) * 0.4:
            continue  # guitar tab
        if line.startswith("(") and line.endswith(")") and not REPEAT_RE.fullmatch(line):
            continue  # stage direction: "(Ritmo funky)"
        line = REPEAT_RE.sub("", line)
        line = line.replace("…", "").rstrip(" .").strip()
        if line:
            lines.append(line)
    return lines


SECTIONS = {"intro", "refrao", "capo", "bridge", "ponte", "instrumental", "outro", "final",
            "solo", "coro", "verso", "estrofe", "interludio", "pre", "todos", "homens", "mulheres"}
SECTION_EXTRAS = {"acapella", "capella", "cappella", "a", "lento", "rapido", "bis", "x", "vezes", "repetir"}


def is_direction(line: str) -> bool:
    """
    A line that tells the singers what to do rather than what to sing:
    "Refrão", "(REFRÃO)x2", "Refrão (lento)", "[Dedilhado]", "-TODOS:",
    "Estrofe final:". Shown, it would read as if it were sung. A sung word
    with a colon ("Acreditar: que há um lugar…") stays.
    """
    stripped = line.strip()
    if stripped.startswith("[") and stripped.endswith("]"):
        return True
    words = tokens(stripped)
    if not words:
        return False
    if words[0] in SECTIONS and all(
        w in SECTIONS or w in SECTION_EXTRAS or re.fullmatch(r"x?\d+x?", w) for w in words
    ):
        return True
    return False


def tokens(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", text.lower())
    plain = "".join(ch for ch in plain if not unicodedata.combining(ch))
    return re.findall(r"[a-z0-9]+", plain)


# ---------------------------------------------------------------- audio


MODELS = Path(__file__).parent / "models"


def separate(song: Path, out: Path) -> tuple[Path, Path]:
    """vocals.wav (for transcription) and instrumental.mp3, made once and reused."""
    return make_vocals(song, out), make_instrumental(song, out)


def make_vocals(song: Path, out: Path) -> Path:
    """The voices alone, by Demucs (what the sync was measured with)."""
    vocals = out / "htdemucs" / song.stem / "vocals.wav"
    if not vocals.exists():
        subprocess.run(
            [sys.executable, "-m", "demucs", "-n", "htdemucs", "--two-stems", "vocals",
             "-o", str(out), str(song)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    return vocals


def make_instrumental(song: Path, out: Path) -> Path:
    """The song without the voices, tagged like the song (see copy_tags)."""
    instrumental = out / "instrumental.mp3"
    if not instrumental.exists():
        work = out / "separator"

        def run(source: Path) -> None:
            subprocess.run(
                [str(Path(sys.executable).parent / "audio-separator"), str(source),
                 "--ensemble_preset", "instrumental_balanced", "--use_autocast",
                 "--model_file_dir", str(MODELS), "--output_dir", str(work),
                 "--output_format", "MP3", "--single_stem", "Instrumental"],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )

        try:
            run(song)
        except subprocess.CalledProcessError:
            # A damaged frame stops the separator's MP3 decoder (libsndfile)
            # where ffmpeg skips it, as browsers do. Decoded by ffmpeg, the
            # sound keeps the timing listeners hear.
            decoded = out / "decoded.wav"
            subprocess.run(["ffmpeg", "-loglevel", "quiet", "-y", "-i", str(song), str(decoded)],
                           check=True)
            try:
                run(decoded)
            finally:
                decoded.unlink(missing_ok=True)
        made = sorted(work.glob("*Instrumental*.mp3"))
        if not made:
            raise RuntimeError(f"audio-separator made no instrumental in {work}")
        copy_tags(song, made[0], instrumental)
        work.rmdir() if not any(work.iterdir()) else None
    return instrumental


def copy_tags(song: Path, audio: Path, out: Path) -> None:
    """out = audio's sound with all of song's tags (title, artist, album,
    cover art...), so the instrumental shows up exactly like the song.
    Written in the song's own ID3 version: v2.3 keeps only the year of a date."""
    head = song.read_bytes()[:4]
    version = str(head[3]) if head[:3] == b"ID3" and head[3] in (3, 4) else "4"
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", str(audio), "-i", str(song),
         "-map", "0:a", "-map", "1:v?", "-map_metadata", "1", "-c", "copy",
         "-id3v2_version", version, "-disposition:v", "attached_pic", str(out)],
        check=True,
    )
    audio.unlink()


KEEP_MODELS = False
_models: dict = {}


def transcribe(vocals: Path, out: Path) -> list[dict]:
    """Words with start/end seconds, cached in transcript.json."""
    cache = out / "transcript.json"
    if cache.exists():
        return json.loads(cache.read_text())
    import torch
    import whisperx

    device = "cuda" if torch.cuda.is_available() else "cpu"
    audio = whisperx.load_audio(str(vocals))
    # Half precision first; 8-bit weights (about half the memory, nearly the
    # same accuracy) when something else holds part of the GPU.
    # A batch keeps the models loaded between songs (KEEP_MODELS).
    attempts = ["float16", "int8_float16"] if device == "cuda" else ["int8"]
    model = _models.get("asr")
    for compute in attempts:
        try:
            if model is None:
                model = whisperx.load_model("large-v3", device, compute_type=compute, language="pt")
            result = model.transcribe(audio, batch_size=4, language="pt")
            break
        except RuntimeError as error:
            if "out of memory" not in str(error) or compute == attempts[-1]:
                raise
            print(f"GPU short of memory with {compute}, trying smaller weights")
            model = None
            torch.cuda.empty_cache()
    if KEEP_MODELS:
        _models["asr"] = model
    else:
        del model
        torch.cuda.empty_cache()
    if "align" not in _models:
        _models["align"] = whisperx.load_align_model(language_code="pt", device=device)
    align_model, meta = _models["align"]
    if not KEEP_MODELS:
        _models.pop("align")
    aligned = whisperx.align(result["segments"], align_model, meta, audio, device)
    # "phrase": which of Whisper's phrases the word is in, to cut lines by.
    words = [
        {"word": w["word"], "start": round(w["start"], 2), "end": round(w["end"], 2), "phrase": n}
        for n, seg in enumerate(aligned["segments"])
        for w in seg.get("words", [])
        if "start" in w and "end" in w
    ]
    cache.write_text(json.dumps(words, ensure_ascii=False, indent=1))
    return words


# ---------------------------------------------------------------- matching

MIN_SIMILARITY = 0.6
INSTRUMENTAL_GAP = 10.0  # seconds without singing that become a break


def match(lines: list[str], words: list[dict]) -> tuple[list[dict], list[dict]]:
    """
    The lyric lines in the order they are sung, with times: the best way to
    cut the transcript into lyric lines (any line, any number of times, words
    in between may be skipped), found by dynamic programming.
    """
    spoken = [" ".join(tokens(w["word"])) for w in words]
    targets = [(i, " ".join(tokens(line)), len(tokens(line))) for i, line in enumerate(lines)]
    targets = [t for t in targets if t[2] > 0]
    n = len(words)
    best = [0.0] * (n + 1)
    back: list[tuple | None] = [None] * (n + 1)
    for end in range(1, n + 1):
        best[end], back[end] = best[end - 1], None  # skip a word
        for index, target, size in targets:
            low, high = max(1, int(size * 0.5)), int(size * 1.6) + 1
            for length in range(low, min(high, end) + 1):
                start = end - length
                heard = " ".join(s for s in spoken[start:end] if s)
                if not heard:
                    continue
                similarity = SequenceMatcher(None, heard, target, autojunk=False).ratio()
                # Short lines ("no seu lugar") match by chance too easily.
                if similarity < (MIN_SIMILARITY if size > 3 else 0.75):
                    continue
                # Rewards how well, not how often: two half-matches of one
                # sung line must score less than the one full match.
                score = best[start] + size * (2 * similarity - 1)
                if score > best[end]:
                    best[end], back[end] = score, (start, index, similarity)
    found = []
    end = n
    while end > 0:
        step = back[end]
        if step is None:
            end -= 1
            continue
        start, index, similarity = step
        found.append({
            "t": words[start]["start"],
            "end": words[end - 1]["end"],
            "text": lines[index],
            "line": index,
            "words": (start, end),
            "similarity": round(similarity, 2),
        })
        end = start
    found.reverse()

    # The app's format, with a timed blank line where the singing stops.
    out: list[dict] = []
    for i, line in enumerate(found):
        if i > 0 and line["t"] - found[i - 1]["end"] >= INSTRUMENTAL_GAP:
            out.append({"t": round(found[i - 1]["end"] + 0.5, 2), "text": ""})
        out.append({"t": line["t"], "text": line["text"]})
    return out, found


# ---------------------------------------------------------------- report


def compare(auto: list[dict], reference: list[dict]) -> None:
    """For each human line, the automatic line with the same words nearest in time."""
    sung = [x for x in auto if x["text"]]
    errors, missing = [], 0
    for ref in reference:
        if not ref["text"].strip() or ref["t"] is None:
            continue
        key = tokens(ref["text"])
        same = [a for a in sung if SequenceMatcher(None, tokens(a["text"]), key).ratio() > 0.8]
        if not same:
            missing += 1
            continue
        nearest = min(same, key=lambda a: abs(a["t"] - ref["t"]))
        error = abs(nearest["t"] - ref["t"])
        if error > 8:
            missing += 1
        else:
            errors.append(error)
    errors.sort()
    total = len(errors) + missing
    if not errors:
        print(f"reference: 0/{total} lines found")
        return
    median = errors[len(errors) // 2]
    p90 = errors[int(len(errors) * 0.9) - 1 if len(errors) > 1 else 0]
    within = sum(e <= 1.0 for e in errors)
    print(
        f"reference: {len(errors)}/{total} lines found, "
        f"{within} within 1 s, median error {median:.2f} s, 90% within {p90:.2f} s"
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("song", type=Path)
    parser.add_argument("lyrics", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--reference", type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    lines = clean_lyrics(args.lyrics.read_text())
    vocals, instrumental = separate(args.song, args.out)
    words = transcribe(vocals, args.out)
    synced, found = match(lines, words)
    (args.out / "lines.json").write_text(json.dumps(synced, ensure_ascii=False, indent=1))

    used = {f["text"] for f in found}
    print(f"{args.song.name}: {len(words)} words heard, {len(found)} lines placed")
    print(f"  lyric lines never placed: {[l for l in lines if l not in used]}")
    print(f"  instrumental: {instrumental}")
    for f in found:
        print(f"  {f['t']:7.2f}  {f['similarity']:.2f}  {f['text']}")
    if args.reference:
        compare(synced, json.loads(args.reference.read_text()))


if __name__ == "__main__":
    main()
