"""Library items, on member `library`: an item's maps and facts, a Licence Note written for an item whose source is
unknown, promoting a Generated Asset, using an item in a scene, and search by one's own picture. Using an item in a
scene always goes through `k.submit`, so the Locked Set, NDA, cap and Max rules apply unchanged.

A port of app/src/guard/sample/areas/libraryItems.ts. Its rules, order of operations, ids and sentences are the
sample's; an item's maps, facts and folder come from the Guard's `LibraryCatalog` (library/catalog_world.py).

What real infrastructure changes:
- In carrier mode the Library's items also come from the Library index (T12, ids `idx-<n>`): an item the Guard's list
  does not have is looked up there, and a Licence Note written for one is written into the index.
- An item filed by the Guard shows the folder it was filed into, not a made-up one.
- Placing an asset: with the sample world the stand-in's scene gets the object, as in the sample (`k.add_objects`). With
  the carrier the asset's own file is merged in 3ds Max (`asset.merge` through the Max link), found by the Guard from
  its own catalog; an asset with no file in a linked folder cannot be placed.
- Search by one's own picture reads the picture with the carrier (T12's picture model, the file must be in a linked
  Library folder); with the sample world its name picks a set, as in the sample. Nothing is sent anywhere either way.
- The AI's `asset.merge` reaches a Library asset only through `asset_path` (`k.runtime["library.asset_path"]`): the
  asset is named by its Library id or its name, and the file is the Guard's own, never a path from the request (P1).
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..core.max_area import call_max, error_code, not_free_reason, read_selection
from ..core.submit import ACTION_TEXT, ASSET_PATHS
from ..core.text import js_string, js_trim, js_truthy
from ..library.catalog_world import area_state as sources_area
from ..library.catalog_world import catalog_for, file_safe
from ..registry import LOAD_ORDER, on_load, rpc

if TYPE_CHECKING:
    from ..kernel import GuardKernel

ASSET_LAYER = "Sthyra_Assets"
RESOLUTION_ORDER = ["1K", "2K", "4K", "8K"]


def _area(k: GuardKernel) -> dict[str, Any]:
    return k.area("libraryItems", lambda: {"promoted": {}, "changeItem": {}})


def _item(k: GuardKernel, item_id: Any) -> dict[str, Any]:
    found = next((i for i in k.state["library"] if i["id"] == item_id), None)
    if found is None and isinstance(item_id, str):
        found = catalog_for(k).find_item(k, item_id)
    if found is None:
        k.fail("not-found", f"There is no Library item {js_string(item_id)}.")
    return found  # type: ignore[return-value]


def _mark_used(k: GuardKernel, library_item: dict[str, Any], project_name: str) -> None:
    if project_name in library_item["usedIn"]:
        return
    library_item["usedIn"].append(project_name)
    k.store.emit(["library"])


def _extra_of(k: GuardKernel, library_item: dict[str, Any]) -> dict[str, Any]:
    """An item filed after the seed has no recorded maps or facts: what the Holding Folder checked stands."""
    extra = catalog_for(k).item_extra(k, library_item)
    if extra is not None:
        return extra
    shelf = "Materials" if library_item["kind"] == "material" else "Assets"
    return {"folderPath": f"L:\\Library\\{shelf}\\Filed\\{file_safe(library_item['name'])}", "maps": [], "facts": []}


def detail(k: GuardKernel, library_item: dict[str, Any]) -> dict[str, Any]:
    extra = _extra_of(k, library_item)
    maps = (extra.get("maps") or []) if library_item["kind"] == "material" else []
    facts = (extra.get("facts") or []) if library_item["kind"] == "asset" else []
    incomplete = [f"No {m['name'].lower()} map" for m in maps if not m["present"]]
    largest = max((RESOLUTION_ORDER.index(m["resolution"]) if m["resolution"] in RESOLUTION_ORDER else -1 for m in maps if m["present"]), default=-1)
    if maps and largest == 0:
        incomplete.append("Largest map is 1K")
    incomplete.extend(extra.get("incomplete") or [])
    promoted = _area(k)["promoted"].get(library_item["id"])
    return {
        **library_item,
        "maps": maps,
        "facts": facts,
        "incomplete": incomplete,
        "folderPath": extra["folderPath"],
        "promotedBy": promoted["by"] if promoted else None,
        "promotedAt": promoted["at"] if promoted else None,
    }


# ---------------------------------------------------------------- placing an asset with the carrier
def _merge_asset(k: GuardKernel, project_id: str, path: Path, name: str) -> list[str]:
    """The asset's own file merged into the Project's 3ds Max onto Sthyra_Assets, in one undo group. Recorded as an
    Add is recorded."""
    result = call_max(k, project_id, "asset.merge", {"path": str(path), "layer": ASSET_LAYER}, undo_label=f"Sthyra: {ACTION_TEXT['asset.merge']}")
    code = error_code(result)
    if code is not None:
        problem = not_free_reason(k, project_id, code)
        if problem:
            k.fail("max-unavailable", problem["reason"], {"refusalCode": problem["code"]})
        k.fail("invalid-state", f"3ds Max did not merge {name}, so nothing was placed.")
    value = (result or {}).get("value") or {}
    made = [i for i in value.get("ids") or [] if isinstance(i, str)]
    for object_id in made:
        k.record_scene_edit({"projectId": project_id, "kind": "add", "objectId": object_id})
    project = k.project(project_id)
    if project.get("objectCount") is not None:
        project["objectCount"] += len(made)
    window = next((w for w in k.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)
    if window is not None:
        window["objectCount"] = window.get("objectCount", 0) + len(made)
    k.store.emit(["scene", "projects"], project_id)
    return made


# ---------------------------------------------------------------- the AI's asset.merge
def _named(values: Any, *names: str) -> str | None:
    if not isinstance(values, dict):
        return None
    for name in names:
        value = values.get(name)
        if isinstance(value, str) and js_trim(value):
            return js_trim(value)
    return None


def asset_path(k: GuardKernel, project_id: str, values: Any) -> str | None:
    """`k.runtime["library.asset_path"]`: the file of the Library asset a request names, by its Library id or its
    name (as listed, or as its object is named). The Guard's own file only; a path in the request is never read."""
    wanted_id = _named(values, "itemId", "item", "asset")
    wanted_name = _named(values, "name", "asset", "item")
    candidates = [i for i in k.state["library"] if i.get("kind") == "asset"]
    found = None
    if wanted_id is not None:
        found = next((i for i in candidates if i["id"] == wanted_id), None)
        if found is None:
            indexed = catalog_for(k).find_item(k, wanted_id)
            found = indexed if indexed is not None and indexed.get("kind") == "asset" else None
    if found is None and wanted_name is not None:
        lowered = wanted_name.lower()
        for candidate in candidates:
            own = file_safe(candidate["name"])
            if lowered in (candidate["name"].lower(), own.lower(), f"{own}_proxy".lower()):
                found = candidate
                break
    if found is None:
        return None
    path = catalog_for(k).asset_file(k, found)
    return str(path) if path is not None and path.is_file() else None


