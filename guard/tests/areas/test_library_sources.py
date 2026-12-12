"""Library sources (areas/library_sources.py): the Sources, searching and downloading, pasted links (ADR-0009), filing
by hand, one Holding item in detail and the linked folders; with the sample world, and with the workstation's catalog
on T13's Connectors through `FixtureTransport` (no test reaches the network)."""

from __future__ import annotations

import hashlib
import io
import json
import threading
from pathlib import Path
from typing import Any, Iterator

import pytest
from PIL import Image

from sthyra_guard.areas.library_sources import (
    UNKNOWN_SOURCE,
    decode_uri_component,
    host_of,
    names_in,
    require_project_route,
)
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.connectors import AmbientCgConnector, FixtureTransport, PolyHavenConnector
from sthyra_guard.errors import UNDEFINED, GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.library.catalog_world import LiveSource, WorkstationCatalog, install_catalog
from sthyra_guard.library.holding import NEEDS_MAX
from sthyra_guard.library.index.catalog import IndexCatalog
from sthyra_guard.library.licence import POLY_HAVEN_CREDIT, note_path
from sthyra_guard.library.scanners import ScanOutcome
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
FIX = Path(__file__).resolve().parents[1] / "connectors" / "fixtures"
PH = "https://api.polyhaven.com"
DL = "https://dl.polyhaven.org/file/ph-assets/"
THUMB = "https://cdn.polyhaven.com/asset_img/thumbs/travertine_slab.png?width=256&height=256"


class PassingScanner:
    name = "test-clean"
    slow = False

    def scan(self, path: Path) -> ScanOutcome:
        return ScanOutcome("passed", "Nothing found by the test scanner.")


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})


@pytest.fixture
def no_timers_left() -> Iterator[None]:
    yield
    for thread in threading.enumerate():
        if isinstance(thread, threading.Timer):
            thread.cancel()


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def picture(size: int, fmt: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (size, size), (90, 80, 70)).save(buffer, fmt)
    return buffer.getvalue()


# ---------------------------------------------------------------- reading a pasted address
@pytest.mark.parametrize(
    ("address", "host"),
    [
        ("https://polyhaven.com/a/travertine_slab", "polyhaven.com"),
        ("polyhaven.com/a/x", "polyhaven.com"),
        ("HTTPS://WWW.PolyHaven.com./a/x", "polyhaven.com"),
        ("//user:pw@sketchfab.com:443/3d-models/x", "sketchfab.com"),
        ("https://ambientcg.com\\view?id=1", "ambientcg.com"),
        ("  ambientcg.com?id=Fabric062  ", "ambientcg.com"),
        ("localhost/x", None),
        ("https://exa mple.com/", None),
        ("", None),
    ],
)
def test_host_of_reads_the_host_as_the_sample_does(address: str, host: str | None) -> None:
    assert host_of(address) == host


def test_names_in_keeps_a_broken_escape_as_typed() -> None:
    assert names_in("polyhaven.com/a/oak_100%") == ["oak_100%"]
    assert names_in("https://polyhaven.com/a/travertine%20slab?x=1#top") == ["travertine slab"]
    assert names_in("ambientcg.com/view?id=Fabric062&x") == ["view", "Fabric062"]
    assert names_in("polyhaven.com") == []
    assert names_in("sketchfab.com/3d-models/city-bicycle/") == ["city-bicycle", "3d-models"]
    assert decode_uri_component("%E2%9C%93") == "\u2713"
    for broken in ("%", "%4", "%zz", "%C3", "%FF"):
        with pytest.raises((ValueError, UnicodeDecodeError)):
            decode_uri_component(broken)


# ---------------------------------------------------------------- Sources, search and download with the sample world
def test_a_source_in_detail_and_its_search(k: GuardKernel) -> None:
    detail = call(k, "library.source", "sketchfab")
    assert (detail["sourceClass"], detail["fetches"], detail["account"]) == ("account", "one-at-a-time", "Studio account")
    assert refused(k, "library.source", "nowhere").message == "There is no Source nowhere."
    assert refused(k, "library.source", "maxlink").code == "not-found"  # a Connector that is not a Source

    found = call(k, "library.searchSource", "polyhaven", "  Travertine ")
    assert found and all("travertine" in (r["name"] + r["detail"]).lower() for r in found)
    assert set(found[0]) == {"id", "sourceId", "name", "kind", "media", "licence", "detail", "sizeBytes", "inLibrary"}
    error = refused(k, "library.searchSource", "poliigon", "oak")
    assert (error.code, error.message) == ("no-official-route", "Poliigon has no official route for programs. Download it yourself, then file it by hand.")


