"""The Holding Folder (library/holding.py, library/scanners.py, library/licence.py): the checks every incoming file
gets (type by content, the virus scan, the maps), filing refused until every check passed (and while the scan waits),
and filing into the first linked Library folder under Incoming/<Source name>/ with its Licence Note beside it."""

from __future__ import annotations

import io
import json
import subprocess
import threading
import zipfile
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.library.by_hand import ByHandFolder
from sthyra_guard.library.catalog_world import WorkstationCatalog, WorldCatalog, install_catalog
from sthyra_guard.library.holding import (
    EVERY_CHECK_FIRST,
    NEEDS_MAX,
    HoldingFolder,
    decide,
    inspect_maps,
    map_names,
    read_entry,
    starting_checks,
    type_of,
)
from sthyra_guard.library.index.catalog import IndexCatalog
from sthyra_guard.library.licence import POLY_HAVEN_CREDIT, folder_name, licence_text, missing_fields, note_beside, note_path
from sthyra_guard.library.scanners import (
    SCAN_RUNS_ON_WORKSTATION,
    DefenderScanner,
    SampleScanner,
    ScanOutcome,
    UnavailableScanner,
    scanner_for,
)
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"


class PassingScanner:
    """A scanner that finds nothing, for tests of what happens after a clean scan."""

    name = "test-clean"
    slow = False

    def __init__(self) -> None:
        self.scanned: list[Path] = []

    def scan(self, path: Path) -> ScanOutcome:
        self.scanned.append(path)
        return ScanOutcome("passed", "Nothing found by the test scanner.")


class GatedScanner:
    """A slow scanner that waits until the test lets it finish."""

    name = "test-gated"
    slow = True

    def __init__(self) -> None:
        self.started = threading.Event()
        self.release = threading.Event()

    def scan(self, path: Path) -> ScanOutcome:
        self.started.set()
        self.release.wait(10)
        return ScanOutcome("passed", "Nothing found by the test scanner.")


def picture_bytes(size: int, fmt: str = "PNG") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (size, size), (120, 110, 100)).save(buffer, fmt)
    return buffer.getvalue()


def material_zip(path: Path, size: int = 64, maps: tuple[str, ...] = ("diff", "rough", "nor_gl")) -> Path:
    with zipfile.ZipFile(path, "w") as archive:
        for name in maps:
            archive.writestr(f"slab_{name}_1k.png", picture_bytes(size))
    return path


def world(config: GuardConfig, catalog_scanner: Any) -> GuardKernel:
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})
    install_catalog(k, WorldCatalog(config, scanner=catalog_scanner))
    return k


def join_checks() -> None:
    """Waits for the checks running in threads of their own."""
    for thread in threading.enumerate():
        if isinstance(thread, threading.Timer):
            thread.join(10)


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def by_hand(config: GuardConfig, name: str, data: bytes) -> Path:
    config.by_hand_dir.mkdir(parents=True, exist_ok=True)
    path = config.by_hand_dir / name
    path.write_bytes(data)
    return path


def file_by_hand(k: GuardKernel, name: str, kind: str = "material", source: str = "poliigon") -> dict[str, Any]:
    return call(k, "library.fileByHand", {"fileName": name, "sourceId": source, "otherSourceName": None, "licence": "Poliigon standard licence", "account": "Studio account", "kind": kind})


def check(item: dict[str, Any], name: str) -> dict[str, Any]:
    return next(c for c in item["checks"] if c["name"] == name)


