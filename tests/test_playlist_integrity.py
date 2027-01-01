#!/usr/bin/env python3
"""Fast integrity checks for the Jensen Music static player."""

import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
PLAYLIST_PATH = ROOT / "data" / "playlist.json"
PLAYER_PATH = ROOT / "js" / "main.js"


class PlaylistIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(PLAYLIST_PATH.read_text(encoding="utf-8"))
        cls.songs = cls.data.get("songs", [])
        cls.player = PLAYER_PATH.read_text(encoding="utf-8")

    def test_playlist_is_a_nonempty_song_collection(self):
        self.assertIsInstance(self.songs, list)
        self.assertGreater(len(self.songs), 0)

    def test_song_ids_are_unique_and_valid(self):
        ids = [song.get("id") for song in self.songs]
        self.assertTrue(all(isinstance(song_id, int) and song_id > 0 for song_id in ids))
        self.assertEqual(len(ids), len(set(ids)), "Duplicate song IDs found.")

    def test_required_fields_are_nonempty(self):
        required = ("title", "artist", "genre", "src", "cover", "lyric")
        for song in self.songs:
            for field in required:
                with self.subTest(song_id=song.get("id"), field=field):
                    self.assertIsInstance(song.get(field), str)
                    self.assertTrue(song[field].strip())

    def test_every_song_asset_exists_inside_repository(self):
        root = ROOT.resolve()
        for song in self.songs:
            for field in ("src", "cover", "lyric"):
                relative = song[field]
                with self.subTest(song_id=song.get("id"), field=field):
                    self.assertTrue(relative.startswith("./"), relative)
                    target = (ROOT / relative[2:]).resolve()
                    self.assertTrue(target.is_relative_to(root), relative)
                    self.assertTrue(target.is_file(), f"Missing asset: {relative}")

    def test_song_content_is_rendered_as_text_not_html(self):
        self.assertIn("paragraph.textContent = line", self.player)
        self.assertIn("title.textContent = song.title", self.player)
        self.assertIn("artist.textContent = song.artist", self.player)
        self.assertNotIn("${song.title}", self.player)
        self.assertNotIn("${song.artist}", self.player)
        self.assertNotIn('onclick="playSong(', self.player)

    def test_stale_lyric_requests_are_ignored(self):
        self.assertIn("const isCurrentRequest =", self.player)
        self.assertIn("requestToken === songRequestToken && lyricToken === lyricsRequestToken", self.player)

    def test_lrc_is_opt_in_and_txt_fallback_is_preserved(self):
        self.assertIn("loadLyrics(song.lyric, requestToken, song.lyricSync)", self.player)
        self.assertIn("renderLyricLines(lyricContent.split(", self.player)
        self.assertIn(", false);", self.player)
        self.assertIn("window.JensenLyrics.parseLrc(lrcContent)", self.player)

    def test_lyrics_follow_playback_time_and_seek(self):
        self.assertIn("updateSyncedLyrics();", self.player)
        self.assertIn('audio.addEventListener("seeked"', self.player)
        self.assertIn("audio.currentTime", self.player)
        self.assertIn("findCurrentIndex", self.player)

    def test_synced_lyrics_scroll_only_inside_lyrics_container(self):
        self.assertIn("lyricsScroller.scrollTo(", self.player)
        self.assertNotIn("activeLine.scrollIntoView(", self.player)

    def test_audio_failures_and_play_rejections_are_handled(self):
        self.assertIn('audio.addEventListener("error"', self.player)
        self.assertIn("NotAllowedError", self.player)


if __name__ == "__main__":
    unittest.main(verbosity=2)