def test_an_open_download_arrives_in_the_holding_folder_with_its_note(k: GuardKernel, config: GuardConfig) -> None:
    result = call(k, "library.searchSource", "polyhaven", "")[0]
    item = call(k, "library.download", result["id"])
    assert (item["origin"], item["sourceName"], item["state"]) == ("by-itself", "Poly Haven", "passed")
    assert item["licenceNote"] == {"source": "Poly Haven", "licence": result["licence"], "account": None, "date": NOW}
    assert (config.holding_dir / item["id"] / item["fileName"]).is_file()
    assert refused(k, "library.download", "res-nothing").message == "There is no search result res-nothing."
    # A result the Guard never answered is not found, whatever the request says (P1).
    assert refused(k, "library.download", "res-ph-made-up").code == "not-found"


def test_an_account_download_needs_the_artist_and_goes_one_at_a_time(config: GuardConfig, no_timers_left: None) -> None:
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 60_000})
    results = call(k, "library.searchSource", "sketchfab", "")
    assert refused(k, "library.download", results[0]["id"]).code == "artist-must-be-present"
    assert refused(k, "library.download", results[0]["id"], {"artistPresent": "yes"}).code == "artist-must-be-present"
    first = call(k, "library.download", results[0]["id"], {"artistPresent": True})
    assert (first["origin"], first["state"], first["licenceNote"]["account"]) == ("one-at-a-time", "checking", "Studio account")
    second = refused(k, "library.download", results[1]["id"], {"artistPresent": True})
    assert second.code == "one-at-a-time"
    assert second.message.startswith(f"{first['fileName']} from Sketchfab is still being checked.")
    assert refused(k, "library.fetchLink", "sketchfab.com/3d-models/city-bicycle", {"artistPresent": True}).code == "one-at-a-time"
    # An Open download is not held back by it.
    assert call(k, "library.download", call(k, "library.searchSource", "ambientcg", "")[0]["id"])["origin"] == "by-itself"


def test_a_signed_out_account_source_refuses(k: GuardKernel) -> None:
    result = call(k, "library.searchSource", "sketchfab", "")[0]
    next(c for c in k.state["connectors"] if c["id"] == "sketchfab")["state"] = "signed-out"
    error = refused(k, "library.download", result["id"], {"artistPresent": True})
    assert (error.code, error.message) == ("connector-unavailable", "Sketchfab is signed out. Sign in from the Hub, then ask again.")


def test_nda_refuses_an_outside_source_on_an_nda_project(k: GuardKernel) -> None:
    polyhaven = next(c for c in k.state["connectors"] if c["id"] == "polyhaven")
    require_project_route(k, polyhaven, "veranza")
    require_project_route(k, polyhaven, None)
    with pytest.raises(GuardError) as caught:
        require_project_route(k, polyhaven, "birchfield")
    assert caught.value.code == "nda"


# ---------------------------------------------------------------- pasted links
def test_check_link_and_fetch_link_follow_the_guards_table_of_hosts(k: GuardKernel) -> None:
    check = call(k, "library.checkLink", " polyhaven.com/a/travertine_slab ")
    assert check == {
        "address": "polyhaven.com/a/travertine_slab",
        "sourceId": "polyhaven",
        "sourceName": "Poly Haven",
        "sourceClass": "open",
        "allowed": True,
        "reason": "Poly Haven is an Open Source. Sthyra OS may fetch this by itself, into the Holding Folder.",
    }
    assert call(k, "library.checkLink", "sketchfab.com/3d-models/x")["reason"].startswith("Sketchfab is an Account Source.")
    assert call(k, "library.checkLink", "https://poliigon.com/texture/oak")["allowed"] is False
    for address in ("https://evil-polyhaven.com/a/x", "https://polyhaven.com.evil.net/a/x", "https://example.com/x.zip"):
        assert call(k, "library.checkLink", address)["reason"] == UNKNOWN_SOURCE
        assert refused(k, "library.fetchLink", address).code == "unknown-source"
    assert refused(k, "library.fetchLink", "https://poliigon.com/texture/oak").code == "no-official-route"
    assert refused(k, "library.fetchLink", "   ").message == "Paste an address first."

    known = call(k, "library.fetchLink", "https://polyhaven.com/a/travertine_slab")
    assert known["origin"] == "pasted-link" and "travertine" in known["fileName"]
    broken = call(k, "library.fetchLink", "polyhaven.com/a/oak_100%")
    assert (broken["fileName"], broken["sizeBytes"], broken["kind"]) == ("oak_100_.zip", 24 * 1024 * 1024, "material")
    assert broken["licenceNote"]["licence"] == "CC0, free for any use"


