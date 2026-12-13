"""Writing an approved Change in 3ds Max, and writing values back: a port of app/src/guard/sample/core/apply.ts.

The sample wrote into its scene table. Here every write is one C4 action through the Max link, made in one undo group
by 3ds Max, with the kernel lock let go while 3ds Max works and the Change `applying`. When the lock is taken again
every check that guarded the decision is made again on live state (P2): the Project, the session, the Extension, the
Locked Set. If one no longer holds, what was written is taken back and the Change waits for a decision again.

The Change Record (architecture 4.6) keeps what reversing needs: the old material saved from 3ds Max into
`changes/<id>/files/` (reversing loads it and assigns it back); values, transforms and relinks keep before and after;
Set Aside keeps the layer each object came from; a reshape keeps the name of the modifier it added. An Extension
Command whose host cannot say what it did has no Change Record: it is reversed through a Recovery Point.

What 3ds Max answers decides what happens next (architecture 4.8):
- busy or a dialog: nothing was sent; the Change waits for a decision again.
- failed or refused (`undo: cancelled`): nothing changed; the Change waits for a decision again.
- `outcome-unknown`: the targets are read again. As before: nothing changed. As the Change writes them: it was
  written, with a notice. Anything else: it waits for Keep or Reverse with an after-check that says the scene differs
  and the Recovery Point offered.
- `gone` or `not-responding` mid-write: the session is interrupted and the same comparison is made now if 3ds Max
  answers, else when it is back (`resolve_unconfirmed`). Until then the Change stays `applying`.

Claims (T29 review): a Change is moved into `applying` before the kernel lock is first let go, by approve, by a
Standing Approval's write and by Reverse (`claim`), so a second Approve, a Reject, Keep, another Reverse or a restore
meets a refusal while 3ds Max works. The claim's entry in `unconfirmedApplies` (the state it came from, and, just
before anything is sent, what the targets held) reaches disk with the state, so a Guard that stops mid-write finds
the Change again when it starts and settles it as above (`settle_left_applying`). Only this process's own claims are
skipped when settling (`_live`, kept in memory).

Undo is never trusted alone: after a take-back, and after a Reverse that fails partway, the targets are read again,
and "Nothing changed" is said only when they are as they were; otherwise what differs is said and the Recovery Point
is offered.
"""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..errors import GuardError
from ..jsonio import clone
from ..kernel import locked_targets
from .after_check import (
    compare,
    declaration_of,
    locked_differing,
    locked_prints,
    prints_digest,
    same_scene,
    scene_prints,
)
from .max_area import error_code, interrupt, not_free_reason
from .rules import extension_off_reason, locked_set_reason, project_archived_reason
from .scene_values import ValueProblem, parse_vector
from .submit import region_media
from .text import js_string

if TYPE_CHECKING:
    from ..kernel import GuardKernel

log = logging.getLogger("sthyra_guard")

# Items of these kinds name files or the render settings, not scene objects.
NOT_SCENE_OBJECTS = ("relink-paths", "render-settings", "free-script")
TRANSFORM_VALUES = {"Position": "position", "Rotation": "rotation", "Scale": "scale"}
UNCONFIRMED = "unconfirmedApplies"
WAITING_LABEL = "Waiting for 3ds Max to say whether it was written"
REVERSING_LABEL = "Reversing in 3ds Max"
CHANGE_RECORD_FILE = "record.json"
# k.runtime: the ids of the Changes this process is writing now (its claims). Memory only: a Guard that starts again
# holds none, so every Change it finds `applying` was left by a Guard that stopped.
LIVE = "apply.live"


# ---------------------------------------------------------------- what can be written
def gone_reason(names: list[str]) -> str:
    listed = "".join(names) if len(names) <= 1 else f"{', '.join(names[:-1])} and {names[-1]}"
    many = len(names) > 1
    return f"{listed} {'are' if many else 'is'} no longer in the scene, so nothing can be written to {'them' if many else 'it'}."


def missing_targets(k: GuardKernel, project_id: str, kind: str, items: list[dict[str, Any]]) -> list[str]:
    """The names of a Change's targets that are no longer in its Project's scene, read now."""
    if kind in NOT_SCENE_OBJECTS or not items:
        return []
    present = k._objects_by_id(project_id, [i["objectId"] for i in items])
    return list(dict.fromkeys(str(i["objectName"]) for i in items if i["objectId"] not in present))


def after_media(change: dict[str, Any]) -> Any:
    """The after picture: the sample's region renders for the two walls it has, else what the Change carries."""
    if change["kind"] != "assign-material":
        return change.get("afterMedia")
    if change["id"] == "chg-0147":
        return {"src": "sample-media/ba-after.jpg", "alt": "West facade in travertine, region render"}
    first = change["items"][0] if change["items"] else {}
    after = first.get("after") if isinstance(first.get("after"), str) else None
    return region_media(change["projectId"], change["group"]["objectIds"], after)


def value_of(o: dict[str, Any], prop: str) -> str | None:
    """A property of a scene object as 3ds Max reports it. The layer and the name are the row's own."""
    if prop == "Layer":
        return o.get("layer") if o.get("layer") is not None else o["props"].get("Layer")
    if prop == "Name":
        return o["props"].get("Name", o.get("name"))
    value = o["props"].get(prop)
    return None if value is None else str(value)


def same_value(prop: str, a: Any, b: Any) -> bool:
    """Two values of a property are the same: transforms as numbers ("41500, 8650, 0" is "41500.0, 8650, 0")."""
    if a == b:
        return True
    if prop in TRANSFORM_VALUES and isinstance(a, str) and isinstance(b, str):
        try:
            return parse_vector(a, prop) == parse_vector(b, prop)
        except ValueProblem:
            return False
    return False


def _vector(prop: str, text: Any) -> list[float]:
    if not isinstance(text, str):
        raise GuardError("invalid-state", "A value to write is not text, so nothing was written.")
    try:
        return parse_vector(text, prop)
    except ValueProblem:
        raise GuardError(
            "invalid-state", f"{js_string(text)} is not a {prop.lower()} 3ds Max can take, so nothing was written."
        ) from None


def _material_file_name(k: GuardKernel, material: str) -> str:
    """The file an old material is saved to: the stand-in writes JSON, 3ds Max a .mat file."""
    safe = re.sub(r"[^A-Za-z0-9_.-]", "_", material) or "material"
    # [box] Stage 0 question 4: that `material.save-to-file` writes a .mat that `material.load-from-file` reads back
    # with every map path and value as it was.
    return f"{safe}.json" if getattr(k.max_link, "standin", None) is not None else f"{safe}.mat"


