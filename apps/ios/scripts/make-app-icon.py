"""Draw the AI;DR app icons, launch mark and in-app mark from the site's wordmark.

    CHROME_BIN=/path/to/chrome python3 apps/ios/scripts/make-app-icon.py

The logo is the ";" of the wordmark outlined in apps/web/public/favicon.svg:
its dot and its comma, with the gap between them closed up so the pair reads
as one mark at icon size. The site and the app share the outline, so they
never drift. Headless Chrome rasterizes it. Writes:

- AppIcon.appiconset: AppIcon.png (ink on brand yellow), AppIcon-Dark.png
  (yellow on warm black), AppIcon-Tinted.png (grayscale, iOS adds the tint),
  1024x1024 RGB with no alpha, as App Store Connect requires. iOS masks the
  corners itself, so the tiles are full bleed.
- LaunchLogo.imageset: the yellow tile with the mark at 1x, 2x and 3x, the
  size and corner BrandLoadingView draws, so launch hands over in place.
- AIDRKit/Sources/AIDRKit/BrandGlyph.swift: the same outline as a SwiftUI
  Shape, for every mark the app draws.

make_app_icon_test.py fails when the Swift file is not what this script writes.
"""

import os
import re
import subprocess
import tempfile
from pathlib import Path

ios = Path(__file__).resolve().parent.parent
repo = ios.parent.parent
favicon = (repo / "apps/web/public/favicon.svg").read_text()
PATH_D = re.search(r' d="([^"]+)"', favicon).group(1)
ASSETS = ios / "AIDR/Resources/Assets.xcassets"
SWIFT = ios / "AIDRKit/Sources/AIDRKit/BrandGlyph.swift"
CHROME = os.environ.get("CHROME_BIN") or "google-chrome"

INK = "#1c1917"  # favicon wordmark ink
YELLOW = "#f5c518"  # brand signal, one flat fill
NIGHT = "#141413"  # the dark icon's field

# The gap between dot and comma, as a share of the dot's height. The wordmark
# sets them a full x-height apart, which is too thin a mark for an icon.
GAP = 0.62
# The tile the app draws the mark on (BrandMark): the launch image matches it.
TILE_POINTS = 72
TILE_CORNER = 0.2
TILE_GLYPH = 0.56  # the mark's height as a share of the tile


def parse(sub):
    """One subpath as [(command, [(x, y), ...])]. The outline uses M, L, Q, Z only."""
    segments = []
    for command, args in re.findall(r"([MLQZ])([^MLQZ]*)", sub):
        numbers = [float(n) for n in re.findall(r"-?\d+\.?\d*", args)]
        segments.append((command, list(zip(numbers[0::2], numbers[1::2]))))
    return segments


def box(segments):
    points = [p for _, pts in segments for p in pts]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def semicolon():
    """The dot and the comma, moved to (0, 0) with the gap closed: (dot, comma, width, height)."""
    subs = [parse(s) for s in re.findall(r"M[^M]*", PATH_D)]
    # The ";" sits between I (ends at x 88.9) and D (starts at x 126.7).
    marks = sorted((s for s in subs if 95 < box(s)[0] and box(s)[2] < 120), key=lambda s: box(s)[1])
    assert len(marks) == 2, "favicon.svg no longer has a two-part semicolon"
    dot, comma = marks
    dx0, dy0, dx1, dy1 = box(dot)
    cx0, cy0, cx1, cy1 = box(comma)
    left = min(dx0, cx0)
    comma_top = (dy1 - dy0) * (1 + GAP)

    def moved(segments, x, y):
        return [(c, [(round(px - x, 2), round(py - y, 2)) for px, py in pts]) for c, pts in segments]

    width = round(max(dx1, cx1) - left, 2)
    height = round(comma_top + (cy1 - cy0), 2)
    return moved(dot, left, dy0), moved(comma, left, cy0 - comma_top), width, height


DOT, COMMA, WIDTH, HEIGHT = semicolon()


def svg_path(segments):
    return "".join(c + " ".join(f"{x:g} {y:g}" for x, y in pts) for c, pts in segments)


def glyph(fill, height, cx, cy):
    """The mark, height tall, centered at (cx, cy)."""
    scale = height / HEIGHT
    move = f"translate({cx - WIDTH * scale / 2:.2f} {cy - height / 2:.2f}) scale({scale:.5f})"
    return f'<path fill="{fill}" transform="{move}" d="{svg_path(DOT)}{svg_path(COMMA)}"/>'


