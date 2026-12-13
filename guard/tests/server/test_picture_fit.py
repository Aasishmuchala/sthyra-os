"""A picture the AI is sent on a Cloud Allowed Project is shrunk to what the model takes first."""

import io
from pathlib import Path

from PIL import Image

from sthyra_guard.areas.pictures import MODEL_LONG_SIDE
from sthyra_guard.core.ceilings import _read_picture


def _png(path: Path, size: tuple[int, int]) -> Path:
    Image.new("RGB", size, (120, 90, 60)).save(path, format="PNG")
    return path


def test_a_large_render_is_shrunk_before_it_is_sent(tmp_path: Path) -> None:
    picture = _read_picture(_png(tmp_path / "region-big.png", (4000, 2000)), "region-big.png")
    assert picture is not None
    with Image.open(io.BytesIO(picture.data)) as sent:
        assert max(sent.size) <= MODEL_LONG_SIDE
        assert sent.size[0] / sent.size[1] == 2


def test_a_small_grab_is_sent_as_it_is(tmp_path: Path) -> None:
    path = _png(tmp_path / "viewport-small.png", (800, 600))
    picture = _read_picture(path, "viewport-small.png")
    assert picture is not None
    assert picture.data == path.read_bytes()


def test_a_file_that_is_not_a_picture_is_not_sent(tmp_path: Path) -> None:
    path = tmp_path / "broken.png"
    path.write_bytes(b"not a picture")
    assert _read_picture(path, "broken.png") is None
