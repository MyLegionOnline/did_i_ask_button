#!/usr/bin/env python3
"""Derive the toolbar icons (16/48/128 px) from the supplied button artwork.

The icons are a technical artefact Chrome requires in order to show the
extension in chrome://extensions and in the toolbar. The button itself is
never derived from these files — `src/button.png` is the untouched source
artwork. Only the toolbar icon is scaled down here.

Usage:
    python3 tools/make-icons.py <source.tif> <out-dir>
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

SIZES = (16, 48, 128)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", help="input .tif/.tiff artwork")
    ap.add_argument("out_dir", help="directory that receives icon16/48/128.png")
    args = ap.parse_args(argv)

    src = Path(args.source)
    if not src.is_file():
        print(f"error: source not found: {src}", file=sys.stderr)
        return 2

    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)

    with Image.open(src) as raw:
        art = raw.convert("RGBA")

    # Keep the glyph square and centred: pad the wide artwork instead of
    # squashing it, so the aspect ratio survives.
    side = max(art.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(art, ((side - art.width) // 2, (side - art.height) // 2), art)

    written = []
    for size in SIZES:
        icon = square.resize((size, size), Image.LANCZOS)
        path = out / f"icon{size}.png"
        icon.save(path, format="PNG", optimize=True)
        written.append(path)

    print("icons written:")
    for path in written:
        with Image.open(path) as im:
            print(f"  {path} {im.size[0]}x{im.size[1]} {im.mode}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
