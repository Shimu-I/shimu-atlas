"""Regenerate the app icons in frontend/public (needs Pillow: pip install pillow).

Original mark: an open book with a bookmark, in the Cherry Blossom palette.
Usage: python scripts/make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public"
PUCE, PEACH, RAISIN = (166, 86, 101), (255, 212, 167), (43, 24, 30)
SS = 4  # supersampling for smooth edges


def glyph(draw: ImageDraw.ImageDraw, size: int, scale: float) -> None:
    """Draw the book on a `size` canvas; `scale` is the share of the canvas the book occupies."""
    s = size * scale / 100
    ox = oy = size * (1 - scale) / 2
    pt = lambda x, y: (ox + x * s, oy + y * s)
    draw.polygon([pt(50, 30), pt(10, 22), pt(10, 74), pt(50, 82)], fill=PEACH)   # left page
    draw.polygon([pt(50, 30), pt(90, 22), pt(90, 74), pt(50, 82)], fill=PEACH)   # right page
    draw.line([pt(50, 30), pt(50, 82)], fill=PUCE, width=max(2, int(s * 2.2)))     # spine
    draw.polygon([pt(66, 24), pt(76, 25.6), pt(76, 52), pt(71, 47), pt(66, 52)], fill=RAISIN)  # bookmark


def render(size: int, scale: float, rounded: bool) -> Image.Image:
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.22), fill=PUCE)
    else:
        d.rectangle([0, 0, big, big], fill=PUCE)  # full bleed: the OS applies its own mask
    glyph(d, big, scale)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    render(192, 0.72, True).save(OUT / "icon-192.png")
    render(512, 0.72, True).save(OUT / "icon-512.png")
    render(512, 0.56, False).convert("RGB").save(OUT / "icon-maskable-512.png")  # glyph inside the 80% safe zone
    render(180, 0.66, False).convert("RGB").save(OUT / "apple-touch-icon.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