# ---------------------------------------------------------------- File type, by content
def test_the_file_type_is_read_from_the_contents_not_the_name(tmp_path: Path) -> None:
    good = material_zip(tmp_path / "slab.zip")
    assert type_of(good, "slab.zip").ok and type_of(good, "slab.zip").detail == "ZIP of texture maps, as expected"

    renamed = tmp_path / "setup.zip"
    renamed.write_bytes(b"MZ" + bytes(62))
    finding = type_of(renamed, "setup.zip")
    assert not finding.ok
    assert finding.detail == "This file is named .zip but its contents are not a ZIP archive. The Library does not take it; it can only be discarded."

    pdf = tmp_path / "brochure.pdf"
    pdf.write_bytes(b"%PDF-1.7")
    assert type_of(pdf, "brochure.pdf").detail == "A .pdf file is not a material or an asset. The Library does not take it; it can only be discarded."
    bare = tmp_path / "README"
    bare.write_bytes(b"text")
    assert type_of(bare, "README").detail.startswith("A .unknown file is not a material or an asset.")

    fbx = tmp_path / "chair.fbx"
    fbx.write_bytes(b"Kaydara FBX Binary  \x00\x1a\x00" + bytes(40))
    assert type_of(fbx, "chair.fbx").detail == "FBX scene"
    ascii_fbx = tmp_path / "chair2.fbx"
    ascii_fbx.write_bytes(b"; FBX 7.4.0 project file\n")
    assert type_of(ascii_fbx, "chair2.fbx").ok
    scene = tmp_path / "tree.max"
    scene.write_bytes(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + bytes(100))
    assert type_of(scene, "tree.max").detail == "3ds Max scene"
    fake_png = tmp_path / "wall.png"
    fake_png.write_bytes(picture_bytes(8, "JPEG"))
    assert not type_of(fake_png, "wall.png").ok
    broken_zip = tmp_path / "broken.zip"
    broken_zip.write_bytes(b"PK\x03\x04" + bytes(20))
    assert not type_of(broken_zip, "broken.zip").ok


def test_a_folder_entry_is_checked_file_by_file(tmp_path: Path) -> None:
    maps = tmp_path / "travertine"
    maps.mkdir()
    (maps / "t_diff_1k.jpg").write_bytes(picture_bytes(16, "JPEG"))
    (maps / "t_rough_1k.jpg").write_bytes(picture_bytes(16, "JPEG"))
    assert type_of(maps, "travertine").detail == "2 texture maps, as expected"

    model = tmp_path / "fig"
    (model / "textures").mkdir(parents=True)
    (model / "fig.gltf").write_bytes(b'{"asset": {"version": "2.0"}}')
    (model / "fig.bin").write_bytes(bytes(16))
    (model / "textures" / "fig_diff.jpg").write_bytes(picture_bytes(8, "JPEG"))
    assert type_of(model, "fig").detail == "A model with 2 files beside it, as expected"

    (maps / "run.exe").write_bytes(b"MZ")
    assert type_of(maps, "travertine").detail.startswith("run.exe: A .exe file is not a material or an asset.")
    empty = tmp_path / "empty"
    empty.mkdir()
    assert not type_of(empty, "empty").ok


def test_the_maps_of_a_material_are_read_from_its_pictures(tmp_path: Path) -> None:
    assert map_names("travertine_slab_nor_gl_1k.png") == ["Normal"]
    assert map_names("Concrete034_1K-JPG_Color.jpg") == ["Colour"]
    assert map_names("x_arm_2k.jpg") == ["Ambient occlusion", "Roughness", "Metalness"]

    full = inspect_maps(material_zip(tmp_path / "full.zip", size=2048))
    assert full == [{"label": "Maps", "value": "Colour, roughness, normal", "flag": "ok"}, {"label": "Resolution", "value": "2048 × 2048", "flag": "ok"}]

    small = inspect_maps(material_zip(tmp_path / "small.zip", size=1024, maps=("diff", "nor")))
    assert {"label": "Worth knowing", "value": "No roughness map", "flag": "warning"} in small
    assert {"label": "Worth knowing", "value": "The largest map is 1K", "flag": "warning"} in small
    empty = tmp_path / "nothing.zip"
    with zipfile.ZipFile(empty, "w") as archive:
        archive.writestr("readme.txt", "no maps")
    assert {"label": "Worth knowing", "value": "No texture maps were found inside", "flag": "warning"} in inspect_maps(empty)


