"""The Locked Set and the scene table (rule LS): a port of app/src/guard/sample/core/lockedSet.ts.

Locking records each object's fingerprint; a check compares every locked object with it again. The scene table is a
Look for a person: pages only.

What real infrastructure changes: the objects are 3ds Max's, read now through the Max link (`k.objects`); which are
locked, and their fingerprints, are the Guard's own, kept in each Project's locked-set.json (`state.lockedObjects`).
Locking writes an entry there with the fingerprint of the object as 3ds Max holds it now; unlocking removes it.
The selection is read from 3ds Max when it can be reached (`max_area.selection_names`).
"""

from __future__ import annotations

import importlib
import math
from typing import TYPE_CHECKING, Any, Callable

from ..errors import UNDEFINED
from ..registry import rpc
from .max_area import selection_names
from .rules import SET_ASIDE_LAYER, fingerprint_difference, fingerprint_of
from .text import ROLE_LABELS, format_count, js_round, js_string, js_trim, plural

if TYPE_CHECKING:
    from ..kernel import GuardKernel


def first_three(names: list[str]) -> str:
    """"a, b and c", or "a, b, c and 4 more"."""
    if len(names) <= 1:
        return "".join(names)
    if len(names) <= 3:
        return f"{', '.join(names[:-1])} and {names[-1]}"
    return f"{', '.join(names[:3])} and {format_count(len(names) - 3)} more"


def compare_locked_set(k: GuardKernel, project_id: str) -> list[dict[str, str]]:
    """Every locked object compared with its fingerprint, now (core/recovery.py's when it exists)."""
    try:
        recovery = importlib.import_module("sthyra_guard.core.recovery")
    except ModuleNotFoundError as error:
        if error.name != "sthyra_guard.core.recovery":
            raise
        recovery = None
    own: Callable[..., Any] | None = getattr(recovery, "compare_locked_set", None) if recovery else None
    if own is not None:
        return own(k, project_id)
    out = []
    for o in k.objects(project_id):
        if not o["locked"]:
            continue
        what = fingerprint_difference(o)
        if what:
            out.append({"objectId": o["id"], "objectName": o["name"], "what": what})
    return out


def _locked(k: GuardKernel, project_id: str) -> dict[str, Any]:
    return k.state["lockedObjects"].setdefault(project_id, {})


def _entry(o: dict[str, Any]) -> dict[str, Any]:
    return {"objectId": o["id"], "name": o["name"], "layer": o["layer"]}


def view(k: GuardKernel, project_id: str) -> dict[str, Any]:
    k.project(project_id)
    meta = k.state["lockedSets"][project_id]
    objects = k.objects(project_id)
    recent = k._objects_by_id(project_id, list(meta["unlockedRecently"])) if meta["unlockedRecently"] else {}
    return {
        "projectId": project_id,
        "count": k.locked_count(project_id),
        "examples": [_entry(o) for o in objects if o["locked"]][:20],
        "unlockedRecently": [_entry(recent[i]) for i in meta["unlockedRecently"] if i in recent],
        "lastCheckedAt": meta["lastCheckedAt"],
        "lastCheckResult": meta["lastCheckResult"],
        "namedBy": meta["namedBy"],
        "proposals": meta["proposals"],
    }


def _find_proposal(k: GuardKernel, id: str) -> tuple[str, dict[str, Any], dict[str, Any]]:
    for project_id, meta in k.state["lockedSets"].items():
        proposal = next((p for p in meta["proposals"] if p["id"] == id), None)
        if proposal is not None:
            return project_id, meta, proposal
    return k.fail("not-found", f"There is no Locked Set proposal {js_string(id)}.")


def _lock_objects(k: GuardKernel, project_id: str, objects: list[dict[str, Any]]) -> dict[str, Any]:
    meta = k.state["lockedSets"][project_id]
    locked = _locked(k, project_id)
    moved = [o for o in objects if not o["locked"]]
    for o in moved:
        locked[o["id"]] = {"name": o["name"], "fingerprint": fingerprint_of(o)}
    ids = {o["id"] for o in objects}
    meta["unlockedRecently"] = [i for i in meta["unlockedRecently"] if i not in ids]
    if moved:
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "locked-set",
                "summary": f"Locked {plural(len(moved), 'object')}: {first_three([o['name'] for o in moved])}.",
                "person": k.person()["name"],
            }
        )
    # An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
    k.store.emit(["locked-set", "history", "projects", "changes", "conversation", "scene"], project_id)
    return view(k, project_id)


def _scene_name(k: GuardKernel, project_id: str) -> str:
    project = k.project(project_id)
    scene = project.get("attachedScene")
    return scene["fileName"] if scene else project["name"]


