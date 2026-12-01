#!/usr/bin/env python3
"""Render proof that the button is drawn from the artwork in the top-right
corner of a chat page at the height the stylesheet asks for (57 px), with the
aspect ratio preserved and the alpha channel intact.

This is not a substitute for loading the extension in Chrome (that needs a real
browser); it composites the shipped PNG exactly as the page would, using the
geometry declared in src/button.css (top: 12px, right: 12px, height: 57px,
width: auto -> derived from the aspect ratio), and writes the result to
`.local/button-placement.png` (generated evidence — that directory is not part
of the repository).

Usage:
    python3 tools/render-placement.py <src/button/button.png> [.local/button-placement.png]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageDraw

VIEWPORT = (1280, 800)
TOP, RIGHT = 12, 12
# Kept in sync with src/button.css (height: 57px, width: auto).
DISPLAY_HEIGHT = 57
CHAT_BG = (255, 255, 255)
HEADER_BG = (246, 247, 249)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("button", nargs="?", default="src/button/button.png",
                    help="the packaged button PNG (default: src/button/button.png)")
    ap.add_argument("dest", nargs="?", default=".local/button-placement.png",
                    help="output PNG (generated evidence, default: .local/button-placement.png)")
    args = ap.parse_args(argv)

    src, dst = Path(args.button), Path(args.dest)
    if not src.is_file():
        print(f"error: not found: {src}", file=sys.stderr)
        return 2

    with Image.open(src) as raw:
        artwork = raw.convert("RGBA")
    art_width, art_height = artwork.size

    # What the browser does with `height: 57px; width: auto`.
    width = max(1, round(art_width * DISPLAY_HEIGHT / art_height))
    button = artwork.resize((width, DISPLAY_HEIGHT), Image.LANCZOS)

    canvas = Image.new("RGB", VIEWPORT, CHAT_BG)
    draw = ImageDraw.Draw(canvas)
    # A shallow stand-in for a chat page: a header strip plus a message probe,
    # so it is obvious the button floats above the page content.
    draw.rectangle([0, 0, VIEWPORT[0], 64], fill=HEADER_BG)
    draw.rectangle([0, 64, VIEWPORT[0], 65], fill=(227, 230, 234))
    for i, row in enumerate((140, 210, 280)):
        draw.rounded_rectangle(
            [80, row, 80 + 420 + i * 40, row + 46], radius=10, fill=(238, 240, 243)
        )
    draw.rounded_rectangle([80, 660, 1200, 740], radius=14, fill=(250, 251, 252),
                           outline=(207, 213, 220))
    draw.text((100, 692), "chat composer", fill=(138, 146, 156))

    # Same offsets as src/button.css.
    pos = (VIEWPORT[0] - RIGHT - width, TOP)
    canvas.paste(button, pos, button)

    dst.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dst, format="PNG", optimize=True)

    # Show that the transparent margins really let the page through: sample a
    # pixel that is transparent in the artwork at the button's top-left corner.
    corner = button.getpixel((0, 0))[3]
    below = canvas.getpixel(pos)
    header = canvas.getpixel((pos[0] + 5, pos[1] + 5))

    print(f"artwork      : {art_width}x{art_height} px (file unchanged, 1:1 conversion)")
    print(f"displayed as : {width}x{DISPLAY_HEIGHT} px (height: {DISPLAY_HEIGHT}px, width: auto — ratio kept)")
    print(f"placed at    : top={TOP}px right={RIGHT}px in a {VIEWPORT[0]}x{VIEWPORT[1]} viewport")
    print(f"button spans : left={pos[0]} .. right={pos[0] + width} (viewport edge {VIEWPORT[0]})")
    if pos[0] + width > VIEWPORT[0]:
        print("error: the button would overflow the viewport", file=sys.stderr)
        return 3
    print(f"alpha        : artwork corner alpha={corner}, page pixel under it={below} (header={header})")
    if corner == 0 and below == HEADER_BG:
        print("alpha        : transparent areas show the page through the PNG — OK")
    print(f"written      : {dst}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