# ---------------------------------------------------------------- methods
@rpc("library.itemDetail")
def library_item_detail(k: GuardKernel, item_id: Any) -> Any:
    return k.reply(lambda: detail(k, _item(k, item_id)))


@rpc("library.writeLicenceNote")
def library_write_licence_note(k: GuardKernel, item_id: Any, note: Any) -> Any:
    def answer() -> Any:
        library_item = _item(k, item_id)
        if library_item.get("licenceNote"):
            k.fail("invalid-state", f"{library_item['name']} already has a Licence Note. It is written once.")
        source = js_trim(note.get("source")) if note.get("source") is not None else ""
        licence = js_trim(note.get("licence")) if note.get("licence") is not None else ""
        if not source or not licence:
            k.fail("invalid-input", "A Licence Note needs where it came from and its licence.")
        account = note.get("account")
        account = (js_trim(account) or None) if account is not None else None
        date = note.get("date")
        date = (js_trim(date) if date is not None else "") or k.now()
        library_item["licenceNote"] = {"source": source, "licence": licence, "account": account, "date": date}
        catalog_for(k).write_note(k, library_item, library_item["licenceNote"])
        k.store.emit(["library"])
        return library_item

    return k.reply(answer)


@rpc("library.promoteGenerated")
def library_promote_generated(k: GuardKernel, item_id: Any) -> Any:
    def answer() -> Any:
        library_item = _item(k, item_id)
        if not library_item.get("generated"):
            k.fail("invalid-state", f"{library_item['name']} is not a Generated Asset.")
        area = _area(k)
        if area["promoted"].get(item_id):
            k.fail("invalid-state", f"{library_item['name']} has already been promoted.")
        area["promoted"][item_id] = {"by": k.person()["name"], "at": k.now()}
        k.store.emit(["library"])
        return detail(k, library_item)

    return k.reply(answer)