# ---------------------------------------------------------------- By Hand
def test_filing_by_hand_validates_in_the_samples_order(k: GuardKernel) -> None:
    files = call(k, "library.byHandFiles")
    assert files and set(files[0]) == {"fileName", "sizeBytes", "kind"}
    name = files[0]["fileName"]
    base = {"fileName": name, "sourceId": "poliigon", "otherSourceName": None, "licence": "Poliigon standard licence", "account": " ", "kind": "material"}
    assert refused(k, "library.fileByHand", {**base, "fileName": "nothing.zip"}).message == "Choose a downloaded file first."
    assert refused(k, "library.fileByHand", {**base, "licence": "  "}).message == "Write the licence the file came with."
    assert refused(k, "library.fileByHand", {**base, "sourceId": "nowhere"}).message == "Choose a Source from the list, or name another Source."
    assert refused(k, "library.fileByHand", {**base, "sourceId": None, "otherSourceName": " "}).message == (
        "Say where the file came from: choose a Source, or name another Source."
    )
    item = call(k, "library.fileByHand", {**base, "sourceId": None, "otherSourceName": " Studio archive "})
    assert (item["sourceId"], item["sourceName"], item["origin"]) == ("other", "Studio archive", "by-hand")
    assert item["licenceNote"] == {"source": "Studio archive", "licence": "Poliigon standard licence", "account": None, "date": NOW}
    # The world's download stays offered after it is filed, as in the sample.
    assert name in [f["fileName"] for f in call(k, "library.byHandFiles")]


def test_a_real_file_in_the_drop_folder_is_moved_into_the_holding_folder(k: GuardKernel, config: GuardConfig) -> None:
    config.by_hand_dir.mkdir(parents=True, exist_ok=True)
    (config.by_hand_dir / "Chair.fbx").write_bytes(b"Kaydara FBX Binary  \x00\x1a\x00" + bytes(40))
    listed = next(f for f in call(k, "library.byHandFiles") if f["fileName"] == "Chair.fbx")
    assert listed == {"fileName": "Chair.fbx", "sizeBytes": 63, "kind": "asset"}
    item = call(k, "library.fileByHand", {"fileName": "Chair.fbx", "sourceId": "cosmos", "otherSourceName": None, "licence": "Chaos Cosmos licence", "account": None, "kind": "asset"})
    assert not (config.by_hand_dir / "Chair.fbx").exists()
    assert (config.holding_dir / item["id"] / "Chair.fbx").is_file()
    detail = call(k, "library.holdingItem", item["id"])
    assert [c["state"] for c in detail["checks"]][:1] == ["passed"]
    assert "Chair.fbx" not in [f["fileName"] for f in call(k, "library.byHandFiles")]


def test_a_max_file_waits_for_3ds_max_then_runs_when_a_scene_is_attached(k: GuardKernel) -> None:
    call(k, "demo.setMaxRunning", False)
    seed = next(f for f in call(k, "library.byHandFiles") if f["fileName"].endswith(".max"))
    item = call(k, "library.fileByHand", {"fileName": seed["fileName"], "sourceId": "cosmos", "otherSourceName": None, "licence": "Chaos Cosmos licence", "account": None, "kind": "asset"})
    detail = call(k, "library.holdingItem", item["id"])
    scripts = next(c for c in detail["checkDetail"] if c["name"].startswith("Opened with"))
    assert (scripts["state"], scripts["detail"], scripts["needsMax"]) == ("waiting", NEEDS_MAX, True)
    assert detail["facts"] == []  # shown once the item's own checks have run
    assert refused(k, "library.fileIntoLibrary", item["id"]).code == "holding-checks-not-passed"
    call(k, "demo.setMaxRunning", True)
    after = call(k, "library.holdingItem", item["id"])
    assert after["state"] == "passed"