def icon(s, field, mark):
    """One flat field and the mark. No light, no shadow: iOS adds its own glass."""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{s}" height="{s}">'
        f'<rect width="{s}" height="{s}" fill="{field}"/>{glyph(mark, s * 0.52, s / 2, s / 2)}</svg>'
    )


def tile(s, field=YELLOW, mark=INK):
    """The rounded tile BrandMark draws in the app."""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{s}" height="{s}">'
        f'<rect width="{s}" height="{s}" rx="{s * TILE_CORNER:g}" fill="{field}"/>'
        f"{glyph(mark, s * TILE_GLYPH, s / 2, s / 2)}</svg>"
    )


def swift_part(segments):
    lines = []
    for command, pts in segments:
        if command == "M":
            lines.append(f"path.move(to: at({pts[0][0]:g}, {pts[0][1]:g}))")
        elif command == "L":
            lines.append(f"path.addLine(to: at({pts[0][0]:g}, {pts[0][1]:g}))")
        elif command == "Q":
            (qx, qy), (x, y) = pts
            lines.append(f"path.addQuadCurve(to: at({x:g}, {y:g}), control: at({qx:g}, {qy:g}))")
        else:
            lines.append("path.closeSubpath()")
    return "\n".join("      " + line for line in lines)


def swift_shape():
    return f"""// Written by apps/ios/scripts/make-app-icon.py from apps/web/public/favicon.svg.
// Change the script and run it again; do not edit this file.

import SwiftUI

/// The ";" of the AI;DR wordmark: the logo, as the app icon and the launch
/// screen draw it. It keeps its shape and sits centered in the frame it is given.
public struct BrandGlyph: Shape {{
  public enum Part: Sendable {{ case whole, dot, comma }}

  /// Width over height.
  public static let aspect: CGFloat = {WIDTH / HEIGHT:.4f}

  private let part: Part

  public init(_ part: Part = .whole) {{
    self.part = part
  }}

  public func path(in rect: CGRect) -> Path {{
    let width: CGFloat = {WIDTH:g}
    let height: CGFloat = {HEIGHT:g}
    let scale = min(rect.width / width, rect.height / height)
    let left = rect.midX - width * scale / 2
    let top = rect.midY - height * scale / 2
    func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint {{
      CGPoint(x: left + x * scale, y: top + y * scale)
    }}
    var path = Path()
    if part != .comma {{
{swift_part(DOT)}
    }}
    if part != .dot {{
{swift_part(COMMA)}
    }}
    return path
  }}
}}
"""


def render(markup, width, height, out, alpha):
    from PIL import Image

    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / "icon.html"
        page.write_text(
            "<html><body style='margin:0;background:transparent'>" + markup + "</body></html>"
        )
        shot = Path(tmp) / "shot.png"
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
             "--default-background-color=00000000", # Headless Chrome's viewport is shorter than its window; pad and crop.
             f"--window-size={max(width, 500)},{height + 400}",
             f"--screenshot={shot}", page.as_uri()],
            check=True, capture_output=True,
        )
        image = Image.open(shot).crop((0, 0, width, height))
        image = image.convert("RGBA" if alpha else "RGB")
        out.parent.mkdir(parents=True, exist_ok=True)
        image.save(out)
        print(out, image.size, image.mode)


def main():
    from PIL import Image

    SWIFT.write_text(swift_shape())
    print(SWIFT)

    icons = ASSETS / "AppIcon.appiconset"
    render(icon(1024, YELLOW, INK), 1024, 1024, icons / "AppIcon.png", alpha=False)
    render(icon(1024, NIGHT, YELLOW), 1024, 1024, icons / "AppIcon-Dark.png", alpha=False)
    # Tinted: iOS recolors a grayscale image, so a light mark on a dark field.
    tinted = icons / "AppIcon-Tinted.png"
    render(icon(1024, "#101010", "#e6e6e6"), 1024, 1024, tinted, alpha=False)
    Image.open(tinted).convert("L").convert("RGB").save(tinted)

    launch = ASSETS / "LaunchLogo.imageset"
    for factor in (1, 2, 3):
        side = TILE_POINTS * factor
        suffix = "" if factor == 1 else f"@{factor}x"
        render(tile(side), side, side, launch / f"LaunchLogo{suffix}.png", alpha=True)


if __name__ == "__main__":
    main()
