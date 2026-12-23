"""
Which model hears our songs best: Qwen3-ASR against the Whisper transcripts
batch.py made, scored on songs whose words we know.

  .venv-qwen/bin/python compare_asr.py [N]

The reference for a song is its Cancioneiro text in the order it is sung,
repeats included (work/batch/<id>/lines-full.json, from reconcile.py), on
the songs reconcile.py rated good. Word error rate = substitutions, missed
and extra words over the reference's words. Qwen hears the song itself,
music and all (what it was trained for); Whisper heard the separated voice.
"""

from __future__ import annotations

import json
import re
import sys
import time
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORK = HERE / "work" / "batch"
# --voice: Qwen hears the separated voice too (htdemucs stems from align.make_vocals).
VOICE = "--voice" in sys.argv


def tokens(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", text.lower())
    plain = "".join(ch for ch in plain if not unicodedata.combining(ch))
    return re.findall(r"[a-z0-9]+", plain)


def errors(reference: list[str], heard: list[str]) -> int:
    previous = list(range(len(heard) + 1))
    for i, word in enumerate(reference, 1):
        current = [i] + [0] * len(heard)
        for j, other in enumerate(heard, 1):
            current[j] = min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (word != other))
        previous = current
    return previous[-1]


def main() -> None:
    count = int(next((a for a in sys.argv[1:] if a.isdigit()), 15))
    rows = [r for r in json.loads((WORK / "reconcile.json").read_text()) if r["verdict"] == "good"]
    # Spread over the range: easy studio songs to hard live and choir ones.
    rows.sort(key=lambda r: r["similarity"])
    step = max(1, len(rows) // count)
    picked = rows[::step][:count]

    import librosa
    import torch
    from qwen_asr import Qwen3ASRModel

    model = Qwen3ASRModel.from_pretrained(
        str(HERE / "models" / "Qwen3-ASR-1.7B"), dtype=torch.bfloat16, device_map="cuda:0", max_new_tokens=512, max_inference_batch_size=4,
    )

    results = []
    for r in picked:
        folder = WORK / r["id"]
        reference = tokens(" ".join(l["text"] for l in json.loads((folder / "lines-full.json").read_text())))
        whisper = tokens(" ".join(w["word"] for w in json.loads((folder / "transcript.json").read_text())))
        started = time.time()
        # Whole songs in one go come back cut short or looping: 30 s pieces.
        source = folder / "song.mp3"
        if VOICE:
            source = next((folder / "htdemucs").glob("*/vocals.wav"))
        audio, rate = librosa.load(str(source), sr=16000, mono=True)
        size = 30 * rate
        pieces = [(audio[i:i + size], rate) for i in range(0, len(audio), size) if len(audio[i:i + size]) > rate]
        out = model.transcribe(audio=pieces, language=["Portuguese"] * len(pieces))
        qwen_text = " ".join(o.text for o in out)
        took = time.time() - started
        (folder / "qwen.txt").write_text(qwen_text)
        qwen = tokens(qwen_text)
        row = {"title": r["title"], "words": len(reference),
               "whisper": round(errors(reference, whisper) / len(reference), 3),
               "qwen": round(errors(reference, qwen) / len(reference), 3), "seconds": round(took)}
        results.append(row)
        print(f"{row['whisper']:6.1%} {row['qwen']:6.1%}  {took:4.0f}s  {r['title']}", flush=True)

    total = sum(r["words"] for r in results)
    for name in ("whisper", "qwen"):
        mean = sum(r[name] * r["words"] for r in results) / total
        print(f"{name}: {mean:.1%} of words wrong over {total} words")
    (WORK / ("compare-asr-voice.json" if VOICE else "compare-asr.json")).write_text(json.dumps(results, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
