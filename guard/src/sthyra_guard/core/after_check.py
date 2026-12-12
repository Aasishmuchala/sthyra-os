"""The after-check (rule FS, architecture 4.5): the scene before and after an Extension Command or a Free Script.

The scene is read twice through 3ds Max, just before the write and just after it: the internal action
`scene.fingerprints` (a digest per object of position, rotation, scale, vertex and face counts, bounding box, modifier
list and parent, and every material assignment) and the rows of `objects.list`. Each object's fingerprint here joins
the Guard's own readable fingerprint of its row (`rules.fingerprint_of`: Position, Rotation, Scale, Shape, Pivot,
Vertices, the values the Locked Set records) with 3ds Max's digest (`Max=`), so a change either one sees counts. The
comparison itself is `extensions.compare.compare_declared` (T14).

A Free Script declares nothing, so only the Locked Set is judged. An Extension Command's declaration is built from the
Change's own items (its kind, the properties it writes, its targets): what the person approved is what it may do.

[box] Stage 0 question 3: how long `scene.fingerprints` takes on a 4,812-object scene in 3ds Max, twice per step.
"""

from __future__ import annotations

import hashlib
import json
from typing import TYPE_CHECKING, Any

from ..extensions.compare import SHAPE_OR_POSITION, compare_declared
from .max_area import call_max
from .rules import fingerprint_of

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The part of a joined fingerprint that is 3ds Max's own digest.
MAX_PART = "Max"


def scene_prints(k: GuardKernel, project_id: str) -> dict[str, Any] | None:
    """The whole scene's fingerprints now, as `compare_declared` takes them, with each object's name and properties.
    None when 3ds Max cannot be read."""
    result = call_max(k, project_id, "scene.fingerprints", {})
    if result is None or not result.get("ok"):
        return None
    value = result.get("value") or {}
    digests = value.get("fingerprints")
    materials = value.get("materialAssignments")
    if not isinstance(digests, dict) or not isinstance(materials, dict):
        return None
    instance = k._reachable_instance(project_id)
    rows = k._read_all_rows(instance) if instance is not None else None
    if rows is None:
        return None
    by_id = {row.get("id"): row for row in rows}
    prints: dict[str, str] = {}
    names: dict[str, str] = {}
    props: dict[str, dict[str, Any]] = {}
    for object_id, digest in digests.items():
        row = by_id.get(object_id)
        own = fingerprint_of(row) if row is not None else ""
        prints[str(object_id)] = f"{own}|{MAX_PART}={digest}"
        names[str(object_id)] = str(row.get("name")) if row is not None else str(object_id)
        props[str(object_id)] = {"Name": row.get("name"), **(row.get("props") or {})} if row is not None else {}
    return {
        "fingerprints": prints,
        "objectCount": len(prints),
        "materialAssignments": {str(i): str(m) for i, m in materials.items()},
        "names": names,
        "props": props,
    }