def test_a_holding_note_is_written_by_a_person(k: GuardKernel) -> None:
    out = call(k, "library.setHoldingLicenceNote", "hold-06", {"source": " Poliigon ", "licence": " Standard ", "account": "", "date": ""})
    assert out["licenceNote"] == {"source": "Poliigon", "licence": "Standard", "account": None, "date": NOW}
    assert refused(k, "library.setHoldingLicenceNote", "hold-none", {"source": "a", "licence": "b", "account": None, "date": ""}).code == "not-found"


# ---------------------------------------------------------------- linked folders
def test_linking_and_unlinking_folders(k: GuardKernel) -> None:
    folders = call(k, "library.folders")
    assert len(folders) == 4
    assert refused(k, "library.linkFolder", "  ").message == "Choose a folder to link."
    assert refused(k, "library.linkFolder", folders[0]["path"].upper()).code == "invalid-state"
    folder = call(k, "library.linkFolder", " E:\\Archive\\Library ")
    assert (folder["path"], folder["label"], folder["storage"], folder["state"], folder["progress"]) == ("E:\\Archive\\Library", "Library", "external-drive", "indexing", 0)
    assert call(k, "library.unlinkFolder", folder["id"]) is UNDEFINED
    assert refused(k, "library.unlinkFolder", folder["id"]).message == f"There is no linked folder {folder['id']}."


# ---------------------------------------------------------------- the workstation: Open Sources through their Connectors
def _routes(tmp: Path) -> dict[str, Path]:
    """Poly Haven's listing and info from T13's fixtures; a file list and files of real pictures made here."""
    routes = {f"{PH}/assets?type={t}": FIX / f"ph_assets_{t}.json" for t in ("textures", "hdris", "models")}
    routes[f"{PH}/info/travertine_slab"] = FIX / "ph_info_travertine_slab.json"
    files: dict[str, Any] = {}
    for map_key, name, fmt in (("Diffuse", "diff_1k.jpg", "JPEG"), ("Rough", "rough_1k.jpg", "JPEG"), ("nor_gl", "nor_gl_1k.png", "PNG")):
        data = picture(1024, fmt)
        path = tmp / f"travertine_slab_{name}"
        path.write_bytes(data)
        url = f"{DL}travertine_slab/travertine_slab_{name}"
        files[map_key] = {"1k": {name.rsplit(".", 1)[1]: {"url": url, "md5": hashlib.md5(data).hexdigest(), "size": len(data)}}}
        routes[url] = path
    listing = tmp / "files.json"
    listing.write_text(json.dumps(files), encoding="utf-8")
    routes[f"{PH}/files/travertine_slab"] = listing
    thumb = tmp / "thumb.png"
    thumb.write_bytes(picture(16, "PNG"))
    routes[THUMB] = thumb
    return routes


@pytest.fixture
def station(k: GuardKernel, config: GuardConfig, tmp_path: Path) -> tuple[GuardKernel, FixtureTransport, Path]:
    (tmp_path / "fixtures").mkdir()
    transport = FixtureTransport(_routes(tmp_path / "fixtures"))
    sources = {
        "polyhaven": LiveSource(PolyHavenConnector(transport), transport),
        "ambientcg": LiveSource(AmbientCgConnector(transport), transport),
    }
    index = IndexCatalog(config.library_dir, clock=FixedClock.at(NOW))
    install_catalog(k, WorkstationCatalog(config, clock=FixedClock.at(NOW), sources=sources, scanner=PassingScanner(), index=index))
    shelf = tmp_path / "Library"
    shelf.mkdir()
    call(k, "library.linkFolder", str(shelf))
    return k, transport, shelf


def test_the_workstation_searches_poly_haven_through_its_connector(station: tuple[GuardKernel, FixtureTransport, Path], config: GuardConfig) -> None:
    k, transport, _ = station
    [result] = call(k, "library.searchSource", "polyhaven", "travertine")
    assert result["id"] == "res-polyhaven-travertine_slab" and result["sizeBytes"] == 0
    assert result["detail"].endswith(f"{POLY_HAVEN_CREDIT}.")
    assert result["licence"] == "CC0, free for any use"
    # The thumbnail is fetched by the Guard into its own folder, and the screen gets it through /media.
    assert result["media"] == {"src": "sthyra-media://guard/thumbnails/sources/polyhaven/travertine_slab.png", "alt": "Travertine Slab"}
    assert (config.thumbnails_dir / "sources" / "polyhaven" / "travertine_slab.png").is_file()
    assert all(url.startswith(("https://api.polyhaven.com/", "https://cdn.polyhaven.com/")) for _, url in transport.calls)


