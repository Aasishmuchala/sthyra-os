"""The after-check's comparison: what an Extension Command declared against what the scene shows it did.

`before` and `after` are the answers of the internal action `scene.fingerprints` for the whole scene, read just before
and just after the command: `{fingerprints: {id: str}, objectCount, materialAssignments: {id: material}}`. A
fingerprint covers what architecture 4.5 lists (position, rotation, scale, vertex and face counts, bounding box,
modifier list, parent), so the comparison sees every object that moved or changed shape, every material that was
assigned, and every object that came or went, however the command reached Max. Nothing that the fingerprints do not
cover can be seen here; the Change Record the host made (`record`) adds the writes made through `ctx`.

What a command may do, from its declaration (the Guard's table, never the request):
- Look: nothing.
- Add: make new objects. Nothing that was there may change.
- Change: change the targets (all objects when `targets` is None) in what its kinds and properties cover: a moved or
  reshaped object needs transform or reshape (or a shape property), a material needs assign-material (or Material),
  a new object needs reshape (a copy made while the original is set aside). No object may go.
A Free Script declares nothing: `declared` None gives 'not-declared', and only the Locked Set is judged.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from typing import Any, Literal, NotRequired, TypedDict

# What a fingerprint covers, by the property names a Change Record uses.
SHAPE_PROPERTIES = frozenset({"Position", "Rotation", "Scale", "Pivot", "Shape", "Vertices", "Modifiers", "Parent"})
# The properties each kind of Change writes by its nature.
KIND_PROPERTIES: dict[str, frozenset[str]] = {
    "assign-material": frozenset({"Material"}),
    "transform": frozenset({"Position", "Rotation", "Scale", "Pivot"}),
    "reshape": frozenset({"Shape", "Vertices", "Modifiers"}),
    "set-aside": frozenset({"Layer"}),
    "relink-paths": frozenset({"Path"}),
    "set-property": frozenset(),
    "render-settings": frozenset(),
}
# The Change Record names the render settings by this, where an object id would stand (as the Max-side host does).
RENDER_SETTINGS = "render-settings"
GONE = "No longer in the scene"
SHAPE_OR_POSITION = "Shape or position"


class Declared(TypedDict):
    level: Literal["look", "add", "change"]
    changeKinds: list[str]
    properties: list[str]
    # The objects the command was asked to act on; None when it may act on the whole scene.
    targets: NotRequired[list[str] | None]


class Differing(TypedDict):
    objectId: str
    objectName: str
    what: str


class Comparison(TypedDict):
    declared: Literal["matches", "changed-more-than-declared", "not-declared"]
    outsideDeclared: list[str]
    lockedSet: Literal["unchanged", "differs"]
    differing: list[Differing]
    objectsBefore: int
    objectsAfter: int
    materialAssignmentsChanged: int


def _read(value: Any, label: str) -> tuple[dict[str, str], int, dict[str, str]]:
    if type(value) is not dict or type(value.get("fingerprints")) is not dict:
        raise ValueError(f"The fingerprints {label} are not in the shape scene.fingerprints answers.")
    prints, count = value["fingerprints"], value.get("objectCount")
    materials = value.get("materialAssignments", {})
    if isinstance(count, bool) or not isinstance(count, int) or type(materials) is not dict:
        raise ValueError(f"The fingerprints {label} are not in the shape scene.fingerprints answers.")
    if not all(isinstance(k, str) and isinstance(v, str) for k, v in prints.items()):
        raise ValueError(f"The fingerprints {label} are not in the shape scene.fingerprints answers.")
    if len(prints) != count:
        raise ValueError(f"The fingerprints {label} must cover the whole scene.")
    return prints, count, {str(k): str(v) for k, v in materials.items()}


def _what(before: str, after: str | None) -> str:
    """What changed on an object: the first differing part of a readable fingerprint (`Position=…|Rotation=…`)."""
    if after is None:
        return GONE
    if "=" in before and "=" in after:
        old = dict(part.split("=", 1) for part in before.split("|") if "=" in part)
        new = dict(part.split("=", 1) for part in after.split("|") if "=" in part)
        for key in old:
            if old.get(key) != new.get(key):
                return key
    return SHAPE_OR_POSITION


def covered(declared: Mapping[str, Any]) -> frozenset[str]:
    """Every property a declaration allows a Change command to write."""
    out = set(declared.get("properties") or ())
    for kind in declared.get("changeKinds") or ():
        out |= KIND_PROPERTIES.get(kind, frozenset())
    return frozenset(out)


def compare_declared(
    before: Mapping[str, Any],
    after: Mapping[str, Any],
    declared: Declared | Mapping[str, Any] | None,
    *,
    locked: Iterable[str] = (),
    names: Mapping[str, str] | None = None,
    record: Sequence[Mapping[str, Any]] | None = None,
) -> Comparison:
    """Compares the scene before and after one Extension Command (or Free Script) with what it declared.

    `locked` holds the ids in the Project's Locked Set; `names` gives object names for what people read; `record` is
    the Change Record the host made, checked against the declaration too.
    """
    fb, count_before, mb = _read(before, "before")
    fa, count_after, ma = _read(after, "after")
    label = dict(names or {})

    def name(object_id: str) -> str:
        return label.get(object_id, object_id)

    added = [i for i in fa if i not in fb]
    removed = [i for i in fb if i not in fa]
    reshaped = [i for i in fb if i in fa and fb[i] != fa[i]]
    materials = [i for i in fb if i in fa and i in mb and i in ma and mb[i] != ma[i]]

    differing: list[Differing] = []
    locked_ids = set(locked)
    for object_id in fb:
        if object_id in locked_ids and fb[object_id] != fa.get(object_id):
            differing.append({"objectId": object_id, "objectName": name(object_id), "what": _what(fb[object_id], fa.get(object_id))})

    result: Comparison = {
        "declared": "not-declared",
        "outsideDeclared": [],
        "lockedSet": "differs" if differing else "unchanged",
        "differing": differing,
        "objectsBefore": count_before,
        "objectsAfter": count_after,
        "materialAssignmentsChanged": len(materials),
    }
    if declared is None:
        return result

    level = declared.get("level")
    kinds = set(declared.get("changeKinds") or ())
    allowed = covered(declared) if level == "change" else frozenset()
    targets = declared.get("targets")
    target_ids = None if targets is None or level != "change" else set(targets)
    made = set(added)

    def on_target(object_id: str) -> bool:
        return target_ids is None or object_id in target_ids or object_id in made

    outside: dict[str, None] = {}
    shape_ok = bool(allowed & SHAPE_PROPERTIES)
    for object_id in reshaped:
        if not (shape_ok and on_target(object_id)):
            outside[object_id] = None
    for object_id in materials:
        if not ("Material" in allowed and on_target(object_id)):
            outside[object_id] = None
    for object_id in removed:
        outside[object_id] = None
    if not (level == "add" or (level == "change" and "reshape" in kinds)):
        for object_id in added:
            outside[object_id] = None
    for item in record or ():
        object_id, prop = str(item.get("object")), str(item.get("property"))
        if level == "add":
            ok = object_id in made
        elif level == "change" and object_id == RENDER_SETTINGS:
            ok = "render-settings" in kinds or prop in (declared.get("properties") or ())
        else:
            ok = level == "change" and prop in allowed and on_target(object_id)
        if not ok:
            outside[object_id] = None

    result["outsideDeclared"] = [name(i) for i in outside]
    result["declared"] = "changed-more-than-declared" if outside else "matches"
    return result