def same_scene(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """The two reads show the same scene: every object, its fingerprint, its material and its properties."""
    return (
        a["fingerprints"] == b["fingerprints"]
        and a["materialAssignments"] == b["materialAssignments"]
        and (a.get("props") or {}) == (b.get("props") or {})
    )


def prints_digest(prints: dict[str, Any]) -> str:
    """One digest of a whole read, kept while 3ds Max is away instead of the read itself."""
    text = json.dumps(
        [prints["fingerprints"], prints["materialAssignments"], prints.get("props") or {}], sort_keys=True, separators=(",", ":")
    )
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def locked_ids(k: GuardKernel, project_id: str) -> list[str]:
    return list(k.state["lockedObjects"].get(project_id, {}))


def declaration_of(change: dict[str, Any]) -> dict[str, Any]:
    """What an Extension Change may do: its own kind, the properties its items write, on its own targets."""
    return {
        "level": "change",
        "changeKinds": [change["kind"]],
        "properties": list(dict.fromkeys(str(i.get("property")) for i in change["items"])),
        "targets": list(change["group"]["objectIds"]),
    }


def _readable_what(what: str) -> str:
    return SHAPE_OR_POSITION if what == MAX_PART else what


def compare(
    k: GuardKernel,
    project_id: str,
    before: dict[str, Any],
    after: dict[str, Any],
    declared: dict[str, Any] | None,
    record: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """The AfterCheck of a step: the Locked Set, and what was declared against what was done. `action` is 'none'
    until the caller acts on it."""
    names = {**before.get("names", {}), **after.get("names", {})}
    found = compare_declared(before, after, declared, locked=locked_ids(k, project_id), names=names, record=record)
    differing = [{**d, "what": _readable_what(d["what"])} for d in found["differing"]]
    return {
        "ranAt": k.now(),
        "objectsBefore": found["objectsBefore"],
        "objectsAfter": found["objectsAfter"],
        "materialAssignmentsChanged": found["materialAssignmentsChanged"],
        "lockedSet": found["lockedSet"],
        "differing": differing,
        "declared": found["declared"],
        "outsideDeclared": list(found["outsideDeclared"]),
        "action": "none",
    }


def _parts(text: str) -> dict[str, str]:
    return dict(part.split("=", 1) for part in text.split("|") if "=" in part)


def changed_objects(before: dict[str, Any], after: dict[str, Any]) -> list[dict[str, str]]:
    """What a step changed, object by object: the first part of its fingerprint that differs (or its material), with
    the value before and after. What no fingerprint covers is not seen."""
    out: list[dict[str, str]] = []
    fb, fa = before["fingerprints"], after["fingerprints"]
    mb, ma = before["materialAssignments"], after["materialAssignments"]
    for object_id, old in fb.items():
        new = fa.get(object_id)
        if new is None:
            continue
        if old != new:
            po, pn = _parts(old), _parts(new)
            key = next((key for key in po if po.get(key) != pn.get(key)), MAX_PART)
            out.append({"objectId": object_id, "property": _readable_what(key), "before": po.get(key, ""), "after": pn.get(key, "")})
        elif mb.get(object_id) != ma.get(object_id):
            out.append({"objectId": object_id, "property": "Material", "before": mb.get(object_id, ""), "after": ma.get(object_id, "")})
    return out


def written_values(before: dict[str, Any], after: dict[str, Any]) -> list[dict[str, str]]:
    """Every property value a step wrote, object by object, from the rows read before and after it (what a Free
    Script did: its script effects)."""
    out: list[dict[str, str]] = []
    pb, pa = before.get("props") or {}, after.get("props") or {}
    for object_id, old in pb.items():
        new = pa.get(object_id)
        if new is None:
            continue
        for key in dict.fromkeys([*old, *new]):
            if old.get(key) != new.get(key):
                out.append(
                    {
                        "objectId": object_id,
                        "property": key,
                        "before": "" if old.get(key) is None else str(old.get(key)),
                        "after": "" if new.get(key) is None else str(new.get(key)),
                    }
                )
    return out


def locked_prints(k: GuardKernel, project_id: str, prints: dict[str, Any]) -> dict[str, str]:
    """The fingerprints of the locked objects only: what is kept of a read while 3ds Max is away."""
    wanted = set(locked_ids(k, project_id))
    return {i: p for i, p in prints["fingerprints"].items() if i in wanted}


def locked_differing(k: GuardKernel, project_id: str, kept: dict[str, str], now: dict[str, Any]) -> list[dict[str, str]]:
    """The locked objects whose fingerprint now differs from the one kept."""
    out = []
    for object_id, old in kept.items():
        new = now["fingerprints"].get(object_id)
        if new == old:
            continue
        po, pn = _parts(old), _parts(new or "")
        key = next((key for key in po if po.get(key) != pn.get(key)), MAX_PART) if new is not None else None
        out.append(
            {
                "objectId": object_id,
                "objectName": now.get("names", {}).get(object_id, object_id),
                "what": _readable_what(key) if key is not None else "No longer in the scene",
            }
        )
    return out


__all__ = [
    "changed_objects",
    "compare",
    "declaration_of",
    "locked_differing",
    "locked_ids",
    "locked_prints",
    "prints_digest",
    "same_scene",
    "scene_prints",
    "written_values",
]
