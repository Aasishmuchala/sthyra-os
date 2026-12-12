from __future__ import annotations

import hashlib

import pytest
from PIL import Image, ImageChops

from sthyra_guard.pictures import watermark


def plain(path, size=(640, 400)):
    Image.new("RGB", size, (120, 140, 160)).save(path)


def test_mark_changes_pixels_in_the_corner_only(tmp_path):
    src, out = tmp_path / "a.png", tmp_path / "out" / "a-concept.png"
    plain(src)
    watermark.apply(src, out)
    a, b = Image.open(src).convert("RGB"), Image.open(out).convert("RGB")
    assert a.size == b.size
    corner = (a.width // 2, a.height // 2, a.width, a.height)
    assert ImageChops.difference(a.crop(corner), b.crop(corner)).getbbox() is not None
    far = (0, 0, a.width // 2, a.height // 2)
    assert ImageChops.difference(a.crop(far), b.crop(far)).getbbox() is None


def test_source_file_is_unchanged(tmp_path):
    src = tmp_path / "a.png"
    plain(src)
    before = hashlib.sha256(src.read_bytes()).hexdigest()
    watermark.apply(src, tmp_path / "b.png")
    assert hashlib.sha256(src.read_bytes()).hexdigest() == before


def test_refuses_to_write_over_the_source(tmp_path):
    src = tmp_path / "a.png"
    plain(src)
    before = src.read_bytes()
    with pytest.raises(ValueError):
        watermark.apply(src, src)
    assert src.read_bytes() == before


def test_jpeg_works(tmp_path):
    src = tmp_path / "a.jpg"
    Image.new("RGB", (300, 200), (10, 20, 30)).save(src)
    out = watermark.apply(src, tmp_path / "b.jpg")
    assert Image.open(out).size == (300, 200)
