"""Scene versions, on member `scene`: a port of app/src/guard/sample/areas/sceneVersions.ts.

The numbered files of the Attached Scene, what changed between two of them, and the objects that are set aside.
Saving a version is an Add: always a new numbered file, never over one. Bringing set-aside objects back is
`decisions.reverse` on their Change, so it needs nothing here.

What real infrastructure changes:
- Saving a version saves the open scene in 3ds Max as the new file (`scene.save-as-version`, beside the file 3ds Max
  has open; the stand-in writes it in its own folder), and keeps the whole scene as it is then, every object's row and
  fingerprint (`objects.list`, `scene.fingerprints`), in `.sthyra/versions/<id>.json` (C6), with the rows of the
  Guard's own Changes applied since the version before, as the sample keeps them.
- Comparing two neighbouring versions whose files both hold the scene gives the rows of those Changes, then every
  difference no Change explains (A3): objects added, removed, moved, reshaped, materials swapped, lights changed and
  objects set aside. A comparison over several versions is the rows of each neighbouring pair, as in the sample.
- The world's versions get their files when the world is written: their records and the rows the world gives
  between neighbours, without the scene (the Guard never held those files).
- A `scene.save-as-version` the AI side asks for renames the open scene beside its file (core/submit.py); 3ds Max
  says so (`file-saved`), and the Attached Scene's record follows it here, as it follows a saved version: on the
  Project, its 3ds Max window, the Explorer, and the Recovery Points, Changes and Change Records of that scene.

Departures: a note that is not text is refused with a Guard error (the sample stops with a TypeError); a file name
that is already on the disk beside the open scene is skipped like a name already used.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..core.max_area import call_max, reachable_instance
from ..core.rules import SET_ASIDE_LAYER
from ..core.text import js_string, js_trim
from ..errors import GuardError
from ..maxlink.protocol import OBJECTS_PAGE
from ..registry import LOAD_ORDER, on_load, rpc
from .scene_health import max_refusal

if TYPE_CHECKING:
    from ..kernel import GuardKernel

AREA = "sceneVersions"
FILE_VERSION = 1
# Set while the Guard saves a version itself, so its own `file-saved` is not followed twice.
SAVING = "sceneVersions.saving"
APPLIED = ("awaiting-verdict", "kept")
CORE_PROPS = ("Material", "Layer", "Position", "Rotation", "Scale")
TRANSFORM_PROPS = ("Position", "Rotation", "Scale")

# How an applied Change reads between two versions. Changes to paths and render settings move no object.
ROW_KIND: dict[str, str] = {
    "assign-material": "material",
    "transform": "moved",
    "reshape": "reshaped",
    "set-aside": "set-aside",
}


def version_id(project_id: str, version: int) -> str:
    return f"ver-{project_id}-{version}"


def _area(k: GuardKernel) -> dict[str, Any]:
    return k.area(AREA, lambda: {"versions": [], "pairs": {}})


def _own(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    """The Project's versions, oldest first."""
    return sorted((v for v in _area(k)["versions"] if v["projectId"] == project_id), key=lambda v: v["version"])


def _view(k: GuardKernel, v: dict[str, Any]) -> dict[str, Any]:
    rest = {key: value for key, value in v.items() if key != "path"}
    scene = k.project(v["projectId"]).get("attachedScene")
    return {**rest, "isAttached": scene is not None and scene.get("fileName") == v["fileName"]}


def _version_of(k: GuardKernel, project_id: str, id: Any) -> dict[str, Any]:
    found = next((v for v in _area(k)["versions"] if v["id"] == id and v["projectId"] == project_id), None)
    if found is None:
        k.fail("not-found", f"There is no version {js_string(id)} of this Project's scene.")
    assert found is not None
    return found


def _row(kind: str, name: str, detail: str, locked: bool, change_id: str | None) -> dict[str, Any]:
    return {"kind": kind, "objectName": name, "detail": detail, "locked": locked, "changeId": change_id}


