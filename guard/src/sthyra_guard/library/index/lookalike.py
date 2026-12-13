"""Look-alike matching: the model interface and the cheap stand-in for the workstation's GPU model."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Protocol

from PIL import Image

from .thumbs import _flatten

BINS = 8
GREY = 16


class LookAlikeModel(Protocol):
    name: str
    dims: int

    def embed(self, path: Path) -> list[float]:
        """A signature of the picture at `path`, `dims` numbers long, comparable by cosine."""
        ...


def _unit(values: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in values))
    return [v / norm for v in values] if norm else values


class StandInLookAlike:
    """A normalised 8x8x8 colour histogram plus a 16x16 grey image. Cheap, runs anywhere, finds copies and resized copies."""

    name = "stand-in-histogram-v1"
    dims = BINS**3 + GREY * GREY

    def embed(self, path: Path) -> list[float]:
        with Image.open(path) as image:
            image.draft("RGB", (128, 128))
            rgb = _flatten(image).resize((64, 64), Image.Resampling.BILINEAR)
        histogram = [0.0] * BINS**3
        shift = 8 - BINS.bit_length() + 1  # 256 / 8 = 32 per bin
        raw = rgb.tobytes()
        for at in range(0, len(raw), 3):
            histogram[((raw[at] >> shift) * BINS + (raw[at + 1] >> shift)) * BINS + (raw[at + 2] >> shift)] += 1.0
        grey = rgb.convert("L").resize((GREY, GREY), Image.Resampling.BOX)
        pixels = [float(v) for v in grey.tobytes()]
        # Each half has unit length, so the colours and the layout count equally.
        return _unit(histogram) + _unit(pixels)


def cosine(a: list[float], b: list[float]) -> float:
    """Similarity 0..1 of two signatures (their entries are never negative)."""
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    if not norm:
        return 0.0
    return max(0.0, min(1.0, dot / norm))
