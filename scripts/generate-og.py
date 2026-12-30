#!/usr/bin/env python3
"""Render design/og-card.html to public/og-image.png (1200x630).

Requires the system `playwright` Python package with Chromium installed.
Usage: python3 scripts/generate-og.py
"""
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "design" / "og-card.html"
OUT = ROOT / "public" / "og-image.png"


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
        page.goto(SRC.as_uri(), wait_until="networkidle")
        page.evaluate("document.fonts.ready.then(() => true)")
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT), clip={"x": 0, "y": 0, "width": 1200, "height": 630})
        browser.close()
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