def test_the_workstation_downloads_checks_and_files_a_poly_haven_material(station: tuple[GuardKernel, FixtureTransport, Path], config: GuardConfig) -> None:
    k, _, shelf = station
    [result] = call(k, "library.searchSource", "polyhaven", "travertine")
    item = call(k, "library.download", result["id"])
    assert (item["fileName"], item["kind"], item["origin"]) == ("travertine_slab", "material", "by-itself")
    assert item["licenceNote"]["licence"] == f"CC0, free for any use. {POLY_HAVEN_CREDIT}."
    detail = call(k, "library.holdingItem", item["id"])
    assert detail["state"] == "passed"
    assert detail["checks"][0]["detail"] == "3 texture maps, as expected"
    assert {"label": "Maps", "value": "Colour, roughness, normal", "flag": "ok"} in detail["facts"]
    assert {"label": "Worth knowing", "value": "The largest map is 1K", "flag": "warning"} in detail["facts"]
    filed = call(k, "library.fileIntoLibrary", item["id"])
    assert filed["name"] == "Travertine Slab" and filed["media"] == result["media"]
    folder = shelf / "Incoming" / "Poly Haven" / "travertine_slab"
    assert sorted(p.name for p in folder.iterdir()) == ["travertine_slab_diff_1k.jpg", "travertine_slab_nor_gl_1k.png", "travertine_slab_rough_1k.jpg"]
    note = json.loads(note_path(folder).read_text(encoding="utf-8"))
    assert (note["sourceUrl"], note["credit"], note["author"]) == ("https://polyhaven.com/a/travertine_slab", POLY_HAVEN_CREDIT, "A Maker, A Helper")
    assert not any(p.name.startswith(".incoming-") for p in config.holding_dir.iterdir())


def test_the_workstation_fetches_a_pasted_poly_haven_address(station: tuple[GuardKernel, FixtureTransport, Path]) -> None:
    k, _, _ = station
    item = call(k, "library.fetchLink", "https://polyhaven.com/a/travertine_slab")
    assert (item["fileName"], item["origin"]) == ("travertine_slab", "pasted-link")
    assert refused(k, "library.fetchLink", "https://polyhaven.com/").code == "invalid-input"


def test_the_workstation_refuses_what_it_has_no_route_for(station: tuple[GuardKernel, FixtureTransport, Path]) -> None:
    k, _, _ = station
    error = refused(k, "library.searchSource", "sketchfab", "chair")
    assert (error.code, error.message) == (
        "connector-unavailable",
        "Sketchfab's route on the studio's account is not connected yet. Download it yourself, then file it by hand.",
    )
    assert refused(k, "library.searchSource", "cosmos", "tree").code == "no-official-route"
    next(c for c in k.state["connectors"] if c["id"] == "polyhaven")["state"] = "off"
    assert refused(k, "library.searchSource", "polyhaven", "travertine").code == "connector-unavailable"


def test_a_source_switched_off_during_a_download_leaves_nothing_behind(station: tuple[GuardKernel, FixtureTransport, Path], config: GuardConfig) -> None:
    k, transport, _ = station
    [result] = call(k, "library.searchSource", "polyhaven", "travertine")
    real = transport.download

    def download_then_switch_off(url: str, dest: Path) -> int:
        size = real(url, dest)
        next(c for c in k.state["connectors"] if c["id"] == "polyhaven")["state"] = "off"
        return size

    transport.download = download_then_switch_off  # type: ignore[method-assign]
    before = len(k.state["holding"])
    assert refused(k, "library.download", result["id"]).code == "connector-unavailable"
    assert len(k.state["holding"]) == before
    assert not any(p.name.startswith(".incoming-") for p in config.holding_dir.iterdir())


def test_a_connector_error_is_said_in_the_guards_words(station: tuple[GuardKernel, FixtureTransport, Path]) -> None:
    k, _, _ = station
    error = refused(k, "library.searchSource", "ambientcg", "terrazzo")
    assert error.code == "connector-unavailable" and error.message.startswith("ambientCG could not answer:")
