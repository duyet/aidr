import pathlib
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "check-screenshots.py"
SHOTS = ["01-feed", "02-today", "03-story", "04-share", "05-weeks", "06-calendar", "07-customize", "08-notifications"]


def png(width, height):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IEND", b"")


def run(shots_by_lang):
    with tempfile.TemporaryDirectory() as tmp:
        folder = pathlib.Path(tmp) / "6.3"
        folder.mkdir()
        for lang, shots in shots_by_lang.items():
            for shot in shots:
                (folder / f"{lang}-{shot}.png").write_bytes(png(1206, 2622))
        done = subprocess.run(
            [sys.executable, "-I", str(SCRIPT), tmp], capture_output=True, text=True, check=False
        )
        return done.returncode, done.stdout + done.stderr


class CheckScreenshots(unittest.TestCase):
    def test_the_table_in_screenshots_md_is_the_shot_list(self):
        done = subprocess.run(
            [sys.executable, "-I", "-c", f"import runpy; m = runpy.run_path({str(SCRIPT)!r}); print(sorted(m['expected_shots']()))"],
            capture_output=True, text=True, check=True,
        )
        self.assertEqual(done.stdout.strip(), str(sorted(SHOTS)))

    def test_the_full_set_in_both_languages_passes(self):
        code, out = run({"en": SHOTS, "vi": SHOTS})
        self.assertEqual(code, 0, out)

    def test_a_missing_weeks_shot_fails_in_that_language(self):
        code, out = run({"en": SHOTS, "vi": [s for s in SHOTS if s != "05-weeks"]})
        self.assertEqual(code, 1, out)
        self.assertIn("missing ['05-weeks']", out)

    def test_the_old_slugs_fail(self):
        old = ["01-today" if s == "02-today" else "02-brief" if s == "01-feed" else s for s in SHOTS]
        code, out = run({"en": old, "vi": old})
        self.assertEqual(code, 1, out)
        self.assertIn("unexpected ['01-today', '02-brief']", out)


if __name__ == "__main__":
    unittest.main()