def _rows_since(k: GuardKernel, project_id: str, file_name: str, since: str) -> list[dict[str, Any]]:
    """The rows of the Changes applied to `file_name` after `since`, in the order they were applied."""
    applied = sorted(
        (
            c
            for c in k.state["changes"]
            if c["projectId"] == project_id
            and c["sceneFileName"] == file_name
            and c["state"] in APPLIED
            and (c.get("decidedAt") or "") >= since
        ),
        key=lambda c: (c.get("decidedAt") or "", c["id"]),
    )
    if not applied:
        return []
    objects = {o["id"]: o for o in k.objects(project_id)}
    rows = []
    for change in applied:
        for item in change["items"]:
            o = objects.get(item["objectId"])
            if change["kind"] == "set-property":
                kind: str | None = "light" if o is not None and o["kind"] == "light" else "reshaped"
                detail = f"{js_string(item['property'])} {js_string(item['before'])} to {js_string(item['after'])}"
            else:
                kind = ROW_KIND.get(change["kind"])
                detail = f"{js_string(item['before'])} to {js_string(item['after'])}"
            if kind is None:
                continue
            rows.append(_row(kind, item["objectName"], detail, o["locked"] if o is not None else item["locked"], change["id"]))
    return rows


_NUMBERED = re.compile(r"^(.*)_v(\d+)\.max$", re.IGNORECASE)


def _fresh_name(k: GuardKernel, project_id: str, current: str, start: int, on_disk: Path | None) -> tuple[str, int]:
    """A file name for version n that no version and no Explorer scene of the Project uses yet, and that is not on the
    disk beside the open scene."""
    found = _NUMBERED.match(current)
    base = found.group(1) if found else re.sub(r"\.max$", "", current, flags=re.IGNORECASE)
    width = max(2, len(found.group(2))) if found else 2
    taken = {v["fileName"].lower() for v in _area(k)["versions"] if v["projectId"] == project_id}
    taken |= {e["name"].lower() for e in k.state["explorer"] if e["projectId"] == project_id}
    n = start

    def name(i: int) -> str:
        return f"{base}_v{i:0{width}d}.max"

    while name(n).lower() in taken or (on_disk is not None and (on_disk / name(n)).exists()):
        n += 1
    return name(n), n


# ---------------------------------------------------------------- the whole scene, through the Max link
def _scene_now(k: GuardKernel, project_id: str) -> dict[str, dict[str, Any]] | None:
    """Every object of the Attached Scene as 3ds Max holds it now: its row and its fingerprint, by id. None when there
    is no 3ds Max to ask; a refusal raises."""
    if reachable_instance(k, project_id) is None:
        return None
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        result = call_max(k, project_id, "objects.list", {"offset": offset, "limit": OBJECTS_PAGE})
        if result is None or not result.get("ok"):
            raise max_refusal(k, project_id, result, "list the objects")
        value = result.get("value") or {}
        page = [r for r in value.get("rows") or [] if isinstance(r, dict) and isinstance(r.get("id"), str)]
        rows.extend(page)
        offset += len(page)
        if not page or offset >= (value.get("total") or 0):
            break
    result = call_max(k, project_id, "scene.fingerprints", {})
    if result is None or not result.get("ok"):
        raise max_refusal(k, project_id, result, "read the fingerprints of the scene")
    fingerprints = (result.get("value") or {}).get("fingerprints") or {}
    locked = k.state["lockedObjects"].get(project_id, {})
    out: dict[str, dict[str, Any]] = {}
    for r in rows:
        props = {str(name): js_string(v) for name, v in (r.get("props") or {}).items() if name != "Layer"}
        entry: dict[str, Any] = {
            "name": js_string(r.get("name")),
            "layer": js_string(r.get("layer")),
            "kind": r.get("kind") or "geometry",
            "props": props,
            "fingerprint": fingerprints.get(r["id"]),
            "locked": r["id"] in locked,
        }
        modifiers = [js_string(m) for m in r.get("modifiers") or []]
        if modifiers:
            entry["modifiers"] = modifiers
        if r.get("parent") is not None:
            entry["parent"] = js_string(r["parent"])
        out[r["id"]] = entry
    return out


