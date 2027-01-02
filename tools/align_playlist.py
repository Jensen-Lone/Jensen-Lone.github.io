#!/usr/bin/env python3
"""Generate reviewable LRC drafts for playlist songs, reusing one Whisper model."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

try:
    from tools.align_lyrics import align_with_model
except ModuleNotFoundError:
    # Direct execution puts tools/ (not the repository root) on sys.path.
    from align_lyrics import align_with_model


MANUAL_REVIEW_SONGS = {
    24: {
        "reason": (
            "Forced alignment could not place three consecutive mixed-language lines "
            "(English/Japanese) in the supplied audio. Verify the lyric/audio match and "
            "review those lines manually; no timestamps were fabricated."
        ),
        "failed_lines": [
            {"line": 26, "text": "I’ll leave my song with you"},
            {"line": 27, "text": "このメロディーが"},
            {"line": 28, "text": "Guide you through"},
        ],
    },
    38: {
        "reason": (
            "The previous alignment reached the end of the 261.921s audio with "
            "36 words still unaligned; final lyric lines 57-59 had zero-duration timestamps. "
            "Verify whether the TXT contains an outro absent from this audio file."
        ),
        "failed_lines": [
            {"line": 57, "text": "前は恥ずかしかったけど、今は告白するの"},
            {"line": 58, "text": "あなたと見る夢は、ほかの何よりリアル"},
            {"line": 59, "text": "魔法…魔法…"},
        ],
    }
}


LANGUAGE_BY_GENRE = {
    "Cantonpop": "zh",
    "古风": "zh",
    "国语": "zh",
    "J-Pop": "ja",
    "English": "en",
    "French": "fr",
}


def language_for_genre(genre: str) -> str:
    try:
        return LANGUAGE_BY_GENRE[genre]
    except KeyError as error:
        raise ValueError(f"Unsupported playlist genre/language: {genre!r}") from error


def report_path_for(output_path: Path, reports_dir: Path) -> Path:
    return reports_dir / f"{output_path.stem}.alignment.json"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--playlist", type=Path, default=Path("data/playlist.json"))
    parser.add_argument("--model", default="base")
    parser.add_argument("--reports-dir", type=Path, default=Path("reports/lyrics"))
    args = parser.parse_args()

    try:
        import stable_whisper
    except ImportError as error:
        print("stable-ts is not installed; install requirements-audio.txt first", file=sys.stderr)
        return 1

    playlist = json.loads(args.playlist.read_text(encoding="utf-8"))
    songs = playlist.get("songs", [])
    pending = []
    for song in songs:
        if song["id"] in MANUAL_REVIEW_SONGS:
            continue
        audio = Path(song["src"].removeprefix("./"))
        lyrics = Path(song["lyric"].removeprefix("./"))
        output = (
            Path(song["lyricSync"].removeprefix("./"))
            if song.get("lyricSync") else lyrics.with_suffix(".lrc")
        )
        if output.is_file():
            print(f"SKIP existing LRC: {song['title']} -> {output}", flush=True)
            continue
        if not audio.is_file() or not lyrics.is_file():
            raise FileNotFoundError(
                f"Missing input for song {song.get('id')}: audio={audio}, lyrics={lyrics}"
            )
        pending.append((song, audio, lyrics, output, language_for_genre(song["genre"])))

    skipped_for_review = 0
    for song in songs:
        details = MANUAL_REVIEW_SONGS.get(song["id"])
        if not details:
            continue
        output = Path(song["lyricSync"].removeprefix("./"))
        report_path = report_path_for(output, args.reports_dir)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(
            json.dumps({
                "song_id": song["id"],
                "song": song["title"],
                "artist": song["artist"],
                "audio": song["src"],
                "lyrics": song["lyric"],
                "engine": "stable-ts 2.19.1 / Whisper base",
                "status": "needs_manual_source_review",
                "review_required": True,
                "reason": details["reason"],
                "failed_lines": details["failed_lines"],
            }, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
            newline="\n",
        )
        skipped_for_review += 1
        print(
            f"MANUAL REVIEW SKIP id={song['id']} title={song['title']}: "
            "no timestamps will be fabricated",
            flush=True,
        )

    print(
        f"Playlist songs: {len(songs)}; pending alignments: {len(pending)}; "
        f"manual-review exceptions: {skipped_for_review}",
        flush=True,
    )
    if not pending:
        print("No pending songs.")
        return 0

    print(f"Loading Whisper model once: {args.model} (CPU)", flush=True)
    model = stable_whisper.load_model(args.model, device="cpu", dq=True)

    for index, (song, audio, lyrics, output, language) in enumerate(pending, start=1):
        print(
            f"[{index}/{len(pending)}] START id={song['id']} "
            f"title={song['title']} language={language}",
            flush=True,
        )
        try:
            lrc_content, report = align_with_model(
                model, audio, lyrics, language, song["title"], song["artist"]
            )
            report["song_id"] = song["id"]
            report_path = report_path_for(output, args.reports_dir)
            output.parent.mkdir(parents=True, exist_ok=True)
            report_path.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(lrc_content, encoding="utf-8", newline="\n")
            report_path.write_text(
                json.dumps(report, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
                newline="\n",
            )
        except Exception as error:
            report_path = report_path_for(output, args.reports_dir)
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(
                json.dumps({
                    "song_id": song["id"],
                    "song": song["title"],
                    "artist": song["artist"],
                    "audio": str(audio),
                    "lyrics": str(lyrics),
                    "engine": "stable-ts 2.19.1 / Whisper base",
                    "status": "alignment_failed",
                    "review_required": True,
                    "error": str(error),
                }, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
                newline="\n",
            )
            print(
                f"FATAL alignment failure at song {song.get('id')} "
                f"({song.get('title')}): {error}",
                file=sys.stderr,
                flush=True,
            )
            return 1
        print(
            f"[{index}/{len(pending)}] DONE {song['title']} "
            f"({report['line_count']} lines, "
            f"{report['audio_duration_seconds']:.2f}s audio)",
            flush=True,
        )

    print(
        f"SUCCESS: generated {len(pending)} LRC drafts; "
        f"{skipped_for_review} song(s) remain marked for manual source review. "
        "Generated alignment reports remain draft_requires_human_playback_review.",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
