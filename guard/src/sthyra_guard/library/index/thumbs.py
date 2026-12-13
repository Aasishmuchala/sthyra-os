"""Thumbnails: 256 px JPEG for raster pictures. Other kinds have none yet (EXR, PDF, video, the .max thumbnail come later)."""

from __future__ import annotations

from pathlib import Path

from PIL import Image

THUMB_SIZE = 256


def make_thumbnail(source: Path, dest: Path) -> bool:
    """Write a thumbnail of `source` to `dest` (never inside the linked folder). False when Pillow cannot read it."""
    try:
        with Image.open(source) as image:
            image.draft("RGB", (THUMB_SIZE * 2, THUMB_SIZE * 2))
            rgb = _flatten(image)
            rgb.thumbnail((THUMB_SIZE, THUMB_SIZE))
            dest.parent.mkdir(parents=True, exist_ok=True)
            rgb.save(dest, "JPEG", quality=85)
        return True
    except Exception:
        # Any unreadable or damaged file just has no thumbnail.
        return False


def _flatten(image: Image.Image) -> Image.Image:
    """RGB with transparency laid over white."""
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        base = Image.new("RGB", rgba.size, (255, 255, 255))
        base.paste(rgba, mask=rgba.getchannel("A"))
        return base
    return image.convert("RGB")