def _save_in_max(k: GuardKernel, project_id: str, file_name: str, summary_path: str) -> None:
    """The open scene saved in 3ds Max as `file_name`, beside the file it has open."""
    cut = max(summary_path.rfind("\\"), summary_path.rfind("/"))
    target = f"{summary_path[:cut]}{summary_path[cut]}{file_name}"
    k.runtime[SAVING] = True
    try:
        # [box] Stage 4 A3: saving a heavy scene takes long in 3ds Max and the Guard holds its lock until it is saved;
        # measure it, and if it is long let the lock go and check the Project again afterwards (P2).
        result = call_max(k, project_id, "scene.save-as-version", {"path": target}, undo_label=f"Sthyra: Save {file_name}")
    finally:
        k.runtime.pop(SAVING, None)
    if result is None or not result.get("ok"):
        raise max_refusal(k, project_id, result, f"save the scene as {file_name}")


def _open_scene_folder(k: GuardKernel, project_id: str) -> tuple[str, Path | None] | None:
    """Where 3ds Max has the open scene: its path as 3ds Max says it, and that folder when it is on this disk. None
    when there is no 3ds Max to ask."""
    if reachable_instance(k, project_id) is None:
        return None
    result = call_max(k, project_id, "scene.summary", {})
    if result is None or not result.get("ok"):
        raise max_refusal(k, project_id, result, "summarise the scene")
    path = (result.get("value") or {}).get("path")
    cut = max(path.rfind("\\"), path.rfind("/")) if isinstance(path, str) else -1
    if not isinstance(path, str) or cut <= 0:
        raise GuardError("invalid-state", "3ds Max did not say where the open scene is, so no version was saved.")
    folder = Path(path[:cut])
    return path, folder if folder.is_absolute() and folder.is_dir() else None


# ---------------------------------------------------------------- version files (.sthyra/versions/<id>.json)
def _write_file(
    k: GuardKernel, v: dict[str, Any], previous_id: str | None, objects: dict[str, Any] | None, rows: list[dict[str, Any]]
) -> None:
    k.stores.project(v["projectId"]).write_version(
        v["id"],
        {
            "v": FILE_VERSION,
            "id": v["id"],
            "projectId": v["projectId"],
            "fileName": v["fileName"],
            "version": v["version"],
            "savedAt": v["savedAt"],
            "previous": previous_id,
            "changeRows": rows,
            "objects": objects,
        },
    )


def _read_file(k: GuardKernel, v: dict[str, Any]) -> dict[str, Any] | None:
    found = k.stores.project(v["projectId"]).read_version(v["id"])
    return found if isinstance(found, dict) and found.get("v") == FILE_VERSION else None