def test_decide_keeps_the_samples_order_and_waits_for_3ds_max(tmp_path: Path) -> None:
    scene = tmp_path / "tree.max"
    scene.write_bytes(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + bytes(100))
    found = read_entry(scene, "tree.max", "asset", SampleScanner(), inspect=False)
    checks = starting_checks("tree.max", "asset")
    detached = decide(checks, found, [], file_name="tree.max", connected=False, stand_in=True)
    assert [(c["name"], c["state"]) for c in detached] == [
        ("File type", "passed"),
        ("Virus scan", "passed"),
        ("Opened with embedded scripts blocked", "waiting"),
        ("Asset checks", "waiting"),
    ]
    assert detached[2]["detail"] == NEEDS_MAX
    attached = decide(checks, found, [{"label": "Worth knowing", "value": "x", "flag": "warning"}], file_name="tree.max", connected=True, stand_in=True)
    assert attached[3]["detail"] == "Done. 1 worth knowing; see the facts."
    # A real scene file waits for a background 3ds Max that is not set up yet, even with a scene attached.
    real = decide(checks, found, [], file_name="tree.max", connected=True, stand_in=False)
    assert [c["state"] for c in real] == ["passed", "passed", "waiting", "waiting"]

    bad = tmp_path / "tree2.max"
    bad.write_bytes(b"not a scene")
    failed = decide(checks, read_entry(bad, "tree2.max", "asset", SampleScanner(), inspect=False), [], file_name="tree2.max", connected=True, stand_in=True)
    assert [c["state"] for c in failed] == ["failed", "waiting", "waiting", "waiting"]
    assert failed[1]["detail"] == "Not run: the file type check failed."


# ---------------------------------------------------------------- scanners
def test_defender_runs_a_custom_scan_of_the_one_path_and_reads_its_exit_code(tmp_path: Path) -> None:
    seen: list[list[str]] = []

    def runner(code: int) -> Any:
        def run(command: list[str], timeout_s: float) -> int:
            seen.append(command)
            return code

        return run

    target = tmp_path / "slab.zip"
    clean = DefenderScanner(program=Path("C:/Defender/MpCmdRun.exe"), runner=runner(0))
    assert clean.scan(target) == ScanOutcome("passed", "Microsoft Defender found nothing.")
    assert seen[0] == [str(Path("C:/Defender/MpCmdRun.exe")), "-Scan", "-ScanType", "3", "-File", str(target)]
    assert DefenderScanner(runner=runner(2)).scan(target).state == "failed"
    assert DefenderScanner(runner=runner(5)).scan(target).state == "waiting"

    def too_long(command: list[str], timeout_s: float) -> int:
        raise subprocess.TimeoutExpired(command, timeout_s)

    def missing(command: list[str], timeout_s: float) -> int:
        raise FileNotFoundError(command[0])

    assert DefenderScanner(runner=too_long).scan(target).state == "waiting"
    assert DefenderScanner(runner=missing).scan(target).state == "waiting"
    assert DefenderScanner().slow is True


def test_on_the_mac_the_scan_cannot_run_and_its_check_waits(tmp_path: Path) -> None:
    assert isinstance(scanner_for("darwin"), UnavailableScanner)
    assert isinstance(scanner_for("win32"), DefenderScanner)
    assert UnavailableScanner().scan(tmp_path) == ScanOutcome("waiting", "The virus scan runs on the workstation.")


