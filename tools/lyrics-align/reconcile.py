"""
Checks each automatic sync against its Cancioneiro lyrics, the Cancioneiro
winning wherever the two disagree.

  .venv/bin/python reconcile.py

For every song batch.py synced (work/batch), from the saved transcript:

- Cancioneiro lines the matcher never found are put back where the
  Cancioneiro has them, timed from the stretch of singing that sounds most
  like them, or else between their neighbours. A lyric shown in the app is
  then always the whole Cancioneiro text.
- Lines matched with different words keep the Cancioneiro's wording; what
  was heard is listed, to spot typos in either.
- Singing that matches no Cancioneiro line is not shown, only listed: it may
  be a verse the Cancioneiro lacks, or Whisper hearing words in the music.

Writes work/batch/<id>/lines-full.json, work/batch/reconcile.json (every
song, worst first), work/batch/reconcile.md (to read) and auto-syncs.sql
(the songs good enough to go straight in).
"""

from __future__ import annotations

import json
from difflib import SequenceMatcher
from pathlib import Path

import align

WORK = Path(__file__).resolve().parent / "work" / "batch"
KEEP_SONG = "Sentido Novo - Live"  # synced by hand: never replaced

# Singing that no lyric line covers, worth listing: at least this many words.
EXTRA_MIN_WORDS = 4
# A put-back line takes the time of an unclaimed stretch this similar.
PUT_BACK_SIMILARITY = 0.4
# Straight into the app: this share of the Cancioneiro heard, matched this well.
GOOD_COVERAGE = 0.8
GOOD_SIMILARITY = 0.85


def plain(words: list[dict]) -> str:
    return " ".join(t for w in words for t in align.tokens(w["word"]))


def unclaimed(words: list[dict], found: list[dict]) -> list[tuple[int, int]]:
    """Runs of transcript words no matched line covers."""
    runs, cursor = [], 0
    for f in found:
        start, end = f["words"]
        if start > cursor:
            runs.append((cursor, start))
        cursor = end
    if cursor < len(words):
        runs.append((cursor, len(words)))
    return runs


