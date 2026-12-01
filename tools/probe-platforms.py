#!/usr/bin/env python3
"""Probe the eight supported sites from the container.

What this can establish: whether the host answers at all, whether it serves the
composer markup to an unauthenticated client, and which of the adapter selectors
in src/platforms.js are present in the served HTML.

What it cannot establish: whether the button is visible and the prompt is sent
in a logged-in Chrome with the extension loaded. That is a manual step; the
written-up results are working material kept outside the repository.

Usage:  python3 tools/probe-platforms.py [--json .local/platforms-probe.json]
"""
from __future__ import annotations

import argparse
import json
import re
import ssl
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
TIMEOUT = 20


def platforms_from_source() -> list[dict]:
    """Parses the PLATFORMS array of src/platforms.js (no node needed)."""
    src = (ROOT / "src" / "platforms.js").read_text(encoding="utf-8")
    entries = []
    for block in re.finditer(r"\{\s*id:\s*'([^']+)',(.*?)\n    \},", src, re.S):
        pid, body = block.group(1), block.group(2)
        label = re.search(r"label:\s*'([^']+)'", body).group(1)
        hosts = re.search(r"hosts:\s*\[([^\]]*)\]", body).group(1)
        hosts = [h.strip().strip("'") for h in hosts.split(",") if h.strip()]
        input_sel = re.search(r"input:\s*\[(.*?)\]", body, re.S).group(1)
        send_sel = re.search(r"send:\s*\[(.*?)\]", body, re.S).group(1)
        entries.append(
            {
                "id": pid,
                "label": label,
                "hosts": hosts,
                "input": re.findall(r"'([^']+)'", input_sel),
                "send": re.findall(r"'([^']+)'", send_sel),
            }
        )
    return entries


def fetch(url: str) -> tuple[int | None, str, str | None]:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT, context=ctx) as resp:
            body = resp.read(400_000).decode("utf-8", "replace")
            return resp.status, body, None
    except urllib.error.HTTPError as err:
        try:
            body = err.read(200_000).decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            body = ""
        return err.code, body, f"HTTP {err.code} {err.reason}"
    except Exception as err:  # noqa: BLE001
        return None, "", f"{type(err).__name__}: {err}"


MARKERS = {
    "chatgpt": ["prompt-textarea", 'data-testid="send-button"', "ProseMirror"],
    "claude": ["ProseMirror", 'aria-label="Send message"'],
    "gemini": ["ql-editor", "rich-textarea"],
    "perplexity": ["ask-input", "data-lexical-editor"],
    "deepseek": ["chat-input"],
    "qwen": ["chat-input", "text-area-box-web", "send-message-button"],
    "kimi": ["chat-input-editor", "data-lexical-editor"],
    "zai": ["chat-input", "send-message-button"],
}


def static_hit(html: str, selector: str) -> bool:
    """Cheap static check: does the served HTML carry the selector's key marker?"""
    if not html:
        return False
    if selector.startswith("#"):
        return f'id="{selector[1:]}"' in html
    attr = re.findall(r"\[([a-zA-Z-]+)([*^$]?=)?\"?([^\]\"]*)\"?\]", selector)
    for name, op, value in attr:
        if op:
            pattern = re.escape(value)
            if op == "*=":
                if re.search(rf'{name}="[^"]*{pattern}[^"]*"', html):
                    return True
            elif f'{name}="{value}"' in html:
                return True
        elif f"{name}=" in html:
            return True
    tag_match = re.match(r"^([a-zA-Z]+)", selector)
    if tag_match and not attr:
        return f"<{tag_match.group(1).lower()}" in html.lower()
    return False


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--json", help="also write the raw result as JSON here")
    args = ap.parse_args(argv)

    results = []
    for platform in platforms_from_source():
        hosts = []
        for host in platform["hosts"]:
            url = f"https://{host}/"
            status, html, error = fetch(url)
            markers = [m for m in MARKERS.get(platform["id"], []) if m in html]
            input_hits = [s for s in platform["input"] if static_hit(html, s)]
            send_hits = [s for s in platform["send"] if static_hit(html, s)]
            hosts.append(
                {
                    "host": host,
                    "url": url,
                    "status": status,
                    "error": error,
                    "html_bytes": len(html),
                    "composer_markers_in_served_html": markers,
                    "input_selectors_found_in_served_html": input_hits,
                    "send_selectors_found_in_served_html": send_hits,
                }
            )
            print(
                f"{platform['label']:<16} {host:<22} HTTP {str(status):<5} "
                f"html={len(html):>7}B  composer-marker: "
                f"{'yes' if markers else 'no':<3}  {','.join(markers) or '-'}"
            )
            if error:
                print(f"{'':16} └─ {error}")
        results.append(
            {"id": platform["id"], "label": platform["label"], "hosts": hosts}
        )

    if args.json:
        dest = Path(args.json)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(
            json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"\nraw results → {args.json}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
