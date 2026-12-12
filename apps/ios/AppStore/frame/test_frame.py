import pathlib
import struct
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import frame  # noqa: E402


def png(first_pixel, filt=0, ctype=6):
    bpp = 4 if ctype == 6 else 3
    pixel = bytes(first_pixel) + (b"\xff" if bpp == 4 else b"")
    rows = bytes([filt]) + pixel * 2 + bytes([0]) + pixel * 2

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    ihdr = struct.pack(">IIBBBBB", 2, 2, 8, ctype, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


class PlacedTest(unittest.TestCase):
    def check(self, data):
        with tempfile.TemporaryDirectory() as d:
            path = pathlib.Path(d) / "shot.png"
            path.write_bytes(data)
            return frame.placed(path)

    def test_a_render_after_place_shows_the_ready_pixel(self):
        self.assertTrue(self.check(png(frame.READY)))
        self.assertTrue(self.check(png(frame.READY, ctype=2)))

    def test_the_first_pixel_reads_the_same_under_every_row_filter(self):
        for filt in range(5):
            self.assertTrue(self.check(png(frame.READY, filt=filt)), filt)

    def test_a_render_before_place_shows_only_the_background(self):
        self.assertFalse(self.check(png((0xF5, 0xC5, 0x18))))


if __name__ == "__main__":
    unittest.main()
