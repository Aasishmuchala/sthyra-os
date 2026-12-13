"""Library items (areas/library_items.py) on a world wired to the stand-in for 3ds Max: an item's maps and facts, a
Licence Note written once, promoting a Generated Asset, using an item in a scene through `k.submit`, search by one's
own picture, the AI's `asset.merge` reaching a Library asset only through the Guard's own file, and the workstation's
items from the Library index."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.areas.library_items import ASSET_LAYER, asset_path
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core.submit import ASSET_PATHS
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.library.catalog_world import WorkstationCatalog, install_catalog
from sthyra_guard.library.index.catalog import IndexCatalog
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
MATERIAL = "lib-m04"  # Concrete, board-formed
UNKNOWN = "lib-m14"  # Brick, clinker grey: source unknown
ASSET = "lib-a01"  # Olive tree, mature, with a proxy
GENERATED = "lib-a08"  # Background shrub mass


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def scene(k: GuardKernel, window: str = "mw-01") -> Any:
    return k.max_link.standin.scene(window)  # type: ignore[union-attr]


def on_layer(k: GuardKernel, layer: str) -> list[dict[str, Any]]:
    return [o for o in k.objects("veranza") if o["layer"] == layer]


def test_every_item_carries_what_is_incomplete_and_its_detail(k: GuardKernel) -> None:
    assert all(isinstance(i.get("incomplete"), list) for i in k.state["library"])
    brick = call(k, "library.itemDetail", UNKNOWN)
    assert "No normal map" in brick["incomplete"] and "Largest map is 1K" in brick["incomplete"]
    assert next(i for i in k.state["library"] if i["id"] == UNKNOWN)["incomplete"] == brick["incomplete"]
    asset = call(k, "library.itemDetail", ASSET)
    assert [f["label"] for f in asset["facts"]] == ["Polygons", "Largest texture", "Scale", "Format", "Proxy", "Renderer fit"]
    assert asset["maps"] == [] and asset["folderPath"] and asset["promotedBy"] is None
    assert refused(k, "library.itemDetail", "lib-nothing").message == "There is no Library item lib-nothing."


def test_a_licence_note_is_written_once(k: GuardKernel) -> None:
    assert refused(k, "library.writeLicenceNote", UNKNOWN, {"source": "Studio archive", "licence": "  ", "account": None, "date": ""}).message == (
        "A Licence Note needs where it came from and its licence."
    )
    item = call(k, "library.writeLicenceNote", UNKNOWN, {"source": " Studio archive ", "licence": "Studio own", "account": "", "date": ""})
    assert item["licenceNote"] == {"source": "Studio archive", "licence": "Studio own", "account": None, "date": NOW}
    again = refused(k, "library.writeLicenceNote", UNKNOWN, {"source": "Other", "licence": "Other", "account": None, "date": ""})
    assert (again.code, again.message) == ("invalid-state", "Brick, clinker grey already has a Licence Note. It is written once.")


def test_a_generated_asset_is_placed_in_the_foreground_only_once_promoted(k: GuardKernel) -> None:
    error = refused(k, "library.useInScene", GENERATED, "veranza", {"placing": "foreground"})
    assert error.code == "generated-asset-not-promoted"
    assert call(k, "library.useInScene", GENERATED, "veranza", {"placing": "background"})["status"] == "done"
    promoted = call(k, "library.promoteGenerated", GENERATED)
    assert promoted["promotedAt"] == NOW and promoted["promotedBy"]
    assert refused(k, "library.promoteGenerated", GENERATED).message.endswith("has already been promoted.")
    assert refused(k, "library.promoteGenerated", ASSET).message == "Olive tree, mature is not a Generated Asset."
    placed = call(k, "library.useInScene", GENERATED, "veranza", {"placing": "foreground"})
    assert placed["rows"][-1] == {"label": "Placing", "value": "Foreground"}


def test_a_material_is_a_change_on_the_live_selection(k: GuardKernel) -> None:
    selected = [o["name"] for o in k.objects("veranza") if o["id"] in scene(k).selection()]
    out = call(k, "library.useInScene", MATERIAL, "veranza")
    assert out["status"] == "awaiting-decision"
    change = call(k, "changes.get", out["changeId"])
    assert change["kind"] == "assign-material"
    assert [i["objectName"] for i in change["items"]] == selected
    # The person deselects everything in 3ds Max: the Guard reads it live.
    scene(k).select([])
    file_name = call(k, "projects.get", "veranza")["attachedScene"]["fileName"]
    error = refused(k, "library.useInScene", MATERIAL, "veranza")
    assert (error.code, error.message) == ("invalid-state", f"Nothing is selected in {file_name}.")
    assert refused(k, "library.useInScene", "lib-nothing", "veranza").code == "not-found"
    assert refused(k, "library.useInScene", MATERIAL, "veranza", {"placing": 5}).code == "invalid-input"


def test_an_asset_is_an_add_onto_sthyra_assets_in_the_scene(k: GuardKernel) -> None:
    before = len(on_layer(k, ASSET_LAYER))
    changes = call(k, "changes.list", "veranza")
    out = call(k, "library.useInScene", ASSET, "veranza", None)
    assert (out["status"], out["level"]) == ("done", "add")
    assert out["rows"] == [
        {"label": "Placed", "value": "Olive_tree_mature_Proxy"},
        {"label": "Layer", "value": ASSET_LAYER},
        {"label": "Placed as", "value": "A V-Ray proxy"},
        {"label": "Placing", "value": "Background"},
    ]
    placed = on_layer(k, ASSET_LAYER)
    assert len(placed) == before + 1 and placed[-1]["props"]["Placing"] == "background"
    assert call(k, "changes.list", "veranza") == changes
    assert "Trifecta Veranza" in call(k, "library.itemDetail", ASSET)["usedIn"]
    assert call(k, "projects.get", "veranza")["lastActivityText"] == f"Olive tree, mature placed on {ASSET_LAYER}"
    cedar = call(k, "library.useInScene", ASSET, "cedar")
    assert cedar["status"] == "refused" and cedar["refusal"]["code"] == "no-attached-scene"


def test_search_by_own_picture_is_sorted_and_sends_nothing(k: GuardKernel) -> None:
    matches = call(k, "library.searchByOwnPicture", "photo.jpg")
    assert matches and [m["similarity"] for m in matches] == sorted((m["similarity"] for m in matches), reverse=True)
    assert all(0 < m["similarity"] <= 1 for m in matches)
    assert refused(k, "library.searchByOwnPicture", "  ").message == "Choose a picture first."


# ---------------------------------------------------------------- the AI's asset.merge
def test_the_ai_reaches_a_library_asset_only_by_the_guards_own_file(k: GuardKernel) -> None:
    assert k.runtime[ASSET_PATHS] is asset_path
    by_name = asset_path(k, "veranza", {"name": "Olive_tree_mature_Proxy"})
    assert by_name is not None and Path(by_name).is_file()
    assert asset_path(k, "veranza", {"itemId": ASSET}) == by_name
    assert asset_path(k, "veranza", {"name": "olive tree, mature"}) == by_name
    assert asset_path(k, "veranza", {"name": "Olive_Tree", "path": "/etc/hosts"}) is None
    assert asset_path(k, "veranza", {"name": "Concrete, board-formed"}) is None  # a material is not merged
    assert asset_path(k, "veranza", "Olive_tree_mature_Proxy") is None

    before = len(on_layer(k, ASSET_LAYER))
    out = call(k, "tools.submit", {"projectId": "veranza", "role": "asset", "requestKind": "typed-action", "action": "asset.merge", "values": {"name": "Olive_tree_mature_Proxy"}})
    assert out["status"] == "done"
    placed = on_layer(k, ASSET_LAYER)
    assert len(placed) == before + 1 and placed[-1]["name"] == "Olive_tree_mature_Proxy"
    refusal = call(k, "tools.submit", {"projectId": "veranza", "role": "asset", "requestKind": "typed-action", "action": "asset.merge", "values": {"name": "Olive_Tree", "path": "/etc/hosts"}})
    assert refusal["status"] == "refused" and refusal["refusal"]["code"] == "unknown-object"


# ---------------------------------------------------------------- the workstation: items from the Library index
@pytest.fixture
def station(k: GuardKernel, config: GuardConfig, tmp_path: Path) -> tuple[GuardKernel, IndexCatalog, Path]:
    index = IndexCatalog(config.library_dir, clock=FixedClock.at(NOW))
    install_catalog(k, WorkstationCatalog(config, clock=FixedClock.at(NOW), sources={}, index=index))
    shelf = tmp_path / "Library"
    (shelf / "Furniture").mkdir(parents=True)
    (shelf / "Furniture" / "Bench_Teak.fbx").write_bytes(b"Kaydara FBX Binary  \x00\x1a\x00" + bytes(40))
    call(k, "library.linkFolder", str(shelf))
    return k, index, shelf


def _indexed(index: IndexCatalog, words: str) -> str:
    [row] = index.search(words)
    return f"idx-{row['id']}"


def test_an_indexed_asset_is_merged_from_its_own_file_in_3ds_max(station: tuple[GuardKernel, IndexCatalog, Path]) -> None:
    k, index, shelf = station
    item_id = _indexed(index, "bench")
    detail = call(k, "library.itemDetail", item_id)
    assert (detail["name"], detail["kind"], detail["licenceNote"]) == ("Bench_Teak", "asset", None)
    assert detail["folderPath"] == str(shelf / "Furniture" / "Bench_Teak.fbx")
    before = len(on_layer(k, ASSET_LAYER))
    count = call(k, "projects.get", "veranza")["objectCount"]
    out = call(k, "library.useInScene", item_id, "veranza")
    assert out["status"] == "done" and out["rows"][0] == {"label": "Placed", "value": "Bench_Teak"}
    placed = on_layer(k, ASSET_LAYER)
    assert len(placed) == before + 1 and placed[-1]["name"] == "Bench_Teak"
    assert call(k, "projects.get", "veranza")["objectCount"] == count + 1
    assert asset_path(k, "veranza", {"itemId": item_id}) == str(shelf / "Furniture" / "Bench_Teak.fbx")


def test_a_licence_note_for_an_indexed_file_goes_into_the_index(station: tuple[GuardKernel, IndexCatalog, Path]) -> None:
    k, index, shelf = station
    item_id = _indexed(index, "bench")
    call(k, "library.writeLicenceNote", item_id, {"source": "Studio archive", "licence": "Studio own", "account": None, "date": ""})
    assert index.item(int(item_id.split("-")[1]))["licenceNote"] == {"source": "Studio archive", "licence": "Studio own", "account": None, "date": NOW}
    assert not any(p.name.endswith(".licence.json") for p in shelf.rglob("*"))  # never written into a linked folder
    assert refused(k, "library.writeLicenceNote", item_id, {"source": "a", "licence": "b", "account": None, "date": ""}).code == "invalid-state"


def test_an_asset_with_no_file_cannot_be_placed_with_the_carrier(station: tuple[GuardKernel, IndexCatalog, Path]) -> None:
    k, _, _ = station
    error = refused(k, "library.useInScene", ASSET, "veranza")
    assert (error.code, error.message) == ("invalid-state", "Olive tree, mature has no file in a linked Library folder, so it cannot be placed.")


def test_the_workstations_indexed_files_are_found_by_library_search(station: tuple[GuardKernel, IndexCatalog, Path]) -> None:
    k, index, _ = station
    item_id = _indexed(index, "bench")
    found = call(k, "library.search", {"text": "bench"})
    assert [i["id"] for i in found] == [item_id]
    assert found[0]["name"] == "Bench_Teak" and found[0]["kind"] == "asset"
    everything = [i["id"] for i in call(k, "library.search", {})]
    assert item_id in everything and len(everything) == len(k.state["library"]) + 1
    assert item_id not in [i["id"] for i in call(k, "library.search", {"kind": "material"})]
    assert item_id not in [i["id"] for i in call(k, "library.search", {"sourceClass": "open"})]


def test_the_workstation_reads_ones_own_picture_only_from_this_machine(station: tuple[GuardKernel, IndexCatalog, Path]) -> None:
    k, _, _ = station
    assert refused(k, "library.searchByOwnPicture", "photo.jpg").code == "invalid-input"