# ---------------------------------------------------------------- filing refused until every check passed
def test_filing_is_refused_while_the_virus_scan_waits(config: GuardConfig) -> None:
    k = world(config, UnavailableScanner())
    by_hand(config, "slab_4k.zip", material_zip(Path(config.data_dir) / "slab_4k.zip").read_bytes())
    item = file_by_hand(k, "slab_4k.zip")
    detail = call(k, "library.holdingItem", item["id"])
    assert detail["state"] == "checking"
    assert check(detail, "File type")["state"] == "passed"
    scan = check(detail, "Virus scan")
    assert (scan["state"], scan["detail"]) == ("waiting", SCAN_RUNS_ON_WORKSTATION)
    error = refused(k, "library.fileIntoLibrary", item["id"])
    assert (error.code, error.message) == ("holding-checks-not-passed", EVERY_CHECK_FIRST)
    # Nothing was written into a Library folder, and the file is still in the Holding Folder.
    assert not (config.stand_in_dir / "library").exists() or not any((config.stand_in_dir / "library").rglob("slab_4k.zip"))
    assert (config.holding_dir / item["id"] / "slab_4k.zip").is_file()
    assert not (config.by_hand_dir / "slab_4k.zip").exists()  # moved, not copied


def test_filing_is_refused_after_a_failed_check_and_without_a_complete_licence_note(config: GuardConfig) -> None:
    k = world(config, PassingScanner())
    by_hand(config, "setup.zip", b"MZ" + bytes(100))
    bad = file_by_hand(k, "setup.zip")
    assert call(k, "library.holdingItem", bad["id"])["state"] == "failed"
    assert refused(k, "library.fileIntoLibrary", bad["id"]).code == "holding-checks-not-passed"

    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab.zip").read_bytes())
    good = file_by_hand(k, "slab.zip")
    assert call(k, "library.holdingItem", good["id"])["state"] == "passed"
    call(k, "library.setHoldingLicenceNote", good["id"], {"source": "Poliigon", "licence": "  ", "account": None, "date": NOW})
    error = refused(k, "library.fileIntoLibrary", good["id"])
    assert error.code == "licence-note-incomplete"
    assert error.details == {"missing": ["licence"]}
    assert missing_fields(None) == ["source", "licence", "date"]


def test_a_slow_scan_runs_with_the_lock_let_go_and_a_discarded_item_is_left_alone(config: GuardConfig) -> None:
    gate = GatedScanner()
    k = world(config, gate)
    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab.zip").read_bytes())
    item = file_by_hand(k, "slab.zip")
    assert gate.started.wait(5)
    # While the scan runs the Guard answers, and the item is still checking.
    assert call(k, "library.holdingItem", item["id"])["state"] == "checking"
    assert refused(k, "library.fileIntoLibrary", item["id"]).code == "holding-checks-not-passed"
    call(k, "library.discard", item["id"])
    gate.release.set()
    join_checks()
    assert refused(k, "library.holdingItem", item["id"]).code == "not-found"
    assert not (config.holding_dir / item["id"]).exists()


def test_a_slow_scan_that_finishes_settles_the_item(config: GuardConfig) -> None:
    gate = GatedScanner()
    k = world(config, gate)
    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab.zip").read_bytes())
    item = file_by_hand(k, "slab.zip")
    assert gate.started.wait(5)
    gate.release.set()
    join_checks()
    assert call(k, "library.holdingItem", item["id"])["state"] == "passed"


# ---------------------------------------------------------------- filing
def test_filing_copies_into_incoming_of_the_first_linked_folder_with_the_licence_note_beside_it(config: GuardConfig) -> None:
    scanner = PassingScanner()
    k = world(config, scanner)
    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab.zip").read_bytes())
    held = file_by_hand(k, "slab.zip")
    assert scanner.scanned == [config.holding_dir / held["id"] / "slab.zip"]
    item = call(k, "library.fileIntoLibrary", held["id"])
    assert item["name"] == "slab.zip" and item["category"] == "Material" and item["licenceNote"] == held["licenceNote"]

    first = call(k, "library.folders")[0]
    filed = config.stand_in_dir / "library" / first["id"] / "Incoming" / "Poliigon" / "slab.zip"
    assert filed.is_file()
    note = json.loads(note_path(filed).read_text(encoding="utf-8"))
    assert note["source"] == "Poliigon" and note["licence"] == "Poliigon standard licence" and note["date"] == NOW
    assert note["file"] == "slab.zip" and note["origin"] == "by-hand" and note["filedAt"] == NOW
    # The item left the Holding Folder, folder and all; the Library item shows where it was filed.
    assert not (config.holding_dir / held["id"]).exists()
    assert all(h["id"] != held["id"] for h in call(k, "library.holding"))
    assert call(k, "library.itemDetail", item["id"])["folderPath"] == f"{first['path']}\\Incoming\\Poliigon\\slab.zip"

    # The same name again is kept beside the first, never over it.
    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab2.zip").read_bytes())
    again = call(k, "library.fileIntoLibrary", file_by_hand(k, "slab.zip")["id"])
    assert (filed.parent / "slab (2).zip").is_file() and note_path(filed.parent / "slab (2).zip").is_file()
    assert again["id"] != item["id"]