@rpc("library.useInScene")
def library_use_in_scene(k: GuardKernel, item_id: Any, project_id: Any, options: Any = None) -> Any:
    def answer() -> Any:
        library_item = _item(k, item_id)
        project = k.project(project_id)
        given = options if isinstance(options, dict) else {}
        placing = given.get("placing")
        if placing is None:
            placing = "background"
        if placing not in ("background", "foreground"):
            k.fail("invalid-input", "Place an asset in the background or the foreground.")

        if library_item["kind"] == "material":
            selected = read_selection(k, project_id)
            names = [name for name, _ in selected]
            scene = project.get("attachedScene")
            if js_truthy(scene) and not names:
                k.fail("invalid-state", f"Nothing is selected in {scene['fileName']}.")
            request: dict[str, Any] = {
                "projectId": project_id,
                "role": "material",
                "requestKind": "typed-action",
                "action": "material.assign",
                "objectIds": [obj["id"] if obj is not None else name for name, obj in selected],
                "values": {"material": library_item["name"]},
            }
            if len(names) != 1:
                request["groupName"] = "The selection"
            outcome = k.submit(request)
            if outcome["status"] in ("awaiting-decision", "applied-under-standing-approval"):
                _area(k)["changeItem"][outcome["changeId"]] = library_item["id"]
                if outcome["status"] == "applied-under-standing-approval":
                    _mark_used(k, library_item, project["name"])
            return outcome

        if library_item.get("generated") and placing == "foreground" and not _area(k)["promoted"].get(item_id):
            k.fail(
                "generated-asset-not-promoted",
                f"{library_item['name']} is a Generated Asset. It may be placed only in the background until an artist promotes it.",
            )
        catalog = catalog_for(k)
        proxy = bool(_extra_of(k, library_item).get("proxy"))
        object_name = f"{file_safe(library_item['name'])}{'_Proxy' if proxy else ''}"
        path = None if catalog.world else catalog.asset_file(k, library_item)
        if not catalog.world and path is None:
            k.fail("invalid-state", f"{library_item['name']} has no file in a linked Library folder, so it cannot be placed.")
        outcome = k.submit(
            {
                "projectId": project_id,
                "role": "asset",
                "requestKind": "typed-action",
                "action": "asset.merge",
                "values": {"name": object_name},
            }
        )
        if outcome["status"] != "done":
            return outcome
        if catalog.world:
            k.add_objects(project_id, [{"name": object_name, "layer": ASSET_LAYER, "origin": "merged-asset", "props": {"Placing": placing}}])
        else:
            _merge_asset(k, project_id, path, object_name)  # type: ignore[arg-type]
        _mark_used(k, library_item, project["name"])
        k.touch(project_id, f"{library_item['name']} placed on {ASSET_LAYER}")
        return {
            **outcome,
            "rows": [
                {"label": "Placed", "value": object_name},
                {"label": "Layer", "value": ASSET_LAYER},
                {"label": "Placed as", "value": "A V-Ray proxy" if proxy else "Geometry"},
                {"label": "Placing", "value": "Foreground" if placing == "foreground" else "Background"},
            ],
        }

    return k.reply(answer)


@rpc("library.searchByOwnPicture")
def library_search_by_own_picture(k: GuardKernel, file_name: Any) -> Any:
    def answer() -> Any:
        name = js_trim(file_name)
        if not name:
            k.fail("invalid-input", "Choose a picture first.")
        matches = [{"item": item, "similarity": similarity} for item, similarity in catalog_for(k).own_picture_matches(k, name)]
        return sorted(matches, key=lambda m: -m["similarity"])

    return k.reply(answer)


# ---------------------------------------------------------------- when the Guard is assembled
@on_load(LOAD_ORDER["libraryItems"])
def library_items_on_load(k: GuardKernel) -> None:
    _area(k)
    sources_area(k)

    # A material applied through its Change counts as used once the Change has been applied.
    def on_change(change: dict[str, Any]) -> None:
        item_id = _area(k)["changeItem"].get(change["id"])
        if not item_id or change.get("state") not in ("awaiting-verdict", "kept"):
            return
        library_item = next((i for i in k.state["library"] if i["id"] == item_id), None)
        project = next((p for p in k.state["projects"] if p["id"] == change.get("projectId")), None)
        if library_item is not None and project is not None:
            _mark_used(k, library_item, project["name"])

    k.on_change(on_change)
    # The list carries what is incomplete about each item, so a screen needs no detail per item to mark it.
    for library_item in k.state["library"]:
        library_item["incomplete"] = detail(k, library_item)["incomplete"]
    k.runtime[ASSET_PATHS] = asset_path


__all__ = ["ASSET_LAYER", "asset_path", "detail"]