def _differences(before: dict[str, Any], after: dict[str, Any], locked_now: dict[str, Any]) -> list[dict[str, Any]]:
    """Every difference between two whole-scene records, as comparison rows with no Change."""
    rows: list[dict[str, Any]] = []

    def add(kind: str, id: str, entry: dict[str, Any], detail: str) -> None:
        rows.append(_row(kind, entry["name"], detail, id in locked_now or bool(entry.get("locked")), None))

    for id, b in after.items():
        a = before.get(id)
        if a is None:
            add("added", id, b, f"New on {b['layer']}")
            continue
        found = len(rows)
        if a["layer"] != b["layer"]:
            if b["layer"] == SET_ASIDE_LAYER:
                add("set-aside", id, b, f"From {a['layer']} to the Sthyra set-aside layer")
            elif a["layer"] == SET_ASIDE_LAYER:
                add("set-aside", id, b, f"Back from the Sthyra set-aside layer to {b['layer']}")
            else:
                add("moved", id, b, f"From layer {a['layer']} to layer {b['layer']}")
        pa, pb = a.get("props") or {}, b.get("props") or {}
        if pa.get("Material") != pb.get("Material"):
            add("material", id, b, f"{pa.get('Material', 'None')} to {pb.get('Material', 'None')}")
        for name in TRANSFORM_PROPS:
            if pa.get(name) != pb.get(name):
                add("moved", id, b, f"{name} {pa.get(name, 'Not set')} to {pb.get(name, 'Not set')}")
        for name in dict.fromkeys([*pa, *pb]):
            if name in CORE_PROPS or pa.get(name) == pb.get(name):
                continue
            kind = "light" if b.get("kind") == "light" else "reshaped"
            add(kind, id, b, f"{name} {pa.get(name, 'Not set')} to {pb.get(name, 'Not set')}")
        ma, mb = a.get("modifiers") or [], b.get("modifiers") or []
        for name in mb:
            if name not in ma:
                add("reshaped", id, b, f"Modifier {name} added")
        for name in ma:
            if name not in mb:
                add("reshaped", id, b, f"Modifier {name} taken off")
        if len(rows) == found and a.get("fingerprint") and b.get("fingerprint") and a["fingerprint"] != b["fingerprint"]:
            add("reshaped", id, b, "Its shape changed")
    for id, a in before.items():
        if id not in after:
            add("removed", id, a, f"Was on {a['layer']}")
    return rows


def _step_rows(k: GuardKernel, older: dict[str, Any], newer: dict[str, Any]) -> list[dict[str, Any]]:
    """What changed from one version to the next: the rows of the Guard's own Changes kept with the newer version,
    then every difference between the two files' scenes that no Change explains."""
    newer_file = _read_file(k, newer)
    if newer_file is not None and newer_file.get("previous") == older["id"]:
        rows = list(newer_file.get("changeRows") or [])
    else:
        rows = list(_area(k)["pairs"].get(f"{older['id']}>{newer['id']}") or [])
    after = newer_file.get("objects") if newer_file else None
    older_file = _read_file(k, older) if isinstance(after, dict) else None
    before = older_file.get("objects") if older_file else None
    if not isinstance(before, dict) or not isinstance(after, dict):
        return rows
    explained = {(r["objectName"], r["kind"]) for r in rows}
    locked_now = k.state["lockedObjects"].get(newer["projectId"], {})
    rows += [r for r in _differences(before, after, locked_now) if (r["objectName"], r["kind"]) not in explained]
    return rows


