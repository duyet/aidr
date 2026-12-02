#!/usr/bin/env python3
"""Rewrite PNGs in place as 8-bit RGB with no alpha channel or tRNS chunk.

usage: flatten-png.py <file.png>...

App Store Connect rejects screenshots with transparency (see
AppStore/screenshots.md), and XCTest writes them as RGBA. Pixels are
composited over black; simulator screenshots are opaque, so nothing changes
on screen. Standard library only.
"""
import struct
import sys
import zlib


def chunks(data):
    pos = 8
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        yield data[pos + 4:pos + 8], data[pos + 8:pos + 8 + length]
        pos += 12 + length


def chunk(kind, body):
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)


def unfilter(raw, width, height, bpp):
    stride = width * bpp
    out = bytearray()
    prev = bytearray(stride)
    pos = 0
    for _ in range(height):
        kind = raw[pos]
        line = bytearray(raw[pos + 1:pos + 1 + stride])
        pos += 1 + stride
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if kind == 1:
                line[i] = (line[i] + a) & 0xFF
            elif kind == 2:
                line[i] = (line[i] + b) & 0xFF
            elif kind == 3:
                line[i] = (line[i] + (a + b) // 2) & 0xFF
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 0xFF
        out += line
        prev = line
    return out


def flatten(path):
    data = open(path, "rb").read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        sys.exit(f"{path}: not a PNG")
    parts = list(chunks(data))
    header = next(body for kind, body in parts if kind == b"IHDR")
    width, height, depth, ctype, _comp, _filt, interlace = struct.unpack(">IIBBBBB", header)
    has_trns = any(kind == b"tRNS" for kind, _ in parts)
    if ctype not in (4, 6) and not has_trns:
        return False
    if depth != 8 or ctype != 6 or interlace != 0:
        sys.exit(f"{path}: only 8-bit RGBA, non-interlaced PNGs are handled (depth {depth}, type {ctype})")
    pixels = unfilter(zlib.decompress(b"".join(body for kind, body in parts if kind == b"IDAT")), width, height, 4)
    rgb = bytearray()
    for y in range(height):
        row = pixels[y * width * 4:(y + 1) * width * 4]
        out = bytearray(width * 3)
        alpha = row[3::4]
        for ch in range(3):
            out[ch::3] = bytes(v * a // 255 for v, a in zip(row[ch::4], alpha))
        rgb += b"\x00" + out
    keep = [chunk(kind, body) for kind, body in parts if kind in (b"sRGB", b"gAMA", b"cHRM", b"iCCP", b"pHYs")]
    ihdr = chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    idat = chunk(b"IDAT", zlib.compress(bytes(rgb), 9))
    open(path, "wb").write(data[:8] + ihdr + b"".join(keep) + idat + chunk(b"IEND", b""))
    return True


if len(sys.argv) < 2:
    sys.exit(__doc__)
for name in sys.argv[1:]:
    print(("flattened " if flatten(name) else "already opaque ") + name)
