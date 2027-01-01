import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class LyricPlaybackPerformanceTests(unittest.TestCase):
    def test_active_line_update_uses_cached_nodes(self):
        source = (ROOT / "js" / "main.js").read_text(encoding="utf-8")
        self.assertIn("let syncedLyricElements = [];", source)
        self.assertIn("const previousLine = syncedLyricElements[previousIndex];", source)
        self.assertIn("const nextLine = syncedLyricElements[nextIndex];", source)
        self.assertNotIn('querySelectorAll(".lyric-line")', source)

    def test_scroll_skips_negligible_movements(self):
        source = (ROOT / "js" / "main.js").read_text(encoding="utf-8")
        self.assertIn("Math.abs(targetTop - lyricsScroller.scrollTop) < 4", source)

    def test_lyric_highlight_avoids_expensive_text_shadow_and_scale(self):
        css = (ROOT / "css" / "style.css").read_text(encoding="utf-8")
        start = css.index("#lyricsText .lyric-line {")
        end = css.index("#lyricsText .lyric-static {", start)
        block = css[start:end]
        self.assertNotIn("text-shadow", block)
        self.assertNotIn("transform:", block)
        self.assertIn("transition: color 160ms ease, opacity 160ms ease;", block)


if __name__ == "__main__":
    unittest.main(verbosity=2)