# ---------------------------------------------------------------- one call, the lock let go
def _call(k: GuardKernel, project_id: str, action: str, values: dict[str, Any], label: str | None = None) -> dict[str, Any] | None:
    """One C4 action on the Project's window, with the kernel lock let go while 3ds Max works. None: no window."""
    instance = k._reachable_instance(project_id)
    link = k.max_link
    if instance is None or link is None:
        return None
    with k.unlocked():
        return dict(link.call(instance, action, values, undo_label=label))


def _message(result: dict[str, Any] | None) -> str:
    error = (result or {}).get("error") or {}
    message = error.get("message") if isinstance(error, dict) else None
    return message if isinstance(message, str) and message else "3ds Max did not say why."


def _not_free(k: GuardKernel, project_id: str, result: dict[str, Any] | None) -> GuardError | None:
    code = error_code(result)
    if code not in ("busy", "dialog"):
        return None
    problem = not_free_reason(k, project_id, code) or {}
    return GuardError("max-unavailable", problem.get("reason", "3ds Max is not free."), {"refusalCode": problem.get("code")})


def _cancelled(change: dict[str, Any], result: dict[str, Any] | None) -> GuardError:
    return GuardError(
        "max-unavailable", f"{change['title']} failed in 3ds Max and was cancelled. Nothing changed. {_message(result)}"
    )


def _label(change: dict[str, Any], back: bool = False) -> str:
    return f"Sthyra OS: {'reverse ' if back else ''}{change['id']}"


def ensure_material(k: GuardKernel, project_id: str, name: str, file: str | None = None) -> None:
    """Makes sure the scene holds a material before it is assigned: loaded from its saved file when there is one,
    else found in the scene, else made."""
    if name == "None":
        return
    if file is not None and Path(file).is_file():
        result = _call(k, project_id, "material.load-from-file", {"file": file})
        if result is not None and result.get("ok"):
            return
    found = _call(k, project_id, "material.details", {"name": name})
    if found is not None and found.get("ok"):
        return
    if error_code(found) != "unknown-object":
        raise _not_free(k, project_id, found) or GuardError(
            "max-unavailable", f"3ds Max could not say whether the scene holds {name}. Nothing changed. {_message(found)}"
        )
    # [box] 4.6: in 3ds Max a material the scene lacks comes from the Studio Library's .mat file; until then a plain
    # material of that name is made.
    made = _call(k, project_id, "material.create", {"name": name})
    if made is None or not made.get("ok"):
        raise _not_free(k, project_id, made) or GuardError(
            "max-unavailable", f"3ds Max could not make the material {name}. Nothing changed. {_message(made)}"
        )


def _save_old_materials(k: GuardKernel, change: dict[str, Any], items: list[dict[str, Any]]) -> dict[str, str]:
    """Saves every material the Change replaces into its record's files, before the write."""
    saved: dict[str, str] = {}
    names = list(dict.fromkeys(i["before"] for i in items if isinstance(i.get("before"), str) and i["before"] != "None"))
    if not names:
        return saved
    folder = k.stores.changes(change["projectId"]).files_dir(change["id"])
    for name in names:
        dest = folder / _material_file_name(k, name)
        result = _call(k, change["projectId"], "material.save-to-file", {"name": name, "dest": str(dest)})
        if result is not None and result.get("ok") and dest.is_file():
            saved[name] = dest.name
        elif error_code(result) != "unknown-object":
            raise _not_free(k, change["projectId"], result) or GuardError(
                "max-unavailable", f"3ds Max could not save {name} for the Change Record. Nothing changed. {_message(result)}"
            )
    return saved


# ---------------------------------------------------------------- the write, and the way back
def _write_call(prop: str, ids: list[str], value: Any) -> tuple[str, dict[str, Any]]:
    """The C4 action that writes one property on these objects."""
    if prop == "Material":
        return "material.assign", {"ids": ids, "material": value}
    if prop == "Layer":
        return "object.return", {"layers": {i: value for i in ids}}
    if prop in TRANSFORM_VALUES:
        return "object.transform", {"ids": ids, TRANSFORM_VALUES[prop]: _vector(prop, value)}
    return "property.set", {"ids": ids, "property": prop, "value": value}