@rpc("lockedSet.get")
def locked_set_get(k: GuardKernel, project_id: str) -> Any:
    return k.reply(lambda: view(k, project_id))


@rpc("lockedSet.acceptProposal")
def locked_set_accept_proposal(k: GuardKernel, id: str) -> Any:
    def run() -> Any:
        project_id, meta, proposal = _find_proposal(k, id)
        k.require_not_archived(project_id)
        locked = _locked(k, project_id)
        found = k._objects_by_id(project_id, list(proposal["objectIds"])) if proposal["objectIds"] else {}
        known = 0
        for object_id in proposal["objectIds"]:
            o = found.get(object_id)
            if o is not None and not o["locked"] and object_id not in locked:
                locked[object_id] = {"name": o["name"], "fingerprint": fingerprint_of(o)}
                known += 1
        meta["unknownLocked"] += max(0, proposal["count"] - known)
        meta["unlockedRecently"] = [i for i in meta["unlockedRecently"] if i not in proposal["objectIds"]]
        meta["proposals"] = [p for p in meta["proposals"] if p["id"] != id]
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "locked-set",
                "summary": f"Locked {js_string(proposal['count'])} objects proposed by {ROLE_LABELS.get(proposal['proposedBy'], 'undefined')}: "
                f"{js_string(proposal['reason'])}",
                "person": k.person()["name"],
                "role": proposal["proposedBy"],
            }
        )
        # An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
        k.store.emit(["locked-set", "history", "projects", "changes", "conversation", "scene"], project_id)
        return view(k, project_id)

    return k.reply(run)


@rpc("lockedSet.dismissProposal")
def locked_set_dismiss_proposal(k: GuardKernel, id: str) -> Any:
    def run() -> Any:
        project_id, meta, proposal = _find_proposal(k, id)
        k.require_not_archived(project_id)
        meta["proposals"] = [p for p in meta["proposals"] if p["id"] != id]
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "locked-set",
                "summary": f"Dismissed a proposal to lock {js_string(proposal['count'])} objects.",
                "person": k.person()["name"],
                "role": proposal["proposedBy"],
            }
        )
        k.store.emit(["locked-set", "history"], project_id)
        return view(k, project_id)

    return k.reply(run)


def _wanted(object_ids: Any) -> set[str]:
    return {i for i in object_ids if isinstance(i, str)} if isinstance(object_ids, list) else set()


@rpc("lockedSet.unlock")
def locked_set_unlock(k: GuardKernel, project_id: str, object_ids: list[str]) -> Any:
    def run() -> Any:
        k.require_not_archived(project_id)
        meta = k.state["lockedSets"][project_id]
        locked = _locked(k, project_id)
        wanted = _wanted(object_ids)
        moved = [o for o in k.objects(project_id) if o["locked"] and o["id"] in wanted]
        for o in moved:
            locked.pop(o["id"], None)
            meta["unlockedRecently"] = [o["id"], *[i for i in meta["unlockedRecently"] if i != o["id"]]]
        if moved:
            them = "it" if len(moved) == 1 else "them"
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "locked-set",
                    "summary": f"Unlocked {plural(len(moved), 'object')}: {first_three([o['name'] for o in moved])}. "
                    f"The AI may now ask to move, reshape or remove {them}.",
                    "person": k.person()["name"],
                }
            )
        # An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
        k.store.emit(["locked-set", "history", "projects", "changes", "conversation", "scene"], project_id)
        return view(k, project_id)

    return k.reply(run)


@rpc("lockedSet.lock")
def locked_set_lock(k: GuardKernel, project_id: str, object_ids: list[str]) -> Any:
    def run() -> Any:
        k.require_not_archived(project_id)
        wanted = _wanted(object_ids)
        return _lock_objects(k, project_id, [o for o in k.objects(project_id) if o["id"] in wanted])

    return k.reply(run)


@rpc("lockedSet.lockLayer")
def locked_set_lock_layer(k: GuardKernel, project_id: str, layer: str) -> Any:
    def run() -> Any:
        k.require_not_archived(project_id)
        objects = [o for o in k.objects(project_id) if o["layer"] == layer]
        if not objects:
            k.fail("not-found", f"There is no layer {js_string(layer)} in {_scene_name(k, project_id)}.")
        return _lock_objects(k, project_id, objects)

    return k.reply(run)


