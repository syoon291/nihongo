"""Offline producer checks. Run with python3 -B tests/test_voice_trial.py."""
import base64
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import voice_trial as trial


class VoiceTrialTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.output = self.folder / "trial.json"

    def tone(self, key, frames=12000, silent=False):
        path = self.folder / f"{key}.wav"
        with wave.open(str(path), "wb") as audio:
            audio.setparams((1, 2, 24000, 0, "NONE", ""))
            period = bytes(48) if silent else b"\0\x20" * 12 + b"\0\xe0" * 12
            audio.writeframes(period * (frames // 24))
        return path

    def test_live_course_and_reflex_order(self):
        ids = ("rx-bail-1", *reversed(trial.DEFAULT_IDS))
        rows = trial.phrases(ids)
        self.assertEqual([row["id"] for row in rows], list(ids))
        self.assertTrue(all(row["ja"] and row["romaji"] and row["english"] for row in rows))

    def test_invalid_selection(self):
        for keys in ([], ["rx-01"] * 2, ["rx-99"], ["../audio/rx-01"], ["rx-01"] * 61):
            with self.subTest(keys=keys), self.assertRaises(ValueError):
                trial.phrases(keys)

    def test_missing_or_ambiguous_candidate(self):
        rows = trial.phrases(["rx-01"])
        self.tone("rx-02")
        with self.assertRaisesRegex(ValueError, "rx-01"):
            trial.supplied(self.folder, rows)
        self.tone("rx-01")
        (self.folder / "rx-01.mp3").touch()
        with self.assertRaisesRegex(ValueError, "rx-01"):
            trial.supplied(self.folder, rows)

    def test_no_overwrite_or_partial_pack(self):
        with self.assertRaises(ValueError):
            trial.write_pack(self.output, {"elapsed": float("nan")})
        self.assertFalse(self.output.exists())
        self.output.write_text("keep")
        with self.assertRaises(FileExistsError):
            trial.write_pack(self.output, {})
        self.assertEqual(self.output.read_text(), "keep")
        self.assertEqual(list(self.folder.iterdir()), [self.output])

    @unittest.skipUnless(shutil.which("ffmpeg"), "local FFmpeg required")
    def test_reject_silence_short_and_long(self):
        for frames, silent in [(12000, True), (2400, False), (264000, False)]:
            with self.subTest(frames=frames), self.assertRaises(ValueError):
                trial.recording(self.tone(str(frames), frames, silent))

    @unittest.skipUnless(shutil.which("ffmpeg"), "local FFmpeg required")
    def test_cli_import(self):
        self.tone("rx-01")
        subprocess.run([sys.executable, "-B", trial.__file__, "--recordings", self.folder,
                        "--ids", "rx-01", "--out", self.output], cwd=self.folder, check=True)
        pack = json.loads(self.output.read_text())
        self.assertEqual(pack["version"], 1)
        self.assertIsNone(pack["loadSeconds"])
        row, = pack["samples"]
        self.assertIsNone(row["elapsed"])
        self.assertEqual(row["seconds"], 0.5)
        self.assertEqual(row["text"], trial.phrases(["rx-01"])[0]["romaji"])
        self.assertEqual(len(row["clips"]), 2)
        for clip in row["clips"]:
            self.assertGreater(len(base64.b64decode(clip, validate=True)), 1000)


if __name__ == "__main__":
    unittest.main()
