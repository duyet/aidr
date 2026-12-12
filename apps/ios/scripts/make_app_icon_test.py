import importlib.util
import pathlib
import re
import unittest

HERE = pathlib.Path(__file__).parent
IOS = HERE.parent


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


icon = load("make-app-icon")


class BrandGlyphTests(unittest.TestCase):
    def test_swift_shape_is_what_the_script_writes(self):
        # The app draws its marks from this file and the icons come from the
        # same outline: a hand edit, or a new favicon, must not split them.
        self.assertEqual(icon.SWIFT.read_text(), icon.swift_shape(), "run scripts/make-app-icon.py")

    def test_mark_is_the_wordmarks_semicolon(self):
        # A dot over a comma of the same width, closer than the wordmark sets them.
        dot, comma = icon.box(icon.DOT), icon.box(icon.COMMA)
        self.assertEqual(dot[1], 0)
        self.assertAlmostEqual(dot[2] - dot[0], comma[2] - comma[0], delta=0.5)
        self.assertAlmostEqual(comma[1] - dot[3], icon.GAP * (dot[3] - dot[1]), places=1)
        self.assertAlmostEqual(comma[3], icon.HEIGHT, places=1)

    def test_launch_image_matches_the_tile_the_app_draws(self):
        # Launch hands over to BrandLoadingView in place only at the same size and corner.
        source = (IOS / "AIDRKit/Sources/AIDRKit/BrandMark.swift").read_text()
        self.assertIn(f"size * {icon.TILE_CORNER:g}", source)
        self.assertIn(f"size * {icon.TILE_GLYPH:g}", source)
        loading = (IOS / "AIDR/App/BrandLoadingView.swift").read_text()
        self.assertIn(f"BrandMark(size: {icon.TILE_POINTS}", loading)
        launch = IOS / "AIDR/Resources/Assets.xcassets/LaunchLogo.imageset"
        for factor, name in ((1, "LaunchLogo.png"), (2, "LaunchLogo@2x.png"), (3, "LaunchLogo@3x.png")):
            header = (launch / name).read_bytes()[16:24]
            side = int.from_bytes(header[:4], "big")
            self.assertEqual((side, int.from_bytes(header[4:], "big")), (icon.TILE_POINTS * factor,) * 2)


if __name__ == "__main__":
    unittest.main()
