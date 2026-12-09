import importlib.util
import pathlib
import tempfile
import unittest

try:
    from PIL import Image
except ImportError as error:  # the macOS runner has no Pillow; the script runs on a dev machine
    raise unittest.SkipTest("Pillow is not installed") from error

spec = importlib.util.spec_from_file_location(
    "make_site_shots", pathlib.Path(__file__).with_name("make-site-shots.py")
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

SLUGS = ["feed", "today", "story", "share", "weeks", "calendar", "customize", "notifications"]


def fill(root, slugs=SLUGS):
    folder = root / "screenshots" / "6.9"
    folder.mkdir(parents=True)
    for lang in ("en", "vi"):
        for i, slug in enumerate(slugs, 1):
            Image.new("RGB", (132, 286), (i * 20, 40, 90)).save(folder / f"{lang}-{i:02d}-{slug}.png")
    return folder


class MakeSiteShotsTest(unittest.TestCase):
    def test_writes_six_names_per_language_at_600_wide(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = pathlib.Path(tmp)
            fill(tmp / "in")
            out = tmp / "out"
            written = mod.make(mod.find_size_dir(tmp / "in"), out)
            self.assertEqual(len(written), 12)
            self.assertEqual(
                sorted(p.name for p in out.iterdir()),
                sorted(f"{n}-{l}.webp" for n in ("today", "brief", "story", "share", "calendar", "customize") for l in ("en", "vi")),
            )
            with Image.open(out / "today-en.webp") as img:
                self.assertEqual(img.size, (600, 1300))

    def test_brief_comes_from_the_feed_shot(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = pathlib.Path(tmp)
            fill(tmp / "in")  # feed is shot 01, colour (20, 40, 90)
            mod.make(mod.find_size_dir(tmp / "in"), tmp / "out")
            with Image.open(tmp / "out" / "brief-en.webp") as img:
                r, _g, b = img.convert("RGB").getpixel((300, 600))
            self.assertLess(abs(r - 20), 12)
            self.assertLess(abs(b - 90), 12)

    def test_missing_shot_fails_loud(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = pathlib.Path(tmp)
            fill(tmp / "in", [s for s in SLUGS if s != "story"])
            with self.assertRaises(SystemExit):
                mod.make(mod.find_size_dir(tmp / "in"), tmp / "out")


if __name__ == "__main__":
    unittest.main()
