"""The Library index on a temp folder of generated pictures. Nothing leaves this machine."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from sthyra_guard.library.index.catalog import IndexCatalog
from sthyra_guard.library.index.kinds import kind_of
from sthyra_guard.library.index.lookalike import StandInLookAlike
from sthyra_guard.library.index.lookalike_gpu import GpuLookAlike


def make_picture(path: Path, colour: tuple[int, int, int], stripe: tuple[int, int, int], size: int = 128) -> None:
    image = Image.new("RGB", (size, size), colour)
    ImageDraw.Draw(image).rectangle([0, size // 3, size, size // 2], fill=stripe)
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)


def listing(root: Path) -> dict[str, tuple[int, int]]:
    return {
        p.relative_to(root).as_posix(): (p.stat().st_size, p.stat().st_mtime_ns)
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


@pytest.fixture
def library(tmp_path: Path) -> Path:
    root = tmp_path / "library-files"
    make_picture(root / "wood" / "OakFloor.png", (150, 100, 50), (90, 60, 30))
    make_picture(root / "wood" / "walnut_panel.png", (90, 60, 40), (40, 25, 15))
    make_picture(root / "stone" / "marble-white.png", (235, 235, 230), (200, 200, 205))
    make_picture(root / "paint" / "sky-blue.png", (60, 120, 220), (20, 60, 150))
    (root / "assets").mkdir()
    (root / "assets" / "armchair.fbx").write_bytes(b"x" * 10)
    (root / "assets" / "notes.txt").write_text("not indexed")
    return root


@pytest.fixture
def catalog(tmp_path: Path):
    index = IndexCatalog(tmp_path / "data" / "library")
    yield index
    index.close()


def names(items: list[dict]) -> list[str]:
    return [i["relativePath"] for i in items]


def test_kinds() -> None:
    assert kind_of("a.JPG") == "picture"
    assert kind_of("a.tga") == "texture"
    assert kind_of("a.mat") == "material"
    for ext in ("max", "fbx", "obj", "gltf", "glb", "usd", "usda", "usdc", "usdz"):
        assert kind_of(f"a.{ext}") == "asset"
    assert (kind_of("a.pdf"), kind_of("a.mp4"), kind_of("a.exr"), kind_of("a.dwg")) == ("pdf", "video", "exr", "dwg")
    assert kind_of("a.txt") is None


def test_link_indexes_and_words_are_found(catalog: IndexCatalog, library: Path) -> None:
    folder = catalog.link(library, "Textures")
    assert folder["state"] == "indexed" and folder["itemCount"] == 5 and folder["indexedAt"]
    assert names(catalog.search("oak")) == ["wood/OakFloor.png"]  # prefix, camel case split
    assert names(catalog.search("walnut pan")) == ["wood/walnut_panel.png"]
    assert sorted(names(catalog.search("wood"))) == ["wood/OakFloor.png", "wood/walnut_panel.png"]  # folder name
    assert names(catalog.search("armchair", kind="asset")) == ["assets/armchair.fbx"]
    assert catalog.search("armchair", kind="picture") == []
    assert catalog.search("   ") == [] and catalog.search("nothinghere") == []
    assert catalog.search('"; ** ( OR') == []  # odd characters never break the query


def test_tags_are_searched(catalog: IndexCatalog, library: Path) -> None:
    catalog.link(library)
    item = catalog.search("marble")[0]
    catalog.set_tags(item["id"], ["Calacatta", "Kitchen"])
    assert names(catalog.search("kitch")) == ["stone/marble-white.png"]


def test_thumbnail_and_source_unknown(catalog: IndexCatalog, library: Path, tmp_path: Path) -> None:
    catalog.link(library)
    picture = catalog.search("oak")[0]
    assert picture["sourceUnknown"] is True and picture["licenceNote"] is None
    with Image.open(picture["thumbnail"]) as thumb:
        assert thumb.format == "JPEG" and max(thumb.size) <= 256
    assert Path(picture["thumbnail"]).is_relative_to(tmp_path / "data" / "library" / "thumbnails")
    assert catalog.search("armchair")[0]["thumbnail"] is None
    catalog.set_licence_note(picture["id"], {"licence": "CC0"})
    assert catalog.item(picture["id"])["sourceUnknown"] is False  # type: ignore[index]


def test_the_same_picture_is_first(catalog: IndexCatalog, library: Path) -> None:
    catalog.link(library)
    found = catalog.by_picture(library / "paint" / "sky-blue.png", k=3)
    assert found[0]["relativePath"] == "paint/sky-blue.png"
    assert found[0]["similarity"] == pytest.approx(1.0, abs=1e-3)
    assert len(found) == 3 and all(0.0 <= f["similarity"] <= 1.0 for f in found)
    assert [f["similarity"] for f in found] == sorted((f["similarity"] for f in found), reverse=True)


def test_a_resized_copy_is_first(catalog: IndexCatalog, library: Path, tmp_path: Path) -> None:
    catalog.link(library)
    for source in ("wood/OakFloor.png", "stone/marble-white.png", "paint/sky-blue.png"):
        small = tmp_path / "small.png"
        with Image.open(library / source) as image:
            image.resize((57, 57)).save(small)
        assert catalog.by_picture(small, k=1)[0]["relativePath"] == source


def test_a_changed_file_is_indexed_again(catalog: IndexCatalog, library: Path) -> None:
    folder = catalog.link(library)
    target = library / "wood" / "OakFloor.png"
    make_picture(target, (10, 200, 10), (0, 100, 0), size=200)
    os.utime(target, ns=(target.stat().st_atime_ns, target.stat().st_mtime_ns + 5_000_000_000))
    result = catalog.rescan(folder["id"])
    assert (result.updated, result.added, result.removed, result.unchanged) == (1, 0, 0, 4)
    assert catalog.by_picture(target, k=1)[0]["relativePath"] == "wood/OakFloor.png"
    assert catalog.by_picture(target, k=1)[0]["similarity"] == pytest.approx(1.0, abs=1e-3)
    assert catalog.rescan(folder["id"]).unchanged == 5


def test_a_new_file_arrives_and_a_removed_file_leaves(catalog: IndexCatalog, library: Path) -> None:
    folder = catalog.link(library)
    make_picture(library / "paint" / "red.png", (220, 30, 30), (120, 0, 0))
    assert catalog.rescan(folder["id"]).added == 1
    assert names(catalog.search("red")) == ["paint/red.png"]
    thumb = catalog.search("red")[0]["thumbnail"]
    (library / "wood" / "OakFloor.png").unlink()
    (library / "paint" / "red.png").unlink()
    assert catalog.rescan(folder["id"]).removed == 2
    assert catalog.search("oak") == [] and catalog.search("red") == []
    assert not Path(thumb).exists()
    assert catalog.folders()[0]["itemCount"] == 4
    assert all("OakFloor" not in f["relativePath"] for f in catalog.by_picture(library / "paint" / "sky-blue.png", k=10))


def test_an_unplugged_folder_is_drive_offline_and_keeps_its_items(catalog: IndexCatalog, library: Path, tmp_path: Path) -> None:
    folder = catalog.link(library)
    moved = tmp_path / "unplugged"
    shutil.move(str(library), str(moved))
    result = catalog.rescan(folder["id"])
    assert result.offline and result.removed == 0
    (listed,) = catalog.folders()
    assert listed["state"] == "drive-offline" and listed["itemCount"] == 5
    assert names(catalog.search("oak")) == ["wood/OakFloor.png"]
    shutil.move(str(moved), str(library))  # plugged in again
    catalog.rescan(folder["id"])
    assert catalog.folders()[0]["state"] == "indexed" and catalog.folders()[0]["itemCount"] == 5


def test_nothing_is_written_inside_the_linked_folder(catalog: IndexCatalog, library: Path) -> None:
    before = listing(library)
    folder = catalog.link(library)
    catalog.by_picture(library / "paint" / "sky-blue.png")
    catalog.rescan(folder["id"])
    catalog.unlink(folder["id"])
    assert listing(library) == before
    assert not any(p.name.startswith(".") for p in library.rglob("*"))


def test_unlink_forgets_the_folder_only(catalog: IndexCatalog, library: Path) -> None:
    folder = catalog.link(library)
    assert catalog.unlink(folder["id"]) is True and catalog.unlink(folder["id"]) is False
    assert catalog.folders() == [] and catalog.search("oak") == []
    assert (library / "wood" / "OakFloor.png").exists()


def test_linking_twice_and_the_index_survives_a_restart(tmp_path: Path, library: Path) -> None:
    first = IndexCatalog(tmp_path / "lib")
    a = first.link(library)
    assert first.link(library)["id"] == a["id"] and len(first.folders()) == 1
    first.close()
    second = IndexCatalog(tmp_path / "lib")
    try:
        assert second.folders()[0]["itemCount"] == 5
        assert names(second.search("oak")) == ["wood/OakFloor.png"]
        assert second.rescan(a["id"]).unchanged == 5
    finally:
        second.close()
    assert (tmp_path / "lib" / "index.sqlite").exists()


def test_the_model_stand_in_and_the_gpu_model() -> None:
    model = StandInLookAlike()
    assert model.dims == 8 * 8 * 8 + 16 * 16
    with pytest.raises(RuntimeError, match="runs on the workstation's GPU"):
        GpuLookAlike()


def test_an_unreadable_picture_is_kept_by_its_words(catalog: IndexCatalog, tmp_path: Path) -> None:
    root = tmp_path / "broken"
    root.mkdir()
    (root / "damaged.png").write_bytes(b"not a picture")
    catalog.link(root)
    (item,) = catalog.search("damaged")
    assert item["thumbnail"] is None