# ---------------------------------------------------------------- the Attached Scene follows its file
def follow_rename(k: GuardKernel, project: dict[str, Any], file_name: str, path: str, size: int, at: str, note: str) -> None:
    """The Project's Recovery Points and its Changes still in play follow the scene to its new file name, so a restore
    and a Change act on the scene they were made in, under whatever name it now has. Then the new file becomes the
    Attached Scene's file: on the Project, its 3ds Max window and the Explorer."""
    project_id = project["id"]
    scene = project["attachedScene"]
    old_name = scene["fileName"]
    for point in k.state["recoveryPoints"]:
        if point["projectId"] == project_id and point["sceneFileName"] == old_name:
            point["sceneFileName"] = file_name
    for change in k.state["changes"]:
        if change["projectId"] != project_id or change["sceneFileName"] != old_name:
            continue
        if change["state"] in ("rejected", "reversed"):
            continue
        change["sceneFileName"] = file_name
        for record in k.state["records"]:
            if record["changeId"] == change["id"]:
                record["sceneFileName"] = file_name
    project["attachedScene"] = {**scene, "fileName": file_name, "path": path}
    window = next((w for w in k.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)
    if window is not None:
        window["fileName"] = file_name
        window["path"] = path
    for e in k.state["explorer"]:
        if e["projectId"] == project_id:
            e["isAttached"] = False
    item: dict[str, Any] = {
        "id": k.store.next_id("other", "ex"),
        "projectId": project_id,
        "section": "scenes",
        "name": file_name,
        "path": path,
        "type": "max",
        "sizeBytes": size,
        "modifiedAt": at,
        "media": None,
        "isAttached": True,
    }
    if note:
        item["note"] = note
    k.state["explorer"].insert(0, item)


def _beside(scene_path: str, file_name: str) -> str:
    """`file_name` in the folder of the Attached Scene, as the Project names that folder."""
    folder = scene_path[: max(0, scene_path.rfind("\\"))]
    return f"{folder}\\{file_name}" if folder else file_name


def _explorer_size(k: GuardKernel, project_id: str, file_name: str) -> int | None:
    found = next((e for e in k.state["explorer"] if e["projectId"] == project_id and e["name"] == file_name), None)
    return found["sizeBytes"] if found else None


def _followed_save(k: GuardKernel, event: dict[str, Any]) -> None:
    """3ds Max saved the open scene of a window under another name (the AI side's `scene.save-as-version`)."""
    if event.get("kind") != "file-saved" or k.runtime.get(SAVING):
        return
    detail = event.get("detail") or {}
    file_name = detail.get("fileName")
    if not isinstance(file_name, str) or not file_name:
        return
    with k.lock:
        window = next((w for w in k.state["maxWindows"] if w["id"] == event.get("instanceId")), None)
        project_id = window.get("attachedToProjectId") if window else None
        project = next((p for p in k.state["projects"] if p["id"] == project_id), None) if project_id else None
        scene = project.get("attachedScene") if project else None
        if project is None or not scene or scene["fileName"] == file_name:
            return
        size = _explorer_size(k, project["id"], scene["fileName"])
        follow_rename(k, project, file_name, _beside(scene["path"], file_name), size if size is not None else 0, k.now(), "")
        k.store.emit(["scene", "projects", "max", "explorer", "recovery", "changes"], project["id"])
        if k.lock.depth == 1:
            # Told outside any method (3ds Max's own thread): written now, as a method's state is after it answers.
            k.persist()


# ---------------------------------------------------------------- the methods
@rpc("scene.versions")
def scene_versions(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        return [_view(k, v) for v in reversed(_own(k, project_id))]

    return k.reply(run)


@rpc("scene.saveAsVersion")
def scene_save_as_version(k: GuardKernel, project_id: str, note: Any = None) -> Any:
    def run() -> Any:
        project = k.require_not_archived(project_id)
        scene = project.get("attachedScene")
        if not scene:
            k.fail("invalid-state", f"{project['name']} has no Attached Scene, so there is nothing to save.")
        k.require_max(project_id)
        applying = next((c for c in k.state["changes"] if c["projectId"] == project_id and c["state"] == "applying"), None)
        if applying:
            k.fail("invalid-state", f"{applying['id']} is being applied. Wait until it is applied before you save a new version.")
        if note is not None and not isinstance(note, str):
            k.fail("invalid-input", "Write the version's note as text.")
        versions = _own(k, project_id)
        previous = next((v for v in versions if v["fileName"] == scene["fileName"]), versions[-1] if versions else None)
        open_in_max = _open_scene_folder(k, project_id)
        file_name, version = _fresh_name(
            k, project_id, scene["fileName"], max([0, *(v["version"] for v in versions)]) + 1, open_in_max[1] if open_in_max else None
        )
        path = _beside(scene["path"], file_name)
        person = k.person()
        explorer_size = _explorer_size(k, project_id, scene["fileName"])
        # The scene as it is, then the file: a refusal from 3ds Max leaves nothing recorded.
        objects = _scene_now(k, project_id)
        if open_in_max is not None:
            _save_in_max(k, project_id, file_name, open_in_max[0])
        size = explorer_size if explorer_size is not None else previous["sizeBytes"] if previous else 0
        stored = {
            "id": version_id(project_id, version),
            "projectId": project_id,
            "fileName": file_name,
            "path": path,
            "version": version,
            "savedAt": k.now(),
            "savedBy": person["name"],
            "sizeBytes": size,
            "note": js_trim(note) if note is not None else "",
        }
        rows = _rows_since(k, project_id, scene["fileName"], previous["savedAt"]) if previous else []
        if previous:
            _area(k)["pairs"][f"{previous['id']}>{stored['id']}"] = rows
        _area(k)["versions"].append(stored)
        _write_file(k, stored, previous["id"] if previous else None, objects, rows)

        old_name = scene["fileName"]
        follow_rename(k, project, file_name, path, stored["sizeBytes"], stored["savedAt"], stored["note"])
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "request",
                "summary": f"Saved {old_name} as a new version, {file_name}{f': {stored['note']}' if stored['note'] else ''}. "
                "Nothing was saved over.",
                "person": person["name"],
                "level": "add",
            }
        )
        k.touch(project_id, f"Saved a new version, {file_name}")
        k.store.emit(["scene", "projects", "max", "explorer", "history", "recovery", "changes"], project_id)
        return _view(k, stored)

    return k.reply(run)