@rpc("lockedSet.lockSelection")
def locked_set_lock_selection(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.require_not_archived(project_id)
        names = set(selection_names(k, project_id))
        objects = [o for o in k.objects(project_id) if o["name"] in names]
        if not objects:
            k.fail("invalid-state", f"Nothing is selected in {_scene_name(k, project_id)}.")
        return _lock_objects(k, project_id, objects)

    return k.reply(run)


@rpc("lockedSet.check")
def locked_set_check(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        k.require_max(project_id)
        differing = compare_locked_set(k, project_id)
        count = k.locked_count(project_id)
        meta = k.state["lockedSets"][project_id]
        meta["lastCheckedAt"] = k.now()
        meta["lastCheckResult"] = "differs" if differing else "unchanged"
        k.store.emit(["locked-set"], project_id)
        seconds = max(0.1, js_round(count / 10) / 10)
        return {
            "checkedAt": meta["lastCheckedAt"],
            "result": meta["lastCheckResult"],
            "objectsChecked": count,
            "seconds": int(seconds) if float(seconds).is_integer() else seconds,
            "differing": differing,
        }

    return k.reply(run)


@rpc("lockedSet.refingerprint")
def locked_set_refingerprint(k: GuardKernel, project_id: str, object_ids: list[str], options: dict[str, Any] | None = None) -> Any:
    def run() -> Any:
        k.require_not_archived(project_id)
        if not isinstance(options, dict) or options.get("confirm") is not True:
            k.fail("confirmation-needed", "Taking the present state as the locked state needs your confirmation.")
        k.require_max(project_id)
        wanted = _wanted(object_ids)
        objects = [o for o in k.objects(project_id) if o["locked"] and o["id"] in wanted]
        if not objects:
            k.fail("invalid-input", "None of these objects are in the Locked Set.")
        locked = _locked(k, project_id)
        for o in objects:
            locked[o["id"]] = {"name": o["name"], "fingerprint": fingerprint_of(o)}
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "locked-set",
                "summary": f"Took the present state of {first_three([o['name'] for o in objects])} as the locked state.",
                "person": k.person()["name"],
            }
        )
        k.store.emit(["locked-set", "history"], project_id)
        return view(k, project_id)

    return k.reply(run)


# ---------------------------------------------------------------- the scene table
def _row(o: dict[str, Any]) -> dict[str, Any]:
    material = o["props"].get("Material")
    return {
        "objectId": o["id"],
        "name": o["name"],
        "layer": o["layer"],
        "kind": o["kind"],
        "locked": o["locked"],
        "setAside": o["layer"] == SET_ASIDE_LAYER,
        "material": material if material and material != "None" else None,
        "origin": o["origin"],
    }


def _floor(value: Any, default: int) -> int | None:
    """`Math.floor(value ?? default)`; None where JavaScript would make NaN of it."""
    if value is None or value is UNDEFINED:
        value = default
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return math.floor(value)


@rpc("scene.objects")
def scene_objects(k: GuardKernel, project_id: str, query: dict[str, Any] | None = None) -> Any:
    def run() -> Any:
        project = k.project(project_id)
        q = query if isinstance(query, dict) else {}
        everything = k.objects(project_id)
        selected = set(selection_names(k, project_id)) if q.get("selectedOnly") else set()
        given = q.get("text")
        text = js_trim(given).lower() if isinstance(given, str) else None
        layer = q.get("layer", UNDEFINED)
        locked = q.get("locked", UNDEFINED)
        matching = [
            o
            for o in everything
            if (not text or text in (o["name"] or "").lower())
            and (layer is UNDEFINED or o["layer"] == layer)
            and (locked is UNDEFINED or (isinstance(locked, bool) and o["locked"] == locked))
            and (not q.get("selectedOnly") or o["name"] in selected)
        ]
        given_offset = _floor(q.get("offset"), 0)
        given_limit = _floor(q.get("limit"), 50)
        offset = 0 if given_offset is None else max(0, given_offset)
        limit = 1 if given_limit is None else min(200, max(1, given_limit))
        layers: dict[str, dict[str, Any]] = {}
        for o in everything:
            entry = layers.setdefault(o["layer"], {"name": o["layer"], "total": 0, "locked": 0})
            entry["total"] += 1
            if o["locked"]:
                entry["locked"] += 1
        total = project.get("objectCount")
        if total is None:
            total = len(everything)
        partial = None
        if project.get("attachedScene") and len(everything) < total:
            partial = f"The sample scene lists {format_count(len(everything))} of {format_count(total)} objects."
        return {
            "rows": [_row(o) for o in matching[offset : offset + limit]],
            "total": len(matching),
            "offset": offset,
            "limit": limit,
            "layers": list(layers.values()),
            "partialNote": partial,
        }

    return k.reply(run)


__all__ = ["compare_locked_set", "first_three", "view"]