def _forward_call(change: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """The one C4 action that writes the Change."""
    kind = change["kind"]
    items = change["items"]
    ids = [i["objectId"] for i in items]
    first = items[0] if items else {}
    if change["requestKind"] == "extension-command":
        extension, _, command = change["action"].partition(".")
        inputs: dict[str, Any] = {}
        if ids:
            inputs = {"ids": ids, "property": first.get("property"), "value": first.get("after")}
        return "extension.run", {"extension": extension, "command": command, "inputs": inputs}
    if any(not isinstance(i.get("after"), str) or not isinstance(i.get("property"), str) for i in items):
        raise GuardError("invalid-state", "A value to write is not text, so nothing was written.")
    if kind == "assign-material":
        return "material.assign", {"ids": ids, "material": first["after"]}
    if kind == "set-aside":
        return "object.set-aside", {"ids": ids}
    if kind == "reshape":
        # [box] 4.6: which modifier class a reshape adds in 3ds Max; the stand-in takes the Change's own words.
        return "object.reshape", {"ids": ids, "modifier": {"class": first["after"], "values": {}}}
    if kind == "render-settings":
        return "render-settings.change", {"property": first["property"], "value": first["after"]}
    if kind == "relink-paths":
        return "paths.relink", {"items": [{"from": i["before"], "to": i["after"]} for i in items]}
    return _write_call(first["property"], ids, first["after"])


def _grouped(items: list[dict[str, Any]], key: str) -> list[tuple[str, Any, list[str]]]:
    """Items by property and value, in their order: one write each."""
    out: dict[tuple[str, str], list[str]] = {}
    values: dict[tuple[str, str], Any] = {}
    for item in items:
        mark = (str(item["property"]), repr(item[key]))
        out.setdefault(mark, []).append(item["objectId"])
        values[mark] = item[key]
    return [(prop, values[(prop, r)], ids) for (prop, r), ids in out.items()]


def back_calls(k: GuardKernel, change: dict[str, Any], record: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """The C4 actions that put a Change Record's before values back, in order."""
    kind = change["kind"]
    items = record["items"]
    keep = record.get("restore") or {}
    if any(not isinstance(i.get("before"), str) or not isinstance(i.get("property"), str) for i in items):
        raise GuardError("invalid-state", "A value to write is not text, so nothing was written.")
    if change["requestKind"] != "extension-command":
        if kind == "render-settings":
            return [("render-settings.change", {"property": i["property"], "value": i["before"]}) for i in items]
        if kind == "relink-paths":
            return [("paths.relink", {"items": [{"from": i["after"], "to": i["before"]} for i in items]})]
        if kind == "reshape":
            added = keep.get("addedModifiers") or {}
            if not added:
                raise GuardError("invalid-state", f"{change['id']} has no record of the modifier it added, so it cannot be reversed.")
            return [("object.remove-modifier", {"id": i, "modifierName": name}) for i, name in added.items()]
        if kind == "set-aside":
            layers = keep.get("layers") or {i["objectId"]: i["before"] for i in items}
            return [("object.return", {"layers": dict(layers)})]
    return [_write_call(prop, ids, value) for prop, value, ids in _grouped(items, "before")]


def _materials_for(calls: list[tuple[str, dict[str, Any]]]) -> list[str]:
    return list(dict.fromkeys(v["material"] for a, v in calls if a == "material.assign"))


def write_back(k: GuardKernel, change: dict[str, Any], record: dict[str, Any], before: dict[str, Any] | None = None) -> None:
    """Writes a Change Record's before values in 3ds Max (Reverse). One undo step per write. If one fails, the ones
    made are undone and the targets read again: "Nothing changed" is said only when they hold what they held before
    the first write (`before`, read by the caller with `back_state`). Otherwise the error names what differs and
    offers the Recovery Point (details `differs`); undo alone is not trusted (question 9)."""
    project_id = change["projectId"]
    calls = back_calls(k, change, record)
    files = (record.get("restore") or {}).get("materialFiles") or {}
    folder = k.stores.changes(project_id).files_dir(change["id"]) if files else None
    for material in _materials_for(calls):
        saved = files.get(material)
        ensure_material(k, project_id, material, str(folder / saved) if folder is not None and isinstance(saved, str) else None)
    done: list[tuple[str, dict[str, Any], Any]] = []
    for action, values in calls:
        result = _call(k, project_id, action, values, _label(change, back=True))
        if result is not None and result.get("ok"):
            done.append((action, values, result.get("value")))
            continue
        _undo_writes(k, project_id, len(done))
        code = error_code(result)
        if code in ("gone", "not-responding", "outcome-unknown"):
            if code != "outcome-unknown":
                interrupt(k, [project_id], "3ds Max stopped answering while a Change was reversed.")
            raise GuardError(
                "max-unavailable",
                f"3ds Max stopped answering while {change['id']} was reversed. Look at the scene before you decide again.",
            )
        if done:
            # Writes were made and undone: the targets are read again before anything is said about them.
            now = back_state(k, change, record)
            if now is None or before is None or not same_state(now, before):
                raise _part_reversed(k, change, record, before, now, result)
        raise _not_free(k, project_id, result) or GuardError(
            "max-unavailable", f"Reversing {change['id']} failed in 3ds Max and was cancelled. Nothing changed. {_message(result)}"
        )


def _undo_writes(k: GuardKernel, project_id: str, count: int) -> None:
    """Takes back the last `count` undo steps the Guard just made."""
    for _ in range(count):
        _call(k, project_id, "undo.last", {})


def _listed(names: list[str]) -> str:
    return "".join(names) if len(names) <= 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _point_text(k: GuardKernel, change: dict[str, Any]) -> str:
    """"restore Recovery Point <file>": the newest point of the Change's scene taken before it wrote."""
    from .recovery import newest_point_before

    point = newest_point_before(k, change["projectId"], change)
    return f"restore Recovery Point {point['fileName']}" if point else "restore a Recovery Point taken before it"


def _part_reversed(
    k: GuardKernel,
    change: dict[str, Any],
    record: dict[str, Any],
    before: dict[str, Any] | None,
    now: dict[str, Any] | None,
    result: dict[str, Any] | None,
) -> GuardError:
    """A Reverse that failed after some of its writes, and whose undo did not put the targets back (or could not be
    checked): what differs, and the Recovery Point. Never "Nothing changed"."""
    every = list(dict.fromkeys(str(i["objectName"]) for i in record["items"]))
    then = f"Look at the scene, then Reverse {change['id']} again or {_point_text(k, change)}."
    if now is None or before is None:
        names = every
        text = (
            f"Reversing {change['id']} failed in 3ds Max partway, and 3ds Max did not answer when the targets were read "
            f"again, so it is not known whether undo put them back. {_message(result)} {then}"
        )
    else:
        names = _differing_names(before, now, record["items"]) or every
        many = len(names) > 1
        text = (
            f"Reversing {change['id']} failed in 3ds Max partway, and undo did not put the scene back: {_listed(names)} "
            f"{'are' if many else 'is'} not as before the Reverse. {_message(result)} {then}"
        )
    return GuardError("max-unavailable", text, {"objectNames": names, "differs": True})


# ---------------------------------------------------------------- reading the targets again
def whole_scene(change: dict[str, Any]) -> bool:
    """An Extension Command or a Free Script cannot say beforehand what it writes: the whole scene is read."""
    return change["requestKind"] == "extension-command" or change["kind"] == "free-script"


def same_state(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Two reads of the same targets hold the same, compared as JSON (a read kept on disk against one made now)."""
    return bool(clone(a) == clone(b))


def back_state(k: GuardKernel, change: dict[str, Any], record: dict[str, Any]) -> dict[str, Any] | None:
    """What a Change Record's targets hold now, read from 3ds Max (Reverse): the objects its items name, the render
    settings or the scene's files. An Extension Command's record names objects. None when 3ds Max does not answer."""
    typed = change["requestKind"] != "extension-command"
    kind = change["kind"] if typed and change["kind"] in ("render-settings", "relink-paths") else "objects"
    return _read_targets(k, change["projectId"], kind, [i["objectId"] for i in record["items"]])


def target_state(k: GuardKernel, change: dict[str, Any]) -> dict[str, Any] | None:
    """What the Change's targets hold now, read from 3ds Max: object rows (props, layer, modifiers), the render
    settings or the scene's files. None when 3ds Max does not answer."""
    project_id = change["projectId"]
    if whole_scene(change):
        prints = scene_prints(k, project_id)
        if prints is None:
            return None
        return {"digest": prints_digest(prints), "locked": locked_prints(k, project_id, prints)}
    return _read_targets(k, project_id, change["kind"], [i["objectId"] for i in change["items"]])


def _read_targets(k: GuardKernel, project_id: str, kind: str, ids: list[str]) -> dict[str, Any] | None:
    if kind == "render-settings":
        result = _call(k, project_id, "render-settings.read", {})
        if result is None or not result.get("ok"):
            return None
        return {"settings": dict((result.get("value") or {}).get("values") or {})}
    if kind == "relink-paths":
        result = _call(k, project_id, "scene.dependencies", {})
        if result is None or not result.get("ok"):
            return None
        return {"paths": sorted(str(f.get("path")) for f in (result.get("value") or {}).get("files") or [])}
    if not ids:
        return {"objects": {}}
    result = _call(k, project_id, "object.details", {"ids": list(dict.fromkeys(ids))})
    if result is None or not result.get("ok"):
        return None
    rows = (result.get("value") or {}).get("rows") or []
    return {
        "objects": {
            r["id"]: {"props": dict(r.get("props") or {}), "layer": r.get("layer"), "name": r.get("name"), "modifiers": list(r.get("modifiers") or [])}
            for r in rows
        }
    }


def _written(change: dict[str, Any], before: dict[str, Any], now: dict[str, Any]) -> bool:
    """Whether the targets now hold what the Change writes."""
    kind = change["kind"]
    items = change["items"]
    if "settings" in now:
        return all(same_value(i["property"], now["settings"].get(i["property"]), i["after"]) for i in items)
    if "paths" in now:
        return all(i["after"] in now["paths"] and i["before"] not in now["paths"] for i in items)
    objects = now.get("objects") or {}
    for item in items:
        o = objects.get(item["objectId"])
        if o is None:
            return False
        if kind == "reshape":
            was = ((before.get("objects") or {}).get(item["objectId"]) or {}).get("modifiers") or []
            if len(o["modifiers"]) != len(was) + 1:
                return False
        elif not same_value(item["property"], value_of(o, item["property"]), item["after"]):
            return False
    return True


def outcome_of(k: GuardKernel, change: dict[str, Any], before: dict[str, Any]) -> str | None:
    """'before' (nothing was written), 'after' (all of it was) or 'differs'; None when 3ds Max does not answer."""
    now = target_state(k, change)
    if now is None:
        return None
    if same_state(now, before):
        return "before"
    if whole_scene(change):
        return "differs"
    return "after" if _written(change, before, now) else "differs"


def _reversed_in(change: dict[str, Any], record: dict[str, Any], now: dict[str, Any]) -> bool:
    """Whether a Change Record's targets now hold its before values: the Reverse was written, all of it."""
    items = record["items"]
    if "settings" in now:
        return all(same_value(i["property"], now["settings"].get(i["property"]), i["before"]) for i in items)
    if "paths" in now:
        return all(i["before"] in now["paths"] and i["after"] not in now["paths"] for i in items)
    objects = now.get("objects") or {}
    added = (record.get("restore") or {}).get("addedModifiers") or {}
    for item in items:
        o = objects.get(item["objectId"])
        if o is None:
            return False
        if change["kind"] == "reshape" and change["requestKind"] != "extension-command":
            if added.get(item["objectId"]) in o["modifiers"]:
                return False
        elif not same_value(item["property"], value_of(o, item["property"]), item["before"]):
            return False
    return True


def _differing_names(before: dict[str, Any], now: dict[str, Any], items: list[dict[str, Any]]) -> list[str]:
    """What differs between two reads of the same targets, by name: the objects, the render settings or the files."""
    if "settings" in now:
        was, is_now = before.get("settings") or {}, now["settings"]
        return [str(key) for key in dict.fromkeys([*was, *is_now]) if clone(was.get(key)) != clone(is_now.get(key))]
    if "paths" in now:
        was_paths, now_paths = set(before.get("paths") or []), set(now["paths"])
        return list(
            dict.fromkeys(
                str(i["objectName"])
                for i in items
                if any((p in was_paths) != (p in now_paths) for p in (i["before"], i["after"]))
            )
        )
    named = {i["objectId"]: str(i["objectName"]) for i in items}
    was_objects, now_objects = before.get("objects") or {}, now.get("objects") or {}
    return [
        named.get(i) or str((now_objects.get(i) or was_objects.get(i) or {}).get("name") or i)
        for i in dict.fromkeys([*was_objects, *now_objects])
        if clone(was_objects.get(i)) != clone(now_objects.get(i))
    ]


def _differing_targets(change: dict[str, Any], before: dict[str, Any], now: dict[str, Any] | None) -> list[dict[str, str]]:
    """The targets that hold neither their before value nor the Change's, for the after-check."""
    out = []
    objects = (now or {}).get("objects") or {}
    for item in change["items"]:
        o = objects.get(item["objectId"])
        if o is None:
            out.append({"objectId": item["objectId"], "objectName": item["objectName"], "what": "No longer in the scene"})
            continue
        value = value_of(o, item["property"])
        if not same_value(item["property"], value, item["after"]) and not same_value(item["property"], value, item["before"]):
            out.append({"objectId": item["objectId"], "objectName": item["objectName"], "what": str(item["property"])})
    return out


# ---------------------------------------------------------------- the Change Record
def _record_of(
    k: GuardKernel, change: dict[str, Any], items: list[dict[str, Any]], restore: dict[str, Any]
) -> dict[str, Any]:
    n = change["id"][4:]
    files = restore.get("materialFiles") or {}
    files_created = (
        [f".sthyra\\changes\\{change['id']}\\files\\{name}" for name in files.values()]
        if files
        else [f".sthyra\\changes\\{change['id']}\\{CHANGE_RECORD_FILE}"]
    )
    return {
        "id": f"cr-{n}",
        "changeId": change["id"],
        "projectId": change["projectId"],
        "sceneFileName": change["sceneFileName"],
        "writtenAt": k.now(),
        "items": [
            {"objectId": i["objectId"], "objectName": i["objectName"], "property": i["property"], "before": i["before"], "after": i["after"]}
            for i in items
        ],
        "filesCreated": files_created,
        "reversal": "from-record",
        "restore": restore,
    }


def _keep_record(k: GuardKernel, change: dict[str, Any], record: dict[str, Any]) -> None:
    k.state["records"] = [r for r in k.state["records"] if r["changeId"] != change["id"]]
    k.state["records"].append(record)
    change["recordId"] = record["id"]
    change["reversible"] = True
    change["notReversibleReason"] = None


def _host_record(k: GuardKernel, change: dict[str, Any], value: Any, names: dict[str, str]) -> list[dict[str, Any]] | None:
    """The items of an Extension Command's Change Record, from what its host recorded. None when the host could not
    say what it did (no record, or a value it did not know before)."""
    entries = (value or {}).get("changeRecord") if isinstance(value, dict) else None
    if not isinstance(entries, list) or not entries:
        return None
    items = []
    for e in entries:
        if not isinstance(e, dict) or not isinstance(e.get("before"), str) or not isinstance(e.get("after"), str):
            return None
        object_id = str(e.get("object"))
        items.append(
            {"objectId": object_id, "objectName": names.get(object_id, object_id), "property": str(e.get("property")), "before": e["before"], "after": e["after"]}
        )
    return items


def _not_reversible_text(k: GuardKernel, change: dict[str, Any], why: str) -> str:
    from .recovery import newest_point_before

    point = newest_point_before(k, change["projectId"], change)
    where = f"Restore Recovery Point {point['fileName']} instead." if point else "Restore a Recovery Point taken before it instead."
    return f"{why} {where}"


# ---------------------------------------------------------------- after re-acquiring the lock
def _extension_usable(k: GuardKernel, action: str) -> tuple[dict[str, Any] | None, bool]:
    extension_id, _, command = action.partition(".")
    extension = next((e for e in k.state["extensions"] if e["id"] == extension_id), None) if extension_id else None
    known = extension is not None and any(c["id"] == command for c in extension.get("commands") or [])
    return extension, bool(extension and known and extension.get("enabled"))


def recheck(k: GuardKernel, change: dict[str, Any], session_id: str) -> GuardError | None:
    """Every check that guarded the decision, made again on live state now (P2). None when they all still hold."""
    if change["state"] != "applying":
        # Claimed before the lock was let go (`claim`): no other decision may have been taken on it meanwhile.
        return GuardError("invalid-state", f"{change['id']} is no longer being applied, so what was written is taken back.")
    project = k.project(change["projectId"])
    if project.get("archived"):
        return GuardError("project-archived", project_archived_reason(project["name"]))
    attached = (project.get("attachedScene") or {}).get("fileName")
    if attached != change["sceneFileName"]:
        return GuardError("invalid-state", f"The Attached Scene of {project['name']} changed while {change['id']} was written.")
    session = k.session(change["projectId"])
    if session["id"] != session_id:
        return GuardError(
            "invalid-state", f"The session on {project['name']} ended before {change['id']} was written. Nothing was changed; decide on it again."
        )
    if session["state"] != "active":
        return GuardError(
            "invalid-state",
            f"The session on {project['name']} was interrupted. Resume it in the Max panel, then decide on {change['id']}.",
        )
    if change["requestKind"] == "extension-command":
        extension, usable = _extension_usable(k, change["action"])
        if not usable:
            return GuardError("extension-off", extension_off_reason(extension["name"] if extension else change["action"]))
    locked = locked_targets(k, change)
    if locked:
        return GuardError("locked-set", locked_set_reason(locked), {"objectNames": locked})
    return None


# ---------------------------------------------------------------- claims
def _live(k: GuardKernel) -> set[str]:
    live = k.runtime.get(LIVE)
    if live is None:
        live = k.runtime[LIVE] = set()
    return live  # type: ignore[no-any-return]


def claimed(k: GuardKernel, change: dict[str, Any]) -> bool:
    """Whether this process is writing the Change now."""
    return change["id"] in _live(k)


def claim(k: GuardKernel, change: dict[str, Any], *, reverse: bool = False) -> None:
    """Moves a Change into `applying` before the kernel lock is first let go, so no other decision is taken on it while
    3ds Max works: approve, reject, keep and reverse all ask for another state, and a restore or a new Recovery Point
    waits (`refuse_while_applying`). Its entry keeps the state it came from; a Guard that stops meanwhile finds it."""
    entry: dict[str, Any] = {"wasState": change["state"]}
    if reverse:
        entry["reverse"] = True
    _pending(k)[change["id"]] = entry
    _live(k).add(change["id"])
    change["state"] = "applying"
    if reverse:
        change["applyProgress"] = {"step": 1, "of": 1, "label": REVERSING_LABEL}


def release(k: GuardKernel, change: dict[str, Any]) -> None:
    """Ends this process's claim. The entry stays only while the Change is still `applying`: 3ds Max went away during
    the write, and it is settled when 3ds Max is back."""
    _live(k).discard(change["id"])
    if change["state"] != "applying":
        _pending(k).pop(change["id"], None)


def mark_sent(
    k: GuardKernel, change: dict[str, Any], before: dict[str, Any] | None, restore: dict[str, Any] | None = None, media: Any = None
) -> None:
    """Kept in the Change's entry just before anything is sent to 3ds Max: what the targets held (None: not read by
    the Guard), so the write can be settled if the Guard stops before 3ds Max answers."""
    entry = _pending(k).setdefault(change["id"], {"wasState": "awaiting-approval"})
    entry.update({"sent": True, "before": before, "restore": dict(restore or {}), "media": media})


# ---------------------------------------------------------------- applying
def _restore_state(change: dict[str, Any], state: str, progress: Any) -> None:
    change["state"] = state
    change["applyProgress"] = progress


def apply_change(k: GuardKernel, change: dict[str, Any], *, session_id: str | None = None) -> None:
    """Writes an approved Change in 3ds Max and keeps its Change Record. The last backstop of the Locked Set: nothing
    is written when any item would move, reshape or set aside an object that is locked now. On any error nothing
    stays written and the Change is as it was (waiting for a decision), except when 3ds Max went away mid-write, or
    when a re-check after the write fails and undo does not take the write back (details `written`)."""
    project_id = change["projectId"]
    if session_id is None:
        session_id = k.session(project_id)["id"]
    was_state, was_progress = change["state"], change.get("applyProgress")
    # A Standing Approval's write is claimed here, before the lock is first let go; approve holds its own claim.
    own = not claimed(k, change)
    if own:
        claim(k, change)
    try:
        _apply(k, change, session_id, was_state, was_progress)
    finally:
        if own:
            release(k, change)


def _apply(k: GuardKernel, change: dict[str, Any], session_id: str, was_state: str, was_progress: Any) -> None:
    project_id = change["projectId"]
    try:
        locked = locked_targets(k, change)
        if locked:
            raise GuardError("locked-set", locked_set_reason(locked), {"objectNames": locked})
        # Everything that can fail is worked out before the write: the targets, the values, the materials, the media.
        gone = missing_targets(k, project_id, change["kind"], change["items"])
        if gone:
            raise GuardError("invalid-state", gone_reason(gone), {"objectNames": gone})
        media = after_media(change)
        extension = change["requestKind"] == "extension-command"
        if not change["items"] and not extension:
            # Nothing to write (a Change that names no object), as the sample: its record is written, empty.
            _written_now(k, change, [], {}, media)
            return
        action, values = _forward_call(change)
        restore: dict[str, Any] = {}
        if action == "material.assign":
            ensure_material(k, project_id, values["material"])
            restore["materialFiles"] = _save_old_materials(k, change, change["items"])
        if change["kind"] == "set-aside":
            restore["layers"] = {i["objectId"]: i["before"] for i in change["items"]}
        before = target_state(k, change)
        prints = scene_prints(k, project_id) if extension else None
        if before is None or (extension and prints is None):
            raise GuardError("max-unavailable", "3ds Max did not answer when the targets were read. Nothing was sent.")
    except BaseException:
        if change["state"] == "applying":
            _restore_state(change, was_state, was_progress)
        raise

    mark_sent(k, change, before, restore, media)
    result = _call(k, project_id, action, values, _label(change))
    # The lock is held again: the result first, then every check again.
    if result is None or not result.get("ok"):
        _restore_state(change, was_state, was_progress)
        _failed(k, change, result, before, restore, session_id, media, was_state, was_progress)
        return
    problem = recheck(k, change, session_id)
    if problem is not None:
        if change["state"] != "applying":
            # Decided on meanwhile, which a claim does not allow: the write is taken back and that decision stands.
            if not _take_back(k, change, before, prints):
                log.warning("A write the Guard took back could not be checked: %s", change["id"])
            raise problem
        if _take_back(k, change, before, prints):
            _restore_state(change, was_state, was_progress)
            raise problem
        raise _stays_written(k, change, problem, before, prints, restore, media, result.get("value"))
    if extension:
        assert prints is not None
        _extension_written(k, change, prints, result.get("value"), media)
        return
    value = result.get("value") or {}
    if change["kind"] == "reshape":
        restore["addedModifiers"] = dict(value.get("added") or {})
    _written_now(k, change, change["items"], restore, media)


def _written_now(k: GuardKernel, change: dict[str, Any], items: list[dict[str, Any]], restore: dict[str, Any], media: Any) -> None:
    _keep_record(k, change, _record_of(k, change, items, restore))
    change["afterMedia"] = media
    change["state"] = "awaiting-verdict"
    change["applyProgress"] = None
    k.mark(change["id"])


def _take_back(k: GuardKernel, change: dict[str, Any], before: dict[str, Any], prints: dict[str, Any] | None) -> bool:
    """Takes back a write a re-check no longer allows: the undo step, then the targets read again. Undo alone is not
    trusted (another step may be the last one, question 9): an Extension Command's whole scene is compared with the
    read before it; a Change that names its targets has their values written back when they still differ. True only
    when the scene is as it was before the write."""
    project_id = change["projectId"]
    _call(k, project_id, "undo.last", {})
    if whole_scene(change) and prints is not None:
        again = scene_prints(k, project_id)
        return again is not None and same_scene(again, prints)
    outcome = outcome_of(k, change, before)
    if outcome == "before":
        return True
    if outcome is None or whole_scene(change):
        return False
    objects = before.get("objects") or {}
    record = {
        "items": [
            {**i, "before": value_of(objects[i["objectId"]], i["property"]) if i["objectId"] in objects else i["before"]}
            for i in change["items"]
        ]
    }
    try:
        write_back(k, change, record)
    except GuardError:
        log.warning("A write the Guard took back could not be checked: %s", change["id"])
    return outcome_of(k, change, before) == "before"


def _stays_written(
    k: GuardKernel,
    change: dict[str, Any],
    problem: GuardError,
    before: dict[str, Any],
    prints: dict[str, Any] | None,
    restore: dict[str, Any],
    media: Any,
    value: Any,
) -> GuardError:
    """A write a re-check no longer allows, that undo did not take back: the scene holds it, so it is not offered for a
    decision again as if nothing changed. When the targets hold what it writes, its Change Record is kept (Keep or
    Reverse); otherwise it waits for Keep with the after-check, and the Recovery Point is offered. Answers the error
    the caller raises: the re-check's reason and what stands (details `written`)."""
    project_id = change["projectId"]
    why = f"{problem.message} {change['id']} was written before that, and undo did not take it back."
    if not whole_scene(change) and outcome_of(k, change, before) == "after":
        _written_now(k, change, change["items"], restore, media)
        text = f"{why} Change Record {change['recordId']} is written: Keep or Reverse it."
        k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": text}])
    elif whole_scene(change):
        now = scene_prints(k, project_id)
        entries = (value or {}).get("changeRecord") if isinstance(value, dict) else None
        record = [e for e in entries if isinstance(e, dict)] if isinstance(entries, list) else None
        if prints is not None and now is not None:
            check = compare(k, project_id, prints, now, declaration_of(change), record)
        else:
            count = len((prints or {}).get("fingerprints") or {})
            check = {
                "ranAt": k.now(), "objectsBefore": count, "objectsAfter": count, "materialAssignmentsChanged": 0,
                "lockedSet": "unchanged", "differing": [], "declared": "not-declared", "outsideDeclared": [], "action": "none",
            }
        check["action"] = "recovery-point-offered"
        change["afterCheck"] = check
        change["afterMedia"] = media
        change["applyProgress"] = None
        change["state"] = "awaiting-verdict"
        change["reversible"] = False
        change["notReversibleReason"] = _not_reversible_text(k, change, why)
        meta = k.state["lockedSets"].get(project_id)
        if meta:
            meta["lastCheckedAt"] = k.now()
            meta["lastCheckResult"] = "differs" if check["differing"] else "unchanged"
        k.mark(change["id"])
        k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": change["notReversibleReason"]}])
        text = change["notReversibleReason"]
    else:
        _differs(k, change, before, media, why)
        text = change["notReversibleReason"]
    details = {**(problem.details or {}), "changeId": change["id"], "written": True}
    return GuardError(problem.code, text, details)


def _extension_written(k: GuardKernel, change: dict[str, Any], before: dict[str, Any], value: Any, media: Any) -> None:
    """After an Extension Command: the after-check. The Locked Set changed or more changed than declared: the step
    is undone and the scene read again; if it is not as before, the Recovery Point is offered."""
    project_id = change["projectId"]
    after = scene_prints(k, project_id)
    entries = (value or {}).get("changeRecord") if isinstance(value, dict) else None
    record = [e for e in entries if isinstance(e, dict)] if isinstance(entries, list) else None
    if after is None:
        check = None
    else:
        check = compare(k, project_id, before, after, declaration_of(change), record)
    change["afterMedia"] = media
    change["applyProgress"] = None
    if check is not None and check["lockedSet"] == "unchanged" and check["declared"] == "matches":
        change["afterCheck"] = check
        names = {**before.get("names", {}), **after.get("names", {})} if after else {}
        items = _host_record(k, change, value, names)
        if items is not None:
            _keep_record(k, change, _record_of(k, change, items, {}))
        else:
            change["reversible"] = False
            change["notReversibleReason"] = _not_reversible_text(
                k, change, f"{change['action']} did not say what it changed, so {change['id']} has no Change Record."
            )
        change["state"] = "awaiting-verdict"
        k.mark(change["id"])
        return
    _call(k, project_id, "undo.last", {})
    again = scene_prints(k, project_id)
    undone = again is not None and same_scene(again, before)
    if check is None:
        check = {
            "ranAt": k.now(), "objectsBefore": len(before["fingerprints"]), "objectsAfter": len(before["fingerprints"]),
            "materialAssignmentsChanged": 0, "lockedSet": "unchanged", "differing": [], "declared": "changed-more-than-declared",
            "outsideDeclared": [], "action": "none",
        }
    what = (
        f"changed the Locked Set ({', '.join(d['objectName'] for d in check['differing'])})"
        if check["differing"]
        else f"changed more than it declared ({', '.join(check['outsideDeclared'])})"
        if check["outsideDeclared"]
        else "could not be checked"
    )
    change["reversible"] = False
    person = k.person()
    meta = k.state["lockedSets"].get(project_id)
    if undone:
        check["action"] = "undone"
        change["state"] = "reversed"
        change["reversedVia"] = "after-check"
        change["verdictAt"] = k.now()
        text = f"{change['id']} {what}. The step was undone. Nothing is different in {change['sceneFileName']}."
        k.store.append_history(
            {"projectId": project_id, "kind": "refusal", "summary": text, "person": person["name"], "role": change["role"], "level": "change", "changeId": change["id"]}
        )
        k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": text}])
    else:
        check["action"] = "recovery-point-offered"
        change["state"] = "awaiting-verdict"
        change["notReversibleReason"] = _not_reversible_text(k, change, f"{change['id']} {what} and undo did not put it back.")
        k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": change["notReversibleReason"]}])
    if meta:
        meta["lastCheckedAt"] = k.now()
        meta["lastCheckResult"] = "differs" if check["differing"] and check["action"] != "undone" else "unchanged"
    change["afterCheck"] = check
    k.mark(change["id"])


# ---------------------------------------------------------------- what 3ds Max answered
def _failed(
    k: GuardKernel,
    change: dict[str, Any],
    result: dict[str, Any] | None,
    before: dict[str, Any],
    restore: dict[str, Any],
    session_id: str,
    media: Any,
    was_state: str,
    was_progress: Any,
) -> None:
    project_id = change["projectId"]
    code = error_code(result)
    free = _not_free(k, project_id, result)
    if free is not None:
        raise free
    if code not in ("outcome-unknown", "gone", "not-responding"):
        raise _cancelled(change, result)
    if code != "outcome-unknown":
        interrupt(k, [project_id], "3ds Max stopped answering while a Change was written.")
    outcome = outcome_of(k, change, before)
    if outcome is None:
        # Not known until 3ds Max is back: the Change stays applying and is settled then.
        change["state"] = "applying"
        change["applyProgress"] = {"step": 1, "of": 1, "label": WAITING_LABEL}
        mark_sent(k, change, before, restore, media)
        k.sync_tasks(change)
        raise GuardError(
            "max-unavailable",
            f"3ds Max stopped answering while {change['id']} was written, so it is not known yet whether it was. "
            "The Guard compares the scene when 3ds Max is back.",
            {"changeId": change["id"], "unconfirmed": True},
        )
    settle(k, change, outcome, before, restore, media)


def settle(k: GuardKernel, change: dict[str, Any], outcome: str, before: dict[str, Any], restore: dict[str, Any], media: Any) -> None:
    """A write 3ds Max did not confirm, decided by what the targets hold now."""
    project_id = change["projectId"]
    if outcome == "before":
        raise GuardError("max-unavailable", f"3ds Max did not confirm {change['title']}, and the scene shows nothing was written. Nothing changed.")
    if outcome == "after" and not whole_scene(change):
        _written_now(k, change, change["items"], restore, media)
        k.say(
            project_id,
            {"kind": "guard"},
            [{"type": "notice", "tone": "info", "text": f"3ds Max did not confirm {change['id']}, but the scene shows it was written. Change Record {change['recordId']} is written."}],
        )
        return
    _differs(
        k, change, before, media, f"3ds Max did not confirm {change['id']}, and the scene holds neither the values before it nor the ones it writes."
    )


def _differs(
    k: GuardKernel,
    change: dict[str, Any],
    before: dict[str, Any],
    media: Any,
    why: str,
    differing: list[dict[str, str]] | None = None,
) -> None:
    """A write the scene shows only part of, or something else: the Change waits for Keep with an after-check that
    says the scene differs, and the Recovery Point is offered (it has no Change Record)."""
    project_id = change["projectId"]
    if differing is None:
        now = target_state(k, change)
        differing = _differing_targets(change, before, now) if not whole_scene(change) else []
        if whole_scene(change) and now is not None:
            current = scene_prints(k, project_id)
            differing = locked_differing(k, project_id, before.get("locked") or {}, current) if current is not None else []
    count = len(k.objects(project_id))
    locked_now = [d for d in differing if d["objectId"] in k.state["lockedObjects"].get(project_id, {})]
    change["afterCheck"] = {
        "ranAt": k.now(),
        "objectsBefore": count,
        "objectsAfter": count,
        "materialAssignmentsChanged": 0,
        "lockedSet": "differs" if locked_now else "unchanged",
        "differing": differing,
        "declared": "not-declared",
        "outsideDeclared": [],
        "action": "recovery-point-offered",
    }
    change["state"] = "awaiting-verdict"
    change["applyProgress"] = None
    change["afterMedia"] = media
    change["reversible"] = False
    change["notReversibleReason"] = _not_reversible_text(k, change, why)
    k.mark(change["id"])
    k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": change["notReversibleReason"]}])


def _pending(k: GuardKernel) -> dict[str, Any]:
    return k.area(UNCONFIRMED, dict)


def _notice(k: GuardKernel, change: dict[str, Any], tone: str, text: str) -> None:
    k.say(change["projectId"], {"kind": "guard"}, [{"type": "notice", "tone": tone, "text": text}])


def _history(k: GuardKernel, change: dict[str, Any], kind: str, summary: str) -> None:
    k.store.append_history(
        {
            "projectId": change["projectId"],
            "kind": kind,
            "summary": summary,
            "person": k.person()["name"],
            "role": change["role"],
            "level": "change",
            "changeId": change["id"],
        }
    )


def _back_to_approval(k: GuardKernel, change: dict[str, Any], reason: str) -> None:
    """A write that did not happen: the Change waits for a decision again, the Recovery Point its approval took is
    removed, and History says it was not applied and why."""
    from .recovery import drop_point
    from .rules import put_back_text

    if change.get("recoveryPointId"):
        drop_point(k, change["recoveryPointId"])
        change["recoveryPointId"] = None
    change["state"] = "awaiting-approval"
    change["applyProgress"] = None
    change["approvalVia"] = None
    change["decidedBy"] = None
    change["decidedAt"] = None
    _history(k, change, "refusal", put_back_text(change["id"], reason))


def resolve_unconfirmed(k: GuardKernel, project_id: str | None = None) -> None:
    """Settles every Change whose write 3ds Max never confirmed, once 3ds Max answers for its Project again, and every
    Change a Guard that stopped left `applying` (`settle_left_applying`). This process's own writes are not touched."""
    pending = _pending(k)
    if not pending:
        return
    from .decisions import notify_safely

    live = _live(k)
    for change_id in list(pending):
        if change_id in live:
            continue
        change = next((c for c in k.state["changes"] if c["id"] == change_id), None)
        entry = pending.get(change_id)
        if entry is None:
            # Settled meanwhile (a read above let the lock go).
            continue
        if change is None or change["state"] != "applying":
            pending.pop(change_id, None)
            continue
        if project_id is not None and change["projectId"] != project_id:
            continue
        sent = bool(entry.get("sent")) or "before" in entry
        if sent and k.max_problem(change["projectId"]) is not None:
            continue
        pending.pop(change_id, None)
        if not sent:
            _not_sent(k, change, entry)
        elif not (_settle_reverse(k, change, entry) if entry.get("reverse") else _settle_write(k, change, entry)):
            # 3ds Max did not answer the read: it stays waiting.
            pending[change_id] = entry
            continue
        if change_id in k.state["taskChange"].values():
            k.sync_tasks(change)
        else:
            # A Standing Approval's Change a stopped Guard left before its Task was made.
            k.add_task_for(change)
        k.store.emit(["changes", "conversation", "history", "tasks", "scene"], change["projectId"])
        notify_safely(k, change)


def _not_sent(k: GuardKernel, change: dict[str, Any], entry: dict[str, Any]) -> None:
    """Claimed, and the Guard stopped before anything was sent to 3ds Max: nothing was written."""
    if entry.get("reverse"):
        _restore_state(change, entry.get("wasState") or "awaiting-verdict", None)
        _notice(k, change, "info", f"The Guard stopped before {change['id']} was reversed. Nothing was sent to 3ds Max, so {change['id']} is as it was.")
        return
    _back_to_approval(k, change, "The Guard stopped before it was written. Nothing was sent to 3ds Max.")
    _notice(k, change, "info", f"The Guard stopped before {change['id']} was written. Nothing was sent to 3ds Max, so it waits for a decision again.")


def _settle_write(k: GuardKernel, change: dict[str, Any], entry: dict[str, Any]) -> bool:
    """A write whose answer never came, decided by what the targets hold now. False when 3ds Max does not answer."""
    before = entry.get("before")
    if before is None:
        # Sent with no read the Guard kept (a Free Script reads the scene itself): what it did is not known, so the
        # Locked Set is compared with its fingerprints and the Recovery Point is offered.
        from .recovery import compare_locked_set

        why = f"The Guard stopped while {change['id']} was being written, so it is not known what it did."
        _differs(k, change, {}, entry.get("media"), why, compare_locked_set(k, change["projectId"]))
    else:
        outcome = outcome_of(k, change, before)
        if outcome is None:
            return False
        try:
            settle(k, change, outcome, before, entry.get("restore") or {}, entry.get("media"))
        except GuardError as error:
            _back_to_approval(k, change, error.message)
            if entry.get("stopped"):
                _notice(
                    k, change, "info",
                    f"The Guard stopped while {change['id']} was being written. The scene shows nothing was written, so it waits for a decision again.",
                )
            return True
    if change.get("strictest"):
        from .recovery import prune_points

        prune_points(k, change["projectId"])
    if change.get("recordId"):
        _history(k, change, "change-record", f"Change Record {change['recordId']} written: {change['title']}.")
    return True


def _settle_reverse(k: GuardKernel, change: dict[str, Any], entry: dict[str, Any]) -> bool:
    """A Reverse the Guard stopped during, decided by what the record's targets hold now: nothing reversed (as it
    was), all of it (reversed), or part of it (as it was, with what differs said and the Recovery Point offered).
    False when 3ds Max does not answer."""
    was = entry.get("wasState") or "awaiting-verdict"
    record = next((r for r in k.state["records"] if r["changeId"] == change["id"]), None)
    if record is None:
        _restore_state(change, was, None)
        return True
    now = back_state(k, change, record)
    if now is None:
        return False
    before = entry.get("before")
    if before is not None and same_state(now, before):
        _restore_state(change, was, None)
        _notice(k, change, "info", f"The Guard stopped while {change['id']} was being reversed. The scene shows nothing was reversed, so {change['id']} is as it was.")
    elif _reversed_in(change, record, now):
        change["state"] = "reversed"
        change["applyProgress"] = None
        change["reversedVia"] = "change-record"
        change["verdictAt"] = k.now()
        _history(k, change, "reversed", f"Reversed {change['id']}: {change['title']}.")
        _notice(k, change, "info", f"The Guard stopped while {change['id']} was being reversed. The scene shows it was reversed.")
        k.say(
            change["projectId"],
            {"kind": "guard"},
            [{"type": "outcome", "changeId": change["id"], "verdict": "reversed", "text": f"Reversed. The previous values are back in {change['sceneFileName']}."}],
        )
    else:
        _restore_state(change, was, None)
        every = list(dict.fromkeys(str(i["objectName"]) for i in record["items"]))
        names = (_differing_names(before, now, record["items"]) if before is not None else []) or every
        many = len(names) > 1
        text = (
            f"The Guard stopped while {change['id']} was being reversed, and the scene shows only part of it: "
            f"{_listed(names)} {'are' if many else 'is'} not as before the Reverse. "
            f"Look at the scene, then Reverse {change['id']} again or {_point_text(k, change)}."
        )
        _history(k, change, "refusal", text)
        _notice(k, change, "warning", text)
    return True


def settle_left_applying(k: GuardKernel) -> None:
    """At load. A Change found `applying` that no write of this process holds was left by a Guard that stopped. It is
    settled now, as a write 3ds Max never confirmed: nothing sent, or the targets as before, puts it back; as written,
    it waits for Keep or Reverse; anything else waits for Keep with the Recovery Point offered. A Reverse is settled
    the same way against its record. When 3ds Max cannot be read now the Change stays `applying`, the person is told,
    and it is settled when 3ds Max answers (the next decision, Recovery Point or session start)."""
    live = _live(k)
    left = [c for c in k.state["changes"] if c["state"] == "applying" and c["id"] not in live]
    if not left:
        return
    pending = _pending(k)
    for change in left:
        # No entry: it stopped before anything was claimed for its write (an older Guard's step wait).
        pending.setdefault(change["id"], {"wasState": "awaiting-approval"})["stopped"] = True
    resolve_unconfirmed(k)
    for change in left:
        if change["state"] != "applying":
            continue
        what = "reversed" if (pending.get(change["id"]) or {}).get("reverse") else "written"
        change["applyProgress"] = {"step": 1, "of": 1, "label": f"Waiting for 3ds Max to say whether it was {what}"}
        if change["id"] in k.state["taskChange"].values():
            k.sync_tasks(change)
        else:
            k.add_task_for(change)
        _notice(
            k, change, "warning",
            f"The Guard stopped while {change['id']} was being {what}, and 3ds Max does not answer now, so it is not known "
            "whether it was. The Guard compares the scene when 3ds Max is back.",
        )


__all__ = [
    "after_media",
    "apply_change",
    "back_calls",
    "back_state",
    "claim",
    "claimed",
    "ensure_material",
    "gone_reason",
    "mark_sent",
    "missing_targets",
    "outcome_of",
    "recheck",
    "release",
    "resolve_unconfirmed",
    "same_state",
    "same_value",
    "settle",
    "settle_left_applying",
    "target_state",
    "value_of",
    "whole_scene",
    "write_back",
]
