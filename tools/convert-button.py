#!/usr/bin/env python3
"""Convert the supplied button artwork (TIFF) into a PNG, 1:1.

This is a container change only — the pixel data and the alpha channel are
preserved exactly. Nothing is resized, cropped, recoloured or redrawn.

Usage:
    python3 tools/convert-button.py <source.tif> <dest.png>

Exit code 0 means the produced PNG is pixel-identical to the source
(decode -> compare -> only then keep the file).
"""
from __future__ import annotations

import argparse
import hashlib
import sys
from pathlib import Path

from PIL import Image


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", help="input .tif/.tiff file (RGBA)")
    ap.add_argument("dest", help="output .png file")
    args = ap.parse_args(argv)

    src, dst = Path(args.source), Path(args.dest)
    if not src.is_file():
        print(f"error: source not found: {src}", file=sys.stderr)
        return 2

    with Image.open(src) as raw:
        source_mode = raw.mode
        source_size = raw.size
        source = raw.convert("RGBA")

    # PNG has no place for the TIFF DPI tag semantics we care about here, but
    # keeping the physical size metadata makes the file easier to inspect.
    dpi = None
    with Image.open(src) as raw:
        dpi = raw.info.get("dpi")

    dst.parent.mkdir(parents=True, exist_ok=True)
    save_kwargs = {"format": "PNG", "optimize": True}
    if dpi:
        save_kwargs["dpi"] = dpi
    source.save(dst, **save_kwargs)

    with Image.open(dst) as check:
        check.load()
        assert check.format == "PNG", f"unexpected format {check.format}"
        if check.size != source_size:
            print(f"error: size changed {source_size} -> {check.size}", file=sys.stderr)
            return 3
        if check.convert("RGBA").tobytes() != source.tobytes():
            print("error: pixel data differs from the source", file=sys.stderr)
            return 4
        dest_size, dest_mode = check.size, check.mode

    alpha = source.getchannel("A")
    opaque = alpha.histogram()[255]
    print("converted 1:1 (no resize, alpha preserved)")
    print(f"  source : {src}  mode={source_mode} size={source_size}")
    print(f"  dest   : {dst}  mode={dest_mode} size={dest_size}")
    print(f"  alpha  : bbox={alpha.getbbox()} extrema={alpha.getextrema()} opaque_px={opaque}")
    print(f"  sha256 : source={sha256(src)}")
    print(f"           dest  ={sha256(dst)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
