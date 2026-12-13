"""The Concept mark: a Concept is watermarked when it is saved (architecture section 10)."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WORD = "Concept"
MARGIN = 12


def _font(height: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    try:
        return ImageFont.load_default(size=height)
    except TypeError:  # Pillow without a sized default font
        return ImageFont.load_default()


def apply(path: Path | str, dest: Path | str) -> Path:
    """Write a copy of `path` at `dest` with the word "Concept" drawn in its bottom-right corner.

    The source is only read. Refuses to write over the source.
    """
    src, out = Path(path), Path(dest)
    if out.resolve() == src.resolve():
        raise ValueError("The mark is written to a copy; it never changes the source picture.")
    with Image.open(src) as img:
        img.load()
        fmt = img.format
        base = img.convert("RGBA")
    height = max(14, base.height // 14)
    font = _font(height)
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    left, top, right, bottom = draw.textbbox((0, 0), WORD, font=font)
    w, h = right - left, bottom - top
    x = max(0, base.width - w - MARGIN) - left
    y = max(0, base.height - h - MARGIN) - top
    pad = 6
    draw.rectangle((x + left - pad, y + top - pad, x + right + pad, y + bottom + pad), fill=(0, 0, 0, 150))
    draw.text((x, y), WORD, font=font, fill=(255, 255, 255, 255))
    marked = Image.alpha_composite(base, layer)
    out.parent.mkdir(parents=True, exist_ok=True)
    if (fmt or out.suffix.lstrip(".")).upper() in ("JPEG", "JPG") or out.suffix.lower() in (".jpg", ".jpeg"):
        marked.convert("RGB").save(out, quality=95)
    else:
        marked.save(out)
    return out
