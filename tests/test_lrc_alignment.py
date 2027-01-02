#!/usr/bin/env python3
"""Unit tests for the stable-ts LRC alignment wrapper."""

import math
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tools.align_lyrics import alignment_options, build_lrc, filter_separator_only_lines, format_lrc_timestamp, normalize_alignment_lines, read_lyric_lines
from tools.align_playlist import MANUAL_REVIEW_SONGS, language_for_genre


class LrcAlignmentTests(unittest.TestCase):
    def test_japanese_spaced_syllables_are_normalized_only_for_alignment(self):
        source = ["ワ — ル — ツ", "普通の歌詞", "イマ — 今"]
        normalized, changed = normalize_alignment_lines(source, "ja")
        self.assertEqual(normalized, ["ワルツ", "普通の歌詞", "イマ今"])
        self.assertEqual(changed, [1, 3])
        self.assertEqual(source[0], "ワ — ル — ツ")

    def test_standalone_dash_separator_lines_are_excluded(self):
        source = ["第一句", "—", "第二句", "–", "-", "第三句"]
        filtered, omitted = filter_separator_only_lines(source)
        self.assertEqual(filtered, ["第一句", "第二句", "第三句"])
        self.assertEqual(omitted, [2, 4, 5])
        self.assertEqual(source[1], "—")

    def test_non_japanese_alignment_text_is_preserved(self):
        source = ["word — word"]
        normalized, changed = normalize_alignment_lines(source, "en")
        self.assertEqual(normalized, source)
        self.assertEqual(changed, [])

    def test_chinese_alignment_disables_default_gap_padding(self):
        options = alignment_options("zh")
        self.assertIsNone(options["gap_padding"])
        self.assertTrue(options["original_split"])
        self.assertEqual(options["nonspeech_skip"], 3.0)

    def test_japanese_alignment_disables_default_gap_padding(self):
        self.assertIsNone(alignment_options("ja")["gap_padding"])

    def test_other_non_chinese_alignment_keeps_default_gap_padding(self):
        self.assertNotIn("gap_padding", alignment_options("en"))

    def test_lrc_metadata_uses_song_and_language_arguments(self):
        lines = ["第一句"]
        segments = [SimpleNamespace(start=1.0, end=2.0, words=[])]
        lrc, _ = build_lrc(lines, segments, 5.0, "測試歌曲", "Jensen Lone", "ja")
        self.assertIn("[ti:測試歌曲]", lrc)
        self.assertIn("[la:ja]", lrc)

    def test_known_audio_lyric_mismatch_is_marked_for_manual_review(self):
        details = MANUAL_REVIEW_SONGS[38]
        self.assertEqual([item["line"] for item in details["failed_lines"]], [57, 58, 59])
        self.assertIn("261.921s audio", details["reason"])

    def test_mixed_language_failure_is_isolated_for_manual_review(self):
        details = MANUAL_REVIEW_SONGS[24]
        self.assertEqual([item["line"] for item in details["failed_lines"]], [26, 27, 28])
        self.assertIn("mixed-language", details["reason"])

    def test_playlist_genres_map_to_supported_whisper_languages(self):
        self.assertEqual(language_for_genre("Cantonpop"), "zh")
        self.assertEqual(language_for_genre("古风"), "zh")
        self.assertEqual(language_for_genre("国语"), "zh")
        self.assertEqual(language_for_genre("J-Pop"), "ja")
        self.assertEqual(language_for_genre("English"), "en")
        self.assertEqual(language_for_genre("French"), "fr")
        with self.assertRaises(ValueError):
            language_for_genre("Unknown")

    def test_formats_centisecond_timestamps(self):
        self.assertEqual(format_lrc_timestamp(0), "[00:00.00]")
        self.assertEqual(format_lrc_timestamp(61.239), "[01:01.24]")
        self.assertEqual(format_lrc_timestamp(600.0), "[10:00.00]")

    def test_rejects_negative_or_non_finite_timestamps(self):
        for value in (-0.1, math.nan, math.inf):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    format_lrc_timestamp(value)

    def test_builds_lrc_preserving_each_original_line(self):
        lines = ["第一句", "第二句"]
        segments = [
            SimpleNamespace(start=1.25, end=2.8, words=[SimpleNamespace(probability=0.8)]),
            SimpleNamespace(start=4.0, end=5.2, words=[SimpleNamespace(probability=0.9)]),
        ]
        lrc, report = build_lrc(lines, segments, duration=10.0)
        self.assertIn("[00:01.25]第一句", lrc)
        self.assertIn("[00:04.00]第二句", lrc)
        self.assertEqual([item["text"] for item in report], lines)
        self.assertEqual(report[0]["average_word_probability"], 0.8)

    def test_rejects_missing_or_extra_alignment_segments(self):
        with self.assertRaisesRegex(ValueError, "line count mismatch"):
            build_lrc(["第一句", "第二句"], [SimpleNamespace(start=1, end=2)], 10)

    def test_rejects_non_monotonic_or_out_of_duration_segments(self):
        lines = ["第一句", "第二句"]
        backward = [
            SimpleNamespace(start=3, end=4),
            SimpleNamespace(start=2, end=3),
        ]
        too_late = [
            SimpleNamespace(start=1, end=2),
            SimpleNamespace(start=9, end=11),
        ]
        with self.assertRaisesRegex(ValueError, "before the previous"):
            build_lrc(lines, backward, 10)
        with self.assertRaisesRegex(ValueError, "invalid range"):
            build_lrc(lines, too_late, 10)

    def test_reads_nonempty_lyric_lines_and_ignores_blank_separators(self):
        import tempfile

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "lyrics.txt"
            path.write_text("\ufeff第一句\n\n 第二句 \n", encoding="utf-8")
            self.assertEqual(read_lyric_lines(path), ["第一句", "第二句"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
