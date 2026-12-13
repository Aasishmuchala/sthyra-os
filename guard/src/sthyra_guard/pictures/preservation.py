"""The preservation check for a Finish (architecture section 10).

A Finish starts from a real render. The result is compared with that render along the building's outlines; if the
outlines have moved, the result is flagged and offered as a Concept instead.

How it decides: both pictures are made grey and the same size, their outlines are found with a Sobel gradient, and
only the strongest outlines are kept (the top share of the gradient, so a recolour or a change of light does not
change which lines count). Then, each way, the share of one picture's outline pixels that lie within `TOLERANCE_PX`
of the other's outline is measured. The score is the lower of the two shares, so lines that vanish and lines that
appear both lower it. `moved` is true when the score is below `THRESHOLD`.
"""

from __future__ import annotations

from pathlib import Path
from typing import TypedDict

from PIL import Image, ImageChops, ImageFilter

# Roadmap Stage 9: to be measured on twenty real renders. Until then this is a value read off synthetic pictures
# (same outlines recoloured score 0.95 and above; outlines moved 12 px score 0.61 and below; a 4 px drift scores about 0.82).
# [box] Stage 9: measure this pass mark on twenty real renders against the owner's own judgement (roadmap Stage 9, at least 18 of 20).
THRESHOLD = 0.75

# How far an outline may drift and still count as the same outline.
TOLERANCE_PX = 2
# The share of pixels, strongest gradient first, that count as an outline.
EDGE_SHARE = 0.08
# A gradient weaker than this (of 0..255 grey steps) is never an outline, however flat the picture.
MIN_EDGE_STRENGTH = 24
# Both pictures are compared at most this wide, so a large render stays quick.
MAX_SIDE = 1024


class PreservationResult(TypedDict):
    score: float
    moved: bool
    threshold: float


def _grey(path: Path | str, size: tuple[int, int] | None) -> Image.Image:
    with Image.open(path) as img:
        img.load()
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGBA")
            flat = Image.new("RGBA", img.size, (255, 255, 255, 255))
            img = Image.alpha_composite(flat, img)
        grey = img.convert("L")
    if size is not None and grey.size != size:
        grey = grey.resize(size, Image.Resampling.LANCZOS)
    return grey


def _outline(grey: Image.Image) -> Image.Image:
    """A 0/255 picture of the strongest outlines."""
    grey = grey.filter(ImageFilter.GaussianBlur(1))
    gx = grey.filter(ImageFilter.Kernel((3, 3), (-1, 0, 1, -2, 0, 2, -1, 0, 1), scale=1, offset=128))
    gy = grey.filter(ImageFilter.Kernel((3, 3), (-1, -2, -1, 0, 0, 0, 1, 2, 1), scale=1, offset=128))
    mag = ImageChops.add(
        ImageChops.difference(gx, Image.new("L", gx.size, 128)),
        ImageChops.difference(gy, Image.new("L", gy.size, 128)),
    )
    hist = mag.histogram()
    total = sum(hist)
    keep = max(1, int(total * EDGE_SHARE))
    cut, seen = 255, 0
    for level in range(255, -1, -1):
        seen += hist[level]
        cut = level
        if seen >= keep:
            break
    cut = max(cut, MIN_EDGE_STRENGTH)
    return mag.point(lambda v: 255 if v >= cut else 0)


def _covered(edges: Image.Image, by: Image.Image) -> float:
    """The share of `edges` pixels that lie within the tolerance of a `by` pixel."""
    count = edges.histogram()[255]
    if count == 0:
        return 1.0 if by.histogram()[255] == 0 else 0.0
    near = by.filter(ImageFilter.MaxFilter(2 * TOLERANCE_PX + 1))
    hit = ImageChops.multiply(edges, near).histogram()[255]
    return hit / count


def compare(source_path: Path | str, result_path: Path | str) -> PreservationResult:
    with Image.open(source_path) as probe:
        width, height = probe.size
    scale = min(1.0, MAX_SIDE / max(width, height))
    size = (max(1, round(width * scale)), max(1, round(height * scale)))
    source = _outline(_grey(source_path, size))
    result = _outline(_grey(result_path, size))
    score = min(_covered(source, result), _covered(result, source))
    score = round(max(0.0, min(1.0, score)), 4)
    return {"score": score, "moved": score < THRESHOLD, "threshold": THRESHOLD}