def best_stretch(line: str, words: list[dict], run: tuple[int, int]) -> tuple[float, int] | None:
    """The most similar stretch of a run to a line: (similarity, first word)."""
    target = " ".join(align.tokens(line))
    size = len(target.split())
    best = None
    for start in range(run[0], run[1]):
        for length in range(max(1, size // 2), int(size * 1.6) + 2):
            end = start + length
            if end > run[1]:
                break
            heard = plain(words[start:end])
            if not heard:
                continue
            similarity = SequenceMatcher(None, heard, target, autojunk=False).ratio()
            if best is None or similarity > best[0]:
                best = (similarity, start)
    return best


def reconcile(lines: list[str], words: list[dict]) -> dict:
    _, found = align.match(lines, words)
    # The Cancioneiro writes a chorus out each time; the matcher labels every
    # time it is sung with its first copy. A line counts as heard when any
    # line with the same words was.
    first: dict[str, int] = {}
    same = [first.setdefault(" ".join(align.tokens(line)), i) for i, line in enumerate(lines)]
    heard_lines = {same[f["line"]] for f in found}
    runs = unclaimed(words, found)

    # Every sung line, in sung order, with its time.
    sung = [{"t": f["t"], "end": f["end"], "line": f["line"], "text": f["text"], "how": "heard"}
            for f in found]

    put_back = []
    for index, line in enumerate(lines):
        if same[index] in heard_lines or not align.tokens(line):
            continue
        # Where it belongs: after the first time the Cancioneiro line before it
        # was sung, before the next line the Cancioneiro has after it.
        before = next((i for i in range(index - 1, -1, -1)
                       if any(same[s["line"]] == same[i] for s in sung)), None)
        after_pos = 0
        if before is not None:
            after_pos = next(p for p, s in enumerate(sung) if same[s["line"]] == same[before]) + 1
        low = sung[after_pos - 1]["end"] if after_pos > 0 else 0.0
        high = sung[after_pos]["t"] if after_pos < len(sung) else low + 4.0

        # The unclaimed singing in that window that sounds most like it.
        when, how = None, "placed between its neighbours"
        candidates = [r for r in runs if words[r[0]]["start"] >= low - 0.5 and words[r[1] - 1]["end"] <= high + 0.5]
        scored = [s for s in (best_stretch(line, words, r) for r in candidates) if s]
        if scored:
            similarity, start = max(scored)
            if similarity >= PUT_BACK_SIMILARITY:
                when, how = words[start]["start"], f"timed from what was heard ({similarity:.2f})"
        if when is None:
            if high - low >= 1.5:
                when = round(low + (high - low) / 2, 2)
            elif after_pos > 0:
                # No gap to sit in: it takes the second half of the line before,
                # rather than flashing past in the hundredth of a second between.
                previous = sung[after_pos - 1]
                when = round(previous["t"] + (previous["end"] - previous["t"]) / 2, 2)
                previous["end"] = when
            else:
                when = low
        sung.insert(after_pos, {"t": when, "end": when, "line": index, "text": line, "how": how})
        heard_lines.add(index)
        put_back.append({"text": line, "at": round(when, 2), "how": how})

    # Times only go forward: a put-back line squeezed by its neighbours keeps order.
    for i in range(1, len(sung)):
        if sung[i]["t"] < sung[i - 1]["t"]:
            sung[i]["t"] = sung[i - 1]["t"]

    out: list[dict] = []
    for i, s in enumerate(sung):
        if i > 0 and s["t"] - sung[i - 1]["end"] >= align.INSTRUMENTAL_GAP:
            out.append({"t": round(sung[i - 1]["end"] + 0.5, 2), "text": ""})
        out.append({"t": round(s["t"], 2), "text": s["text"]})

    differs = []
    for f in found:
        if f["similarity"] < 0.9:
            start, end = f["words"]
            differs.append({"at": f["t"], "cancioneiro": f["text"],
                            "heard": " ".join(w["word"].strip() for w in words[start:end])})

    extra = []
    for run in runs:
        if run[1] - run[0] >= EXTRA_MIN_WORDS:
            extra.append({"at": words[run[0]]["start"],
                          "heard": " ".join(w["word"].strip() for w in words[run[0]:run[1]])})

    wanted = {same[i] for i, line in enumerate(lines) if align.tokens(line)}
    matched = {same[f["line"]] for f in found}
    coverage = len(matched & wanted) / len(wanted) if wanted else 0.0
    similarity = sum(f["similarity"] for f in found) / len(found) if found else 0.0
    return {"lines": out, "coverage": round(coverage, 2), "similarity": round(similarity, 2),
            "heard": len(matched & wanted), "total": len(wanted),
            "put_back": put_back, "differs": differs, "extra": extra}


def verdict(r: dict) -> str:
    if r["coverage"] < 0.4:
        return "wrong lyrics?"
    if r["coverage"] >= GOOD_COVERAGE and r["similarity"] >= GOOD_SIMILARITY:
        return "good"
    return "review"


def main() -> None:
    songs = {s["id"]: s for s in json.loads((WORK / "songs.json").read_text())}
    lyrics = json.loads((WORK / "lyrics-map.json").read_text())
    rows = []
    for song_id, text in lyrics.items():
        transcript = WORK / song_id / "transcript.json"
        if not transcript.exists():
            continue
        lines = align.clean_lyrics(text)
        r = reconcile(lines, json.loads(transcript.read_text()))
        (WORK / song_id / "lines-full.json").write_text(json.dumps(r.pop("lines"), ensure_ascii=False, indent=1))
        rows.append({"id": song_id, "title": songs[song_id]["title"], "verdict": verdict(r), **r})
        print(f"{rows[-1]['verdict']:13} {r['heard']:>3}/{r['total']:<3} {r['similarity']:.2f}  "
              f"+{len(r['put_back'])} put back, {len(r['differs'])} differ, {len(r['extra'])} extra  {rows[-1]['title']}")

    order = {"wrong lyrics?": 0, "review": 1, "good": 2}
    rows.sort(key=lambda r: (order[r["verdict"]], r["coverage"]))
    (WORK / "reconcile.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    write_markdown(rows)
    write_sql(rows)


def write_markdown(rows: list[dict]) -> None:
    out = ["# Automatic syncs against the Cancioneiro", "",
           "The Cancioneiro wins: its lines are what the app shows. Lines put back were",
           "not found in the recording; differences and extra singing are for checking.", ""]
    for r in rows:
        out += [f"## {r['title']}", "",
                f"**{r['verdict']}**: {r['heard']} of {r['total']} Cancioneiro lines heard, "
                f"similarity {r['similarity']}.", ""]
        if r["put_back"]:
            out.append("Put back (not found in the recording):")
            out += [f"- {p['at']:.0f}s: {p['text']} ({p['how']})" for p in r["put_back"]]
            out.append("")
        if r["differs"]:
            out.append("Sung differently (Cancioneiro kept):")
            out += [f"- {d['at']:.0f}s: Cancioneiro \"{d['cancioneiro']}\", heard \"{d['heard']}\"" for d in r["differs"]]
            out.append("")
        if r["extra"]:
            out.append("Sung but not in the Cancioneiro (not shown):")
            out += [f"- {e['at']:.0f}s: \"{e['heard']}\"" for e in r["extra"]]
            out.append("")
    (WORK / "reconcile.md").write_text("\n".join(out))


def write_sql(rows: list[dict]) -> None:
    good = [r for r in rows if r["verdict"] == "good" and r["title"] != KEEP_SONG]
    out = ["-- Automatic karaoke syncs (tools/lyrics-align): every Cancioneiro line,",
           "-- timed from the recording, for the songs where at least 80% of the lines",
           "-- were heard at 0.85+ similarity. Songs that already have lyrics are left",
           "-- as they are. Safe to run more than once.",
           "insert into public.song_lyrics (song_id, lines) values"]
    values = []
    for r in good:
        lines = json.loads((WORK / r["id"] / "lines-full.json").read_text())
        assert valid(lines), r["title"]
        text = json.dumps(lines, ensure_ascii=False, separators=(",", ":")).replace("'", "''")
        title = r["title"].replace("\n", " ")
        values.append(f"  -- {title} ({r['heard']}/{r['total']}, {len(r['put_back'])} put back)\n"
                      f"  ('{r['id']}', '{text}'::jsonb)")
    out.append(",\n".join(values))
    out.append("on conflict (song_id) do nothing;")
    (WORK / "auto-syncs.sql").write_text("\n".join(out) + "\n")
    print(f"\nauto-syncs.sql: {len(values)} songs")


def valid(lines: list[dict]) -> bool:
    """The database's lyrics_lines_kind(...) = 'synced', checked before it runs."""
    if not 1 <= len(lines) <= 300 or len(json.dumps(lines)) >= 200000:
        return False
    last, sung = 0.0, 0
    for line in lines:
        t = line.get("t")
        if not isinstance(line.get("text"), str) or len(line["text"]) > 200:
            return False
        if t is not None:
            if t < last or not 0 <= t <= 3600:
                return False
            last = t
        if line["text"].strip():
            sung += 1
            if t is None:
                return False
    return sung > 0


if __name__ == "__main__":
    main()
