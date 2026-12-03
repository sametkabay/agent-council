#!/usr/bin/env python3
"""Build the PWA PNG icons from the same motif as the favicon in index.html."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "public" / "icons"
BG = (18, 21, 28, 255)  # #12151C
ACCENT = (98, 80, 240, 255)  # #6250F0


def draw_mark(size: int, *, pad_ratio: float = 0.0, radius_ratio: float = 0.22) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = int(size * pad_ratio)
    box = [pad, pad, size - pad - 1, size - pad - 1]
    radius = max(1, int((size - 2 * pad) * radius_ratio))
    draw.rounded_rectangle(box, radius=radius, fill=BG)
    cx = cy = size / 2
    r = (size - 2 * pad) * (8 / 32)
    stroke = max(2, int((size - 2 * pad) * (3 / 32)))
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=ACCENT, width=stroke)
    return img


def save(name: str, img: Image.Image) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / name
    img.save(path, format="PNG", optimize=True)
    print(f"wrote {path} {img.size}")


def main() -> None:
    save("icon-192.png", draw_mark(192))
    save("icon-512.png", draw_mark(512))
    mask = Image.new("RGBA", (512, 512), BG)
    mask.alpha_composite(draw_mark(512, pad_ratio=0.12))
    save("icon-maskable-512.png", mask)
    apple = Image.new("RGBA", (180, 180), BG)
    apple.alpha_composite(draw_mark(180))
    save("apple-touch-icon.png", apple.convert("RGB").convert("RGBA"))


if __name__ == "__main__":
    main()