def test_a_seeded_holding_item_files_as_the_sample_names_it(config: GuardConfig) -> None:
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})
    item = call(k, "library.fileIntoLibrary", "hold-01")
    assert (item["id"], item["name"], item["category"]) == ("lib-1000", "Plaster, rough", "Plaster")
    first = call(k, "library.folders")[0]
    incoming = config.stand_in_dir / "library" / first["id"] / "Incoming" / "Poly Haven"
    assert [p.name for p in sorted(incoming.iterdir())] == ["rough_plaster_02_4k.zip", "rough_plaster_02_4k.zip.licence.json"]


def test_filing_is_refused_when_no_folder_is_linked_or_the_first_is_offline(config: GuardConfig) -> None:
    k = world(config, PassingScanner())
    folders = call(k, "library.folders")
    for folder in folders[:-1]:
        call(k, "library.unlinkFolder", folder["id"])
    offline = folders[-1]
    assert offline["state"] == "drive-offline"
    error = refused(k, "library.fileIntoLibrary", "hold-01")
    assert error.code == "invalid-state" and "offline" in error.message
    call(k, "library.unlinkFolder", offline["id"])
    error = refused(k, "library.fileIntoLibrary", "hold-01")
    assert error.message == "No Library folder is linked, so nothing can be filed. Link one first, then file it."
    assert any(h["id"] == "hold-01" for h in call(k, "library.holding"))


def test_discarding_removes_the_items_folder_from_the_holding_folder(config: GuardConfig) -> None:
    k = world(config, PassingScanner())
    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab.zip").read_bytes())
    held = file_by_hand(k, "slab.zip")
    assert (config.holding_dir / held["id"]).is_dir()
    call(k, "library.discard", held["id"])
    assert not (config.holding_dir / held["id"]).exists()


def test_the_workstation_files_into_the_linked_folder_and_the_index(config: GuardConfig, tmp_path: Path) -> None:
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})
    index = IndexCatalog(config.library_dir, clock=FixedClock.at(NOW))
    catalog = install_catalog(k, WorkstationCatalog(config, clock=FixedClock.at(NOW), sources={}, scanner=PassingScanner(), index=index))
    shelf = tmp_path / "Studio Library"
    (shelf / "Old").mkdir(parents=True)
    (shelf / "Old" / "brick_diff.jpg").write_bytes(picture_bytes(32, "JPEG"))
    folder = call(k, "library.linkFolder", str(shelf))
    assert folder["id"] == "folder-1" and folder["progress"] is None
    assert refused(k, "library.linkFolder", f"  {shelf}  ").code == "invalid-state"

    by_hand(config, "slab.zip", material_zip(Path(config.data_dir) / "slab.zip").read_bytes())
    held = file_by_hand(k, "slab.zip")
    assert call(k, "library.holdingItem", held["id"])["state"] == "passed"
    facts = call(k, "library.holdingItem", held["id"])["facts"]
    assert facts[0] == {"label": "Maps", "value": "Colour, roughness, normal", "flag": "ok"}
    item = call(k, "library.fileIntoLibrary", held["id"])
    filed = shelf / "Incoming" / "Poliigon" / "slab.zip"
    assert filed.is_file() and note_path(filed).is_file()
    assert call(k, "library.itemDetail", item["id"])["folderPath"] == str(filed)
    assert catalog.asset_file(k, item) == filed

    # A picture the index takes is in the index at once, with its Licence Note.
    by_hand(config, "oak_diff_1k.png", picture_bytes(32))
    picture = call(k, "library.fileIntoLibrary", file_by_hand(k, "oak_diff_1k.png")["id"])
    rows = [r for r in index.search("oak") if r["relativePath"] == "Incoming/Poliigon/oak_diff_1k.png"]
    assert len(rows) == 1 and rows[0]["licenceNote"] == picture["licenceNote"]
    # A file that was there before has no note: "source unknown".
    old = [r for r in index.search("brick") if r["relativePath"] == "Old/brick_diff.jpg"]
    assert old and old[0]["licenceNote"] is None
    assert catalog.find_item(k, f"idx-{old[0]['id']}")["licenceNote"] is None
    # An index built again finds the note beside the filed file.
    call(k, "library.unlinkFolder", folder["id"])
    again = call(k, "library.linkFolder", str(shelf))
    [row] = [r for r in index.search("oak") if r["relativePath"] == "Incoming/Poliigon/oak_diff_1k.png"]
    assert row["licenceNote"] is None
    k.state["library"] = [i for i in k.state["library"] if i["id"] != picture["id"]]
    assert catalog.find_item(k, f"idx-{row['id']}")["licenceNote"] == picture["licenceNote"]
    assert again["path"] == str(shelf)


