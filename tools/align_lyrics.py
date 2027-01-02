#!/usr/bin/env python3
"""Align the existing lyric lines to a repository audio file with stable-ts.

This creates a reviewable LRC draft. It does not claim that forced alignment
is musically correct; the resulting timestamps must be checked during playback.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Iterable


def read_lyric_lines(path: Path) -> list[str]:
    text = path.read_text(encoding="utf-8-sig")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        raise ValueError(f"No lyric lines found in {path}")
    return lines


def format_lrc_timestamp(seconds: float) -> str:
    if not math.isfinite(seconds) or seconds < 0:
        raise ValueError(f"Invalid timestamp: {seconds!r}")
    centiseconds = int(math.floor(seconds * 100 + 0.5))
    minutes, remainder = divmod(centiseconds, 6000)
    whole_seconds, fraction = divmod(remainder, 100)
    return f"[{minutes:02d}:{whole_seconds:02d}.{fraction:02d}]"


def _word_metrics(segment: object) -> tuple[int, float | None]:
    words = getattr(segment, "words", None) or []
    probabilities = []
    for word in words:
        probability = getattr(word, "probability", None)
        if isinstance(probability, (int, float)) and math.isfinite(probability):
            probabilities.append(float(probability))
    average = sum(probabilities) / len(probabilities) if probabilities else None
    return len(words), average


def build_lrc(
    lines: list[str], segments: Iterable[object], duration: float,
    title: str = "三點半陽光", artist: str = "Jensen Lone", language: str = "zh",
) -> tuple[str, list[dict]]:
    aligned = list(segments)
    if len(aligned) != len(lines):
        raise ValueError(
            f"Alignment line count mismatch: TXT has {len(lines)} non-empty lines, "
            f"model returned {len(aligned)} segments"
        )
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError(f"Invalid audio duration: {duration!r}")

    output = [f"[ti:{title}]", f"[ar:{artist}]", f"[la:{language}]"]
    report_lines = []
    previous_start = -1.0

    for index, (line, segment) in enumerate(zip(lines, aligned), start=1):
        start = float(getattr(segment, "start"))
        end = float(getattr(segment, "end"))
        if not math.isfinite(start) or not math.isfinite(end):
            raise ValueError(f"Line {index} has a non-finite alignment timestamp")
        if start < 0 or end <= start or end > duration + 0.5:
            raise ValueError(
                f"Line {index} has invalid range {start:.3f}-{end:.3f}s "
                f"for audio duration {duration:.3f}s"
            )
        if start < previous_start:
            raise ValueError(f"Line {index} starts before the previous lyric line")
        previous_start = start

        word_count, average_probability = _word_metrics(segment)
        output.append(f"{format_lrc_timestamp(start)}{line}")
        report_lines.append({
            "line": index,
            "text": line,
            "start_seconds": round(start, 3),
            "end_seconds": round(end, 3),
            "aligned_word_count": word_count,
            "average_word_probability": (
                round(average_probability, 4) if average_probability is not None else None
            ),
        })

    return "\n".join(output) + "\n", report_lines


def probe_duration(audio_path: Path) -> float:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise RuntimeError("ffprobe is required; install FFmpeg before running alignment")
    completed = subprocess.run(
        [
            ffprobe, "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path),
        ],
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )
    try:
        return float(completed.stdout.strip())
    except ValueError as error:
        raise RuntimeError("ffprobe did not return a valid audio duration") from error




def normalize_alignment_lines(lines: list[str], language: str) -> tuple[list[str], list[int]]:
    """Normalize syllable separators for alignment without changing displayed lyrics."""
    if language != "ja":
        return list(lines), []

    normalized = []
    changed_lines = []
    for index, line in enumerate(lines, start=1):
        candidate = re.sub(r"\s*[—–−]\s*", "", line)
        if candidate != line:
            changed_lines.append(index)
        normalized.append(candidate)
    return normalized, changed_lines


def filter_separator_only_lines(lines: list[str]) -> tuple[list[str], list[int]]:
    """Remove standalone dash markers that are stanza separators, not sung lyrics."""
    filtered = []
    omitted_line_numbers = []
    for index, line in enumerate(lines, start=1):
        if re.fullmatch(r"\s*[—–−-]+\s*", line):
            omitted_line_numbers.append(index)
        else:
            filtered.append(line)
    return filtered, omitted_line_numbers

def alignment_options(language: str) -> dict:
    options = {
        "language": language,
        "original_split": True,
        "nonspeech_skip": 3.0,
        "suppress_silence": True,
        "verbose": False,
    }
    # stable-ts maintainers note that default gap padding can hurt Chinese alignment.
    # Keep the original TXT line splits, but remove the extra padding for Chinese.
    if language in {"zh", "ja"}:
        options["gap_padding"] = None
    return options


def align_with_model(model, audio_path: Path, lyric_path: Path, language: str, title: str, artist: str):
    try:
        import stable_whisper
    except ImportError as error:
        raise RuntimeError(
            "stable-ts is not installed; install requirements-audio.txt first"
        ) from error

    lines = read_lyric_lines(lyric_path)
    duration = probe_duration(audio_path)
    alignment_lines, normalized_line_numbers = normalize_alignment_lines(lines, language)
    display_lines, omitted_line_numbers = filter_separator_only_lines(lines)
    alignment_lines, _ = filter_separator_only_lines(alignment_lines)
    if normalized_line_numbers:
        print(f"Normalized spaced Japanese syllable separators on lyric lines: {normalized_line_numbers}", flush=True)
    if omitted_line_numbers:
        print(f"Excluded standalone separator lines from synced lyrics: {omitted_line_numbers}", flush=True)
    print(
        f"Aligning {len(display_lines)} lyric lines (from {len(lines)} source lines) "
        f"against {duration:.2f}s of audio: {title}",
        flush=True,
    )
    source_line_numbers = [
        index for index, line in enumerate(lines, start=1)
        if index not in set(omitted_line_numbers)
    ]
    result = model.align(
        str(audio_path),
        "\n".join(alignment_lines),
        **alignment_options(language),
    )
    if result is None:
        raise RuntimeError("stable-ts returned no alignment result")
    failed_segments = []
    for index, segment in enumerate(result.segments, start=1):
        start = float(getattr(segment, "start"))
        end = float(getattr(segment, "end"))
        if end <= start:
            text = str(getattr(segment, "text", "")).strip()
            source_index = source_line_numbers[index - 1]
            failed_segments.append(f"{source_index}: {text}")
    if failed_segments:
        details = " | ".join(failed_segments[:20])
        raise ValueError(
            f"Unaligned lyric lines ({len(failed_segments)}/{len(result.segments)}): {details}"
        )
    lrc_content, report_lines = build_lrc(display_lines, result.segments, duration, title, artist, language)
    return lrc_content, {
        "song": title,
        "artist": artist,
        "audio": str(audio_path),
        "lyrics": str(lyric_path),
        "audio_duration_seconds": round(duration, 3),
        "engine": "stable-ts 2.19.1 / Whisper base",
        "language": language,
        "alignment_method": "forced alignment using the existing TXT with original line breaks",
        "nonspeech_skip_seconds": 3.0,
        "gap_padding": None if language in {"zh", "ja"} else " ...",
        "alignment_text_normalized_lines": normalized_line_numbers,
        "omitted_separator_line_numbers": omitted_line_numbers,
        "source_line_count": len(lines),
        "status": "draft_requires_human_playback_review",
        "review_required": True,
        "review_note": (
            "Forced alignment can place lyric text into instrumental sections or shift "
            "sung-line starts. Verify every line against actual playback before treating "
            "this LRC as final."
        ),
        "line_count": len(report_lines),
        "lines": report_lines,
    }



def run_alignment(audio_path: Path, lyric_path: Path, model_name: str, language: str):
    try:
        import stable_whisper
    except ImportError as error:
        raise RuntimeError(
            "stable-ts is not installed; install requirements-audio.txt first"
        ) from error

    print(f"Loading Whisper model: {model_name} (CPU)", flush=True)
    model = stable_whisper.load_model(model_name, device="cpu", dq=True)
    return align_with_model(
        model, audio_path, lyric_path, language, "三點半陽光", "Jensen Lone"
    )

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audio", type=Path, required=True)
    parser.add_argument("--lyrics", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--model", default="base")
    parser.add_argument("--language", default="zh")
    args = parser.parse_args()

    for required in (args.audio, args.lyrics):
        if not required.is_file():
            parser.error(f"Input file does not exist: {required}")

    try:
        lrc_content, report = run_alignment(
            args.audio, args.lyrics, args.model, args.language
        )
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(lrc_content, encoding="utf-8", newline="\n")
        args.report.write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
            newline="\n",
        )
    except Exception as error:
        print(f"Alignment failed: {error}", file=sys.stderr)
        return 1

    print(
        f"Created review draft: {args.output} "
        f"({report['line_count']} lyric lines, {report['audio_duration_seconds']:.2f}s)"
    )
    print(f"Alignment report: {args.report}")
    print("STATUS: draft_requires_human_playback_review")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
