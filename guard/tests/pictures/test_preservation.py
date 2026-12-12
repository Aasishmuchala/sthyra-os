from __future__ import annotations

import random

from PIL import Image, ImageDraw

from sthyra_guard.pictures import preservation, watermark

W, H = 640, 400


def building(path, *, dx=0, dy=0, palette=0):
    """A synthetic elevation: sky, a block with a grid of windows, a door, a roof line."""
    sky, wall, glass, door = [
        ((190, 215, 240), (200, 180, 150), (60, 80, 110), (90, 60, 40)),
        ((250, 205, 160), (120, 130, 140), (230, 235, 200), (30, 90, 60)),
    ][palette]
    img = Image.new("RGB", (W, H), sky)
    d = ImageDraw.Draw(img)
    d.rectangle((120 + dx, 90 + dy, 520 + dx, 360 + dy), fill=wall)
    d.polygon([(100 + dx, 90 + dy), (320 + dx, 40 + dy), (540 + dx, 90 + dy)], fill=door)
    for row in range(3):
        for col in range(5):
            x, y = 150 + dx + col * 75, 120 + dy + row * 70
            d.rectangle((x, y, x + 45, y + 40), fill=glass)
    d.rectangle((300 + dx, 290 + dy, 340 + dx, 360 + dy), fill=door)
    img.save(path)


def noisy(src, dest, seed=3):
    rng = random.Random(seed)
    img = Image.open(src).convert("RGB")
    px = img.load()
    for _ in range(W * H // 6):
        x, y = rng.randrange(W), rng.randrange(H)
        r, g, b = px[x, y]
        n = rng.randint(-6, 6)
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))
    img.save(dest)


def test_recoloured_same_outlines_is_not_moved(tmp_path):
    building(tmp_path / "a.png")
    building(tmp_path / "b.png", palette=1)
    res = preservation.compare(tmp_path / "a.png", tmp_path / "b.png")
    assert res["moved"] is False
    assert res["score"] >= 0.95
    assert res["threshold"] == preservation.THRESHOLD


def test_identical_and_noisy_copy_are_not_moved(tmp_path):
    building(tmp_path / "a.png")
    noisy(tmp_path / "a.png", tmp_path / "n.png")
    assert preservation.compare(tmp_path / "a.png", tmp_path / "a.png")["score"] == 1.0
    assert preservation.compare(tmp_path / "a.png", tmp_path / "n.png")["moved"] is False


def test_outlines_shifted_12_px_is_moved(tmp_path):
    building(tmp_path / "a.png")
    building(tmp_path / "b.png", dx=12)
    building(tmp_path / "c.png", dy=12, palette=1)
    for name in ("b.png", "c.png"):
        res = preservation.compare(tmp_path / "a.png", tmp_path / name)
        assert res["moved"] is True, res
        assert res["score"] < preservation.THRESHOLD


def test_small_drift_within_tolerance_is_not_moved(tmp_path):
    building(tmp_path / "a.png")
    building(tmp_path / "b.png", dx=1)
    assert preservation.compare(tmp_path / "a.png", tmp_path / "b.png")["moved"] is False


def test_result_of_another_size_is_compared_at_the_source_size(tmp_path):
    building(tmp_path / "a.png")
    Image.open(tmp_path / "a.png").resize((W * 2, H * 2)).save(tmp_path / "big.png")
    assert preservation.compare(tmp_path / "a.png", tmp_path / "big.png")["moved"] is False


def test_agreement_on_the_test_pictures(tmp_path):
    """The measured agreement: every pair is judged as it was built."""
    building(tmp_path / "a.png")
    cases = []
    for palette in (0, 1):
        for dx, dy in ((0, 0), (1, 1), (12, 0), (0, 12), (12, 12), (-12, 0)):
            building(tmp_path / "r.png", dx=dx, dy=dy, palette=palette)
            res = preservation.compare(tmp_path / "a.png", tmp_path / "r.png")
            cases.append(((dx, dy) not in ((0, 0), (1, 1)), res["moved"]))
    assert all(want == got for want, got in cases)
