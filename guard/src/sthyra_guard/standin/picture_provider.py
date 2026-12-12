"""The picture service on the world's data, made here on this machine: nothing leaves it and nothing is paid.

The world's picture sources (five renders and two viewport grabs on Trifecta Veranza, and so on) have no files, so the
stand-in draws each once, as a plain elevation of a building, into the Guard's media folder (`pictures/sources/`).
From such a source it makes:
- a Finish ("Relight"): the same picture in warmer light, every outline where it was; except from a source the world
  marks `flagsFinish`, whose Finish comes back with its outlines moved 12 px, as the sample's flagged source does, so
  the Guard's preservation check finds it;
- a Concept ("Sketch"): a grey pencil-like version of the source.
The Guard marks a Concept and checks a Finish itself (areas/pictures.py); the stand-in only makes the picture.
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

from ..adapters.picture_provider import MODELS, PictureMade, PictureOrder
from ..errors import GuardError
from ..storage import safe_name

SOURCES_FOLDER = ("pictures", "sources")
WIDTH, HEIGHT = 640, 360
# How far a Finish from a flagged source moves its outlines.
MOVED_PX = 12

UNREADABLE_SOURCE = "The source picture could not be read, so no picture was made."


def _write_png(image: Image.Image, dest: Path) -> None:
    """Written beside its place and moved in, so a half-written picture is never seen."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = dest.with_name(f".{dest.name}.part")
    image.save(temp, format="PNG")
    os.replace(temp, dest)


def _draw_source(source: dict[str, Any]) -> Image.Image:
    """A stand-in render (or viewport grab) of the source: sky, a block with windows, a roof and a door. Drawn from
    the source's id alone, so the same source is always the same picture."""
    seed = hashlib.sha256(str(source.get("id")).encode("utf-8")).digest()
    grab = source.get("kind") == "viewport-grab"
    if grab:
        sky, wall, glass, roof = (78, 82, 88), (150, 150, 150), (110, 120, 130), (95, 95, 95)
    else:
        sky = (170 + seed[0] % 40, 200 + seed[1] % 30, 235)
        wall = (180 + seed[2] % 50, 160 + seed[3] % 40, 130 + seed[4] % 40)
        glass, roof = (55, 75, 105), (90, 60, 45)
    img = Image.new("RGB", (WIDTH, HEIGHT), sky)
    d = ImageDraw.Draw(img)
    left, right = 110 + seed[5] % 30, 520 - seed[6] % 30
    top, bottom = 90 + seed[7] % 20, 330
    d.rectangle((left, top, right, bottom), fill=wall)
    d.polygon([(left - 20, top), ((left + right) // 2, top - 50), (right + 20, top)], fill=roof)
    columns = 4 + seed[8] % 2
    step = (right - left - 40) // columns
    for row in range(3):
        for col in range(columns):
            x, y = left + 30 + col * step, top + 25 + row * 65
            d.rectangle((x, y, x + step - 30, y + 38), fill=glass)
    middle = (left + right) // 2
    d.rectangle((middle - 20, bottom - 60, middle + 20, bottom), fill=roof)
    if grab:
        # A viewport grab shows the model's edges, as 3ds Max's shaded view with edges does.
        d.rectangle((left, top, right, bottom), outline=(30, 30, 30), width=2)
    return img


def _relight(source: Image.Image, moved: bool) -> Image.Image:
    """Warmer, slightly brighter light; the outlines stay unless the world says this source's Finish moves them."""
    r, g, b = source.convert("RGB").split()
    warm = Image.merge("RGB", (r.point(lambda v: min(255, int(v * 1.12) + 6)), g.point(lambda v: min(255, int(v * 1.02))), b.point(lambda v: int(v * 0.84))))
    warm = ImageEnhance.Brightness(warm).enhance(1.04)
    if not moved:
        return warm
    shifted = Image.new("RGB", warm.size, warm.getpixel((0, 0)))
    shifted.paste(warm, (MOVED_PX, 0))
    return shifted


def _sketch(source: Image.Image) -> Image.Image:
    grey = ImageOps.grayscale(source)
    lines = ImageOps.invert(grey.filter(ImageFilter.FIND_EDGES))
    return ImageOps.autocontrast(Image.blend(grey, lines, 0.6)).convert("RGB")


class StandInPictureProvider:
    """Makes Finishes and Concepts from the world's sources, on this machine."""

    def __init__(self, media_dir: Path) -> None:
        self._media_dir = Path(media_dir)
        # Every order made, for a test to read.
        self.made: list[PictureOrder] = []

    def ready(self, connector_id: str) -> bool:
        # Whether the Connector is signed in is the Guard's check, made on its Quote; the stand-in itself is always there.
        return True

    def source_file(self, source: dict[str, Any]) -> Path | None:
        """The world source's stand-in picture, drawn once."""
        path = self._media_dir.joinpath(*SOURCES_FOLDER, f"{safe_name(str(source.get('id')))}.png")
        if not path.is_file():
            _write_png(_draw_source(source), path)
        return path

    def make(self, order: PictureOrder) -> PictureMade:
        try:
            with Image.open(order.source_path) as opened:
                opened.load()
                source = opened.convert("RGB")
        except (OSError, ValueError):
            raise GuardError("invalid-state", UNREADABLE_SOURCE) from None
        if order.label == "finish":
            made = _relight(source, moved=bool(order.source.get("flagsFinish")))
        else:
            made = _sketch(source)
        _write_png(made, order.dest)
        self.made.append(order)
        return PictureMade(order.dest, MODELS.get(order.connector_id, {}).get(order.label))


__all__ = ["MOVED_PX", "SOURCES_FOLDER", "StandInPictureProvider"]