@rpc("scene.compare")
def scene_compare(k: GuardKernel, project_id: str, from_version_id: Any = None, to_version_id: Any = None) -> Any:
    def run() -> Any:
        k.project(project_id)
        a = _version_of(k, project_id, from_version_id)
        b = _version_of(k, project_id, to_version_id)
        if a["id"] == b["id"]:
            k.fail("invalid-input", "Choose two different versions to compare.")
        # Oldest first, whichever way round they were asked for.
        older, newer = (a, b) if a["version"] < b["version"] else (b, a)
        between = [v for v in _own(k, project_id) if older["version"] <= v["version"] <= newer["version"]]
        rows: list[dict[str, Any]] = []
        for i in range(1, len(between)):
            rows += _step_rows(k, between[i - 1], between[i])
        return {"from": older["id"], "to": newer["id"], "computedAt": k.now(), "rows": rows}

    return k.reply(run)


@rpc("scene.setAside")
def scene_set_aside(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        changes = sorted(
            (c for c in k.state["changes"] if c["projectId"] == project_id and c["kind"] == "set-aside" and c["state"] in APPLIED),
            key=lambda c: (c.get("decidedAt") or "", c["id"]),
            reverse=True,
        )
        if not changes:
            return []
        objects = {o["id"]: o for o in k.objects(project_id)}
        out = []
        for change in changes:
            for item in change["items"]:
                o = objects.get(item["objectId"])
                if o is None or o["layer"] != SET_ASIDE_LAYER:
                    continue
                by = change.get("decidedBy") or change["requestedBy"]
                out.append(
                    {
                        "objectId": o["id"],
                        "name": o["name"],
                        "originalLayer": item["before"],
                        "setAsideAt": change.get("decidedAt") or change["createdAt"],
                        "by": by["name"],
                        "changeId": change["id"],
                    }
                )
        return out

    return k.reply(run)


# ---------------------------------------------------------------- when a Guard is loaded
def _write_world_files(k: GuardKernel) -> None:
    """The world's versions get their files: each with the rows the world gives from the version before it."""
    area = _area(k)
    by_project: dict[str, list[dict[str, Any]]] = {}
    for v in area["versions"]:
        by_project.setdefault(v["projectId"], []).append(v)
    for versions in by_project.values():
        versions.sort(key=lambda v: v["version"])
        for i, v in enumerate(versions):
            if _read_file(k, v) is not None:
                continue
            previous = versions[i - 1]["id"] if i > 0 else None
            rows = list(area["pairs"].get(f"{previous}>{v['id']}") or []) if previous else []
            _write_file(k, v, previous, None, rows)


@on_load(LOAD_ORDER["sceneVersions"])
def load_scene_versions(k: GuardKernel) -> None:
    if k.world_created:
        _write_world_files(k)
    if k.max_link is not None:
        k.max_link.subscribe(lambda event: _followed_save(k, dict(event)))


__all__ = ["follow_rename", "version_id"]