def test_the_note_beside_a_file_is_read_only_when_complete(tmp_path: Path) -> None:
    filed = tmp_path / "slab.zip"
    filed.write_bytes(b"PK")
    assert note_beside(filed) is None
    note_path(filed).write_text('{"source": "Poly Haven", "licence": "CC0", "account": null, "date": "2026-12-09"}', encoding="utf-8")
    assert note_beside(filed) == {"source": "Poly Haven", "licence": "CC0", "account": None, "date": "2026-12-09"}
    note_path(filed).write_text('{"source": "Poly Haven", "licence": "", "date": "2026-12-09"}', encoding="utf-8")
    assert note_beside(filed) is None
    note_path(filed).write_text('{"source": NaN}', encoding="utf-8")
    assert note_beside(filed) is None


def test_licence_text_and_folder_names() -> None:
    assert licence_text("polyhaven", "CC0") == f"CC0, free for any use. {POLY_HAVEN_CREDIT}."
    assert licence_text("ambientcg", "CC0") == "CC0, free for any use"
    assert folder_name("Poly Haven") == "Poly Haven"
    assert folder_name('a/b:c*"') == "a_b_c_"
    assert folder_name("..\\..\\x") == "_.._x"
    assert folder_name("CON") != "CON"
    assert folder_name("   ") == "Unknown Source"


def test_the_holding_folder_and_the_drop_folder_on_disk(tmp_path: Path) -> None:
    holding = HoldingFolder(tmp_path / "holding")
    staging = holding.staging()
    (staging / "a.zip").write_bytes(b"PK")
    placed = holding.place("hold-9", staging / "a.zip")
    holding.drop_staging(staging)
    assert placed == tmp_path / "holding" / "hold-9" / "a.zip" and not staging.exists()
    (tmp_path / "holding" / "hold-8").mkdir()
    holding.prune({"hold-9"})
    assert sorted(p.name for p in (tmp_path / "holding").iterdir()) == ["hold-9"]

    drop = ByHandFolder(tmp_path / "by-hand")
    (tmp_path / "by-hand").mkdir()
    (tmp_path / "by-hand" / "Chair.fbx").write_bytes(b"x" * 10)
    (tmp_path / "by-hand" / "half.zip.part").write_bytes(b"x")
    (tmp_path / "by-hand" / ".hidden.zip").write_bytes(b"x")
    assert drop.files() == [{"fileName": "Chair.fbx", "sizeBytes": 10, "kind": "asset"}]
    assert drop.path_of("../x") is None
