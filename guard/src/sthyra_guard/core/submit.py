"""The rules of tools.submit: a port of app/src/guard/sample/core/submit.ts and the `tools.*` of sample/index.ts.

What a request is comes from the Guard's own tables (the Typed Action table, the Hub's Extension data, the scene and
the Connectors), never from what the request says about itself (P1). The request entry is written before any check
that can fail. The order of the checks, the ids they take, the error codes and the sentences are the sample's.

What real infrastructure changes:
- The objects a request names are read from 3ds Max now (`object.details`, through the Max link), with the Locked
  Set marks of locked-set.json. A Change's items take their before values from that read.
- A Look calls its C4 action and turns the answer into rows; `viewport.grab` and `region.render` write a picture in
  the Guard's media folder (`config.media_dir`), answer a `Picture` row with its file name, and keep its path in
  `k.pictures` for the MCP picture rule. The Guard names the file: no path ever comes from the request.
- An Add the AI side sends (`tools.submit`) runs in 3ds Max at once, inside one undo group labelled with what it
  makes. An Add an area sends through `k.submit` answers as the sample does; the area then makes its objects with
  `k.add_objects`, which writes them into the scene (`world/scene_wiring.py` with the stand-in).
- The AI's values are read against the Guard's property list (`scene_values.py`): a value that cannot be read is
  refused `unknown-property`, and the Change records the value as 3ds Max will show it.
- A Max link error is a refusal with the sentences of architecture 4.8; `gone` and `outcome-unknown` also mark the
  session interrupted (`max_area.interrupt`). `outcome-unknown` and `failed` are GuardErrors, with a History entry:
  the request may have done something, so the Guard does not say it did nothing.
- `picture.generate` from the AI side takes its price from the Connector's price list in the Guard's tables (see
  quotes.py); an area's paid step (`k.quote`) brings the price from its own table, as in the sample.
- Applying under a Standing Approval is core/apply.py's. When 3ds Max goes away mid-write the Change stays
  `applying` until 3ds Max is back (core/apply.py settles it then), so nothing is put back and History waits too.
  The write claims the Change (`applying`) before the kernel lock is first let go, so a Reject or an Approve meanwhile
  is refused; a write a re-check no longer allows that undo did not take back stands, and is not put back.
- An AI `scene.save-as-version` refuses a file name already on disk beside the open scene: it never writes over a
  file (the person's save numbers past taken names, areas/scene_versions.py).
"""

from __future__ import annotations

import re
import secrets
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable

from ..errors import GuardError
from ..registry import LOAD_ORDER, on_load, rpc
from ..storage import safe_name
from .max_area import call_max, error_code, interrupt, not_free_reason, read_selection
from .quotes import ai_picture_amount, install_quote
from .rules import (
    FREE_SCRIPT_NOT_REVERSIBLE,
    INVALID_AMOUNT_REASON,
    PICTURE_CONNECTORS,
    PROPERTY_KINDS,
    RENDER_SETTINGS_OBJECTS_REASON,
    SET_ASIDE_LAYER,
    ai_side_copy,
    canonical_property,
    cap_reason,
    change_activity_text,
    change_title,
    classify,
    connector_unavailable_reason,
    connector_usable,
    exceeds_cap,
    is_known_role,
    is_valid_amount,
    locked_set_reason,
    locked_write_block,
    nda_reason,
    needs_scene,
    no_scene_reason,
    not_picture_connector_reason,
    not_render_setting_reason,
    project_archived_reason,
    property_for,
    property_kind,
    put_back_text,
    quote_warning,
    request_shape_problem,
    scope_property,
    standing_approval_covers,
    standing_approval_eligibility,
    strictest_kind,
    unknown_connector_reason,
    unknown_object_reason,
    unknown_property_reason,
    unknown_role_reason,
    unpriced_command_reason,
    writes_named_property,
)
from .scene_values import ValueProblem, add_values, asset_layer, change_values, fmt_num, look_values
from .text import CHANGE_KIND_LABELS, ROLE_LABELS, format_bytes, format_count, format_usd, js_string, js_trim, js_truthy

if TYPE_CHECKING:
    from ..kernel import GuardKernel

ACTION_TEXT: dict[str, str] = {
    "scene.summary": "summarise the scene",
    "objects.list": "list the objects",
    "selection.read": "read the selection",
    "object.details": "read an object's details",
    "material.details": "read a material's details",
    "cameras.list": "list the cameras",
    "lights.list": "list the lights",
    "render-settings.read": "read the render settings",
    "scene.dependencies": "list the files the scene depends on",
    "viewport.grab": "grab the viewport",
    "region.render": "render a region",
    "files.list": "list the Project files",
    "spend.summary": "summarise this month's spend",
    "material.create": "create a material",
    "light.create": "create a light",
    "camera.create": "create a camera",
    "object.create": "create an object",
    "asset.merge": "merge an asset onto a Sthyra layer",
    "layer.create": "create a layer",
    "scene.save-as-version": "save the scene as a new version",
    "picture.generate": "make a picture",
}

# The Looks that make a picture, and how the Guard names the file each one writes.
PICTURE_LOOKS: dict[str, str] = {"viewport.grab": "viewport-grab", "region.render": "region-render"}
# Where an area that resolves Library assets leaves its resolver: (k, project_id, values) -> file path or None.
ASSET_PATHS = "library.asset_path"
# Fixed sentences for what 3ds Max answers. Max's own messages are not passed on: they may repeat request values.
BAD_VALUES_REASON = "3ds Max did not take the values of this request, so nothing was made or changed."
OBJECTS_SHOWN = 100

__all__ = [
    "ACTION_TEXT",
    "ASSET_PATHS",
    "install",
    "region_media",
    "scope_of_approval",
    "scope_of_change",
    "submit",
]


def action_text(action: str) -> str:
    """The plain words for a Typed Action, by the Guard's own table only."""
    return ACTION_TEXT.get(action, action)


def scope_of_change(change: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": change["kind"],
        "requestKind": change["requestKind"],
        "action": change["action"],
        "property": scope_property(change["items"]),
        "objectIds": change["group"]["objectIds"],
    }


def scope_of_approval(approval: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": approval["kind"],
        "requestKind": approval["requestKind"],
        "action": approval["action"],
        "property": approval["property"],
        "objectIds": approval["group"]["objectIds"],
    }


def _media(file: str, alt: str) -> dict[str, str]:
    return {"src": f"sample-media/{file}", "alt": alt}


def region_media(project_id: str, object_ids: list[str], material: Any) -> dict[str, str] | None:
    """`regionMedia` of sample/core/apply.ts: the before and after pictures the sample has for two walls."""
    if not isinstance(material, str) or not material or not object_ids:
        return None
    wall = ("obj-vz-2041", "obj-vz-2042", "obj-vz-2043")
    soffit = ("obj-al-1101", "obj-al-1102")
    if project_id == "veranza" and all(i in wall for i in object_ids):
        if material.startswith("Terracotta"):
            return _media("ba-before.jpg", "West facade in ribbed terracotta, region render")
        if material == "Travertine_Veranza_01":
            return _media("ba-after.jpg", "West facade in travertine, region render")
    if project_id == "alder" and all(i in soffit for i in object_ids):
        if material == "Timber_Dark_Stain":
            return _media("ba2-before.jpg", "Courtyard soffit in dark stain, region render")
        if material == "Oak_Slat_Natural":
            return _media("ba2-after.jpg", "Courtyard soffit in natural oak, region render")
    return None


# ---------------------------------------------------------------- reading a request
def _values(request: dict[str, Any]) -> dict[str, str] | None:
    values = request.get("values")
    return values if isinstance(values, dict) else None


def _value(request: dict[str, Any], name: str) -> Any:
    """`request.values?.[name]`: None when absent."""
    values = _values(request)
    return values.get(name) if values is not None else None


def _is_property_set(request: dict[str, Any]) -> bool:
    return request["requestKind"] == "typed-action" and request["action"] == "property.set"


def _named_property(request: dict[str, Any], action_kind: str | None) -> str | None:
    """The property a request writes when it names one: `property.set`, and any action whose kind writes the property
    in `values.property`. None when the property written is fixed by the kind."""
    if not _is_property_set(request) and not writes_named_property(action_kind):
        return None
    given = _value(request, "property")
    return canonical_property(given) if isinstance(given, str) and js_trim(given) else None


def _title_for(request: dict[str, Any], kind: str, object_names: list[str], property: str | None) -> Any:
    """A plain title for a request's Change. A request that names its property is titled by that property."""
    values = _values(request)
    if property is None:
        return change_title(kind, object_names, values)
    if kind == "assign-material":
        value = _value(request, "value")
        return change_title(kind, object_names, {**(values or {}), "material": value if value is not None else "a material"})
    return change_title("set-property", object_names, {**(values or {}), "property": property})


def _or(value: Any, fallback: Any) -> Any:
    return fallback if value is None else value


def _after_value(kind: str, request: dict[str, Any]) -> str:
    if kind == "assign-material":
        return _or(_value(request, "material"), "New material")
    if kind == "transform":
        return _or(_value(request, "position"), "Moved")
    if kind == "reshape":
        return _or(_value(request, "shape"), "Reshaped, as a modifier on top")
    if kind == "set-aside":
        return SET_ASIDE_LAYER
    if kind == "relink-paths":
        return _or(_value(request, "path"), "Relinked path")
    if kind == "free-script":
        return "Unknown until it runs"
    return _or(_value(request, "value"), "Changed")


def _script_of(request: dict[str, Any], kind: str) -> dict[str, Any] | None:
    """The script a Free Script request carries. The Guard counts its lines; the request's own count is never used."""
    code = _value(request, "script")
    if kind != "free-script" or not js_truthy(code):
        return None
    purpose = _value(request, "purpose")
    return {
        "language": "python" if _value(request, "language") == "python" else "maxscript",
        "code": code,
        "lineCount": len(code.split("\n")),
        "statedPurpose": purpose if purpose is not None else "",
    }


def _write_of(request: dict[str, Any], kind: str, named: str | None) -> tuple[str, str]:
    """The property a Change writes, and the value it writes: the named property, or the one its kind fixes."""
    if named is not None:
        return named, _or(_value(request, "value"), "Changed")
    if _is_property_set(request):
        return "Value", _or(_value(request, "value"), "Changed")
    return property_for(kind, _values(request)), _after_value(kind, request)


def _build_change(
    k: GuardKernel, request: dict[str, Any], project: dict[str, Any], objects: list[dict[str, Any]], kind: str, named: str | None
) -> dict[str, Any]:
    person = _or(request.get("requestedBy"), None) or k.person()
    property, after = _write_of(request, kind, named)
    given_before = _value(request, "before")
    items = [
        {
            "objectId": o["id"],
            "objectName": o["name"],
            "property": property,
            # A value the scene does not hold (a light's settings) is described by the request, else "Not set".
            "before": o["props"].get(property) if o["props"].get(property) is not None else _or(given_before, "Not set"),
            "after": after,
            "locked": o["locked"],
        }
        for o in objects
    ]
    object_ids = [o["id"] for o in objects]
    group_name = request.get("groupName")
    if group_name is None:
        group_name = objects[0]["name"] if len(objects) == 1 else f"{len(objects)} objects" if objects else "Whole scene"
    current_material = objects[0]["props"].get("Material") if objects else None
    scene = project.get("attachedScene")
    return {
        "id": k.store.next_id("change", "chg"),
        "projectId": project["id"],
        "sceneFileName": scene["fileName"] if scene else "",
        "kind": kind,
        "requestKind": request["requestKind"],
        "action": request["action"],
        "title": _title_for(request, kind, [o["name"] for o in objects], named),
        "requestedBy": person,
        "role": request["role"],
        "group": {"name": group_name, "objectIds": object_ids},
        "items": items,
        "beforeMedia": region_media(project["id"], object_ids, current_material) if kind == "assign-material" else None,
        "afterMedia": None,
        "state": "awaiting-approval",
        "applyProgress": None,
        "approvalVia": None,
        "decidedBy": None,
        "createdAt": k.now(),
        "decidedAt": None,
        "verdictAt": None,
        "recordId": None,
        "reversible": False,
        "notReversibleReason": FREE_SCRIPT_NOT_REVERSIBLE if kind == "free-script" else None,
        "costCents": 0,
        "standingApproval": standing_approval_eligibility(kind, items),
        "script": _script_of(request, kind),
        "strictest": kind == "free-script",
        "recoveryPointId": None,
        "afterCheck": None,
        "reversedVia": None,
    }


def _quote_label(request: dict[str, Any], t: dict[str, Any], describe: str) -> str:
    """The Quote's label: an Extension Command's is the Guard's own; a picture's still comes from the request."""
    if t.get("extension") and t.get("command"):
        description = js_string(t["command"].get("description"))
        return f"{t['extension']['name']}: {re.sub(r'[.]$', '', description)}"
    paid = request.get("paid")
    return paid["label"] if isinstance(paid, dict) and paid.get("label") is not None else describe


# ---------------------------------------------------------------- Looks and Adds, through 3ds Max
class _Refused(Exception):
    """A Look or an Add that 3ds Max (or the values) refused: `submit` turns it into the refusal."""

    def __init__(self, code: str, reason: str) -> None:
        super().__init__(reason)
        self.code = code
        self.reason = reason


class _Context:
    """What a Look or an Add needs to answer, or to be refused and recorded."""

    def __init__(self, k: GuardKernel, request: dict[str, Any], project: dict[str, Any], who: dict[str, Any], describe: str):
        self.k = k
        self.request = request
        self.project = project
        self.who = who
        self.describe = describe

    @property
    def project_id(self) -> str:
        return self.project["id"]

    def call(self, action: str, values: dict[str, Any], *, undo_label: str | None = None, what: str) -> dict[str, Any]:
        """One C4 action on the Project's window; its value, or `_Refused` / GuardError as architecture 4.8 says."""
        result = call_max(self.k, self.project_id, action, values, undo_label=undo_label)
        if result is not None and result.get("ok"):
            value = result.get("value")
            return value if isinstance(value, dict) else {}
        self.max_failed(result, what)
        raise AssertionError("max_failed always raises")

    def max_failed(self, result: dict[str, Any] | None, what: str) -> None:
        k = self.k
        code = error_code(result) or "failed"
        if code == "gone":
            interrupt(k, [self.project_id], "3ds Max closed.")
        free = not_free_reason(k, self.project_id, code)
        if free is not None:
            raise _Refused(free["code"], free["reason"])
        if code == "unknown-object":
            raise _Refused("unknown-object", f"3ds Max does not have what this request names in {self.scene_name()}, so nothing was done.")
        if code == "bad-values":
            raise _Refused("unknown-property", BAD_VALUES_REASON)
        if code == "outcome-unknown":
            interrupt(k, [self.project_id], "3ds Max did not answer.")
            reason = (
                f"3ds Max did not answer, so it is not known whether it finished: {what}. The session is marked "
                "interrupted. Look at the scene in 3ds Max before you ask again."
            )
            self.record(reason)
            raise GuardError("max-unavailable", reason, {"refusalCode": "max-not-responding"})
        reason = f"3ds Max could not {what}. Its undo step was cancelled, so nothing changed."
        self.record(reason)
        raise GuardError("invalid-state", reason)

    def record(self, reason: str) -> None:
        self.k.record_refusal(self.project_id, {"code": "max-not-responding", "reason": reason, "objectNames": []}, self.who, self.describe)

    def scene_name(self) -> str:
        scene = self.project.get("attachedScene")
        return scene["fileName"] if scene else self.project["name"]


def _rows_of(pairs: list[tuple[str, str]]) -> list[dict[str, str]]:
    return [{"label": label, "value": value} for label, value in pairs]


def _picture_rows(ctx: _Context, action: str) -> list[dict[str, str]]:
    """A grab or a region render, written where the Guard says, kept for the MCP picture rule."""
    k = ctx.k
    values = look_values(action, _values(ctx.request))
    folder = k.config.media_dir
    folder.mkdir(parents=True, exist_ok=True)
    file_name = f"{PICTURE_LOOKS[action]}-{safe_name(ctx.project_id)}-{secrets.token_hex(6)}.png"
    path = folder / file_name
    value = ctx.call(action, {**values, "dest": str(path)}, what=action_text(action))
    k.pictures[(ctx.project_id, file_name)] = path
    rows = [("Picture", file_name)]
    if action == "region.render":
        seconds = value.get("seconds")
        if isinstance(seconds, (int, float)) and not isinstance(seconds, bool):
            rows.append(("Render time", f"{fmt_num(seconds)} s"))
        if value.get("timedOut") is True:
            rows.append(("Stopped", "At its time limit"))
    return _rows_of(rows)


def _c4_look_rows(ctx: _Context, action: str) -> list[dict[str, str]]:
    """A Look the sample answered "Done on sample data": its C4 action, and the answer as rows."""
    if action in PICTURE_LOOKS:
        return _picture_rows(ctx, action)
    value = ctx.call(action, look_values(action, _values(ctx.request)), what=action_text(action))
    rows: list[tuple[str, str]] = []
    if action == "objects.list":
        listed = [r for r in value.get("rows") or [] if isinstance(r, dict)]
        rows.append(("Objects", format_count(value.get("total") or 0)))
        rows.extend((js_string(r.get("name")), js_string(r.get("layer"))) for r in listed[:OBJECTS_SHOWN])
    elif action == "material.details":
        rows.append(("Material", js_string(value.get("name"))))
        rows.append(("Class", js_string(value.get("class"))))
        rows.extend((js_string(name), js_string(v)) for name, v in (value.get("values") or {}).items())
        for map_ in value.get("maps") or []:
            missing = " (missing)" if map_.get("missing") else ""
            rows.append((f"Map: {js_string(map_.get('slot'))}", f"{js_string(map_.get('path'))}{missing}"))
    elif action == "cameras.list":
        cameras = value.get("cameras") or []
        rows.extend((js_string(c.get("name")), js_string(c.get("type"))) for c in cameras)
        if not cameras:
            rows.append(("Cameras", "None"))
    elif action == "lights.list":
        lights = value.get("lights") or []
        rows.extend((js_string(x.get("name")), f"{js_string(x.get('type'))}, {'on' if x.get('on') else 'off'}") for x in lights)
        if not lights:
            rows.append(("Lights", "None"))
    elif action == "render-settings.read":
        rows.append(("Renderer", js_string(value.get("renderer"))))
        rows.extend((js_string(name), js_string(v)) for name, v in (value.get("values") or {}).items())
    elif action == "scene.dependencies":
        files = value.get("files") or []
        rows.extend((js_string(f.get("path")), f"{js_string(f.get('kind'))}{', missing' if f.get('missing') else ''}") for f in files)
        if not files:
            rows.append(("Files", "None"))
    else:
        rows.append((action_text(action), "Done"))
    return _rows_of(rows)


def _look_rows(ctx: _Context, level: str, from_ai: bool) -> list[dict[str, str]]:
    k = ctx.k
    request = ctx.request
    project = ctx.project
    action = request["action"]
    if action == "selection.read":
        rows = []
        for name, o in read_selection(k, project["id"]):
            material = o["props"].get("Material") if o is not None else None
            rows.append({"label": name, "value": material if material is not None else "Unknown"})
        return rows
    if action == "object.details":
        rows = []
        for object_id in request.get("objectIds") or []:
            o = k.scene_object(project["id"], object_id)
            position = o["props"].get("Position")
            rows.extend(
                [
                    {"label": o["name"], "value": f"Material {js_string(o['props'].get('Material'))}"},
                    {"label": "Layer", "value": o["layer"]},
                    {"label": "Position", "value": position if position is not None else "Not set"},
                    {"label": "In the Locked Set", "value": "Yes" if o["locked"] else "No"},
                ]
            )
        return rows
    if action == "spend.summary":
        lines = k.state["spendLines"].get(project["id"]) or []
        return [
            *({"label": line["label"], "value": format_usd(line["cents"])} for line in lines),
            {"label": "Total", "value": f"{format_usd(project['spendCents'])} of {format_usd(project['capCents'])}"},
        ]
    if action == "files.list":
        return [
            {"label": e["name"], "value": f"{js_string(e['type']).upper()} · {format_bytes(e['sizeBytes'])}"}
            for e in k.state["explorer"]
            if e["projectId"] == project["id"] and e["section"] == "references"
        ]
    if action == "scene.summary":
        summary = ctx.call("scene.summary", {}, what=action_text(action))
        scene = project.get("attachedScene")
        count = project.get("objectCount")
        if count is None:
            count = summary.get("objectCount")
        renderer = summary.get("renderer") or (scene["renderer"] if scene else None)
        return [
            {"label": "Attached Scene", "value": scene["fileName"] if scene else "None"},
            {"label": "Objects", "value": js_string(count if count is not None else 0)},
            {"label": "Locked Set", "value": f"{js_string(k.locked_count(project['id']))} objects"},
            {"label": "Renderer", "value": renderer if renderer else "None"},
        ]
    if action == "matforge.find-closest":
        # [box] Stage 0 E1: an Extension's Look runs in 3ds Max through the Extension host (T14); these are the
        # sample's rows until it does.
        return [{"label": "Closest material", "value": "Travertine, honed"}, {"label": "Alike", "value": "92%"}]
    if request["requestKind"] == "extension-command":
        # [box] Stage 0 E1: as above, through the Extension host.
        return [{"label": action, "value": "Done on sample data"}]
    if level == "add":
        if from_ai:
            _run_add(ctx)
        name = _value(request, "name")
        return [{"label": "Created", "value": name if name is not None else f"New {action.split('.')[0]}"}]
    return _c4_look_rows(ctx, action)


def _save_as_path(ctx: _Context) -> str:
    """A new version beside the open scene, named by the Guard from the request's name: never a path from it."""
    summary = ctx.call("scene.summary", {}, what=action_text("scene.save-as-version"))
    current = js_string(summary.get("path") or "")
    cut = max(current.rfind("/"), current.rfind("\\"))
    if cut < 0:
        raise _Refused("unknown-property", "3ds Max did not say where the open scene is, so no version was saved.")
    folder, separator = current[:cut], current[cut]
    given = _value(ctx.request, "name") or _value(ctx.request, "fileName")
    base = Path(js_string(summary.get("fileName") or "Scene")).stem
    name = re.sub(r"[^A-Za-z0-9_.-]+", "_", js_trim(given))[:120].strip("._") if isinstance(given, str) else ""
    if not name:
        name = f"{base}_saved"
    if not name.lower().endswith(".max"):
        name = f"{name}.max"
    path = f"{folder}{separator}{name}"
    # A version never writes over a file: a name already on disk beside the open scene is refused.
    if Path(path).exists():
        raise _Refused("unknown-property", f"{name} is already on disk beside the open scene, so no version was saved. Ask again with another name.")
    return path


def _run_add(ctx: _Context) -> None:
    """The AI's Add, in 3ds Max now, in one undo group. Objects it made are recorded as the sample records an Add."""
    k = ctx.k
    request = ctx.request
    action = request["action"]
    values = _values(request) or {}
    try:
        if action == "asset.merge":
            resolve: Callable[..., Any] | None = k.runtime.get(ASSET_PATHS)
            path = resolve(k, ctx.project_id, values) if resolve is not None else None
            if not isinstance(path, (str, Path)) or not str(path):
                raise _Refused("unknown-object", "The Library has no asset by that name, so nothing was merged.")
            c4 = {"path": str(path), "layer": asset_layer(values)}
        elif action == "scene.save-as-version":
            c4 = {"path": _save_as_path(ctx)}
        else:
            c4 = add_values(action, values)
    except ValueProblem as problem:
        raise _Refused("unknown-property", problem.reason) from None
    value = ctx.call(action, c4, undo_label=f"Sthyra: {ctx.describe}", what=action_text(action))
    made = [value["id"]] if isinstance(value.get("id"), str) else [i for i in value.get("ids") or [] if isinstance(i, str)]
    if not made:
        return
    for object_id in made:
        k.record_scene_edit({"projectId": ctx.project_id, "kind": "add", "objectId": object_id})
    if ctx.project.get("objectCount") is not None:
        ctx.project["objectCount"] += len(made)
    window = next((w for w in k.state["maxWindows"] if w.get("attachedToProjectId") == ctx.project_id), None)
    if window is not None:
        window["objectCount"] = window.get("objectCount", 0) + len(made)
    k.store.emit(["scene", "projects"], ctx.project_id)


# ---------------------------------------------------------------- the submit path
def _apply_change() -> Callable[..., Any]:
    # core/apply.py imports from this module, so it is imported when first needed.
    from .apply import apply_change

    return apply_change


def submit(k: GuardKernel, request: dict[str, Any], *, from_ai: bool = False) -> dict[str, Any]:
    """The rules of tools.submit, in the sample's order. `from_ai` is True on the AI side's path (`tools.submit`)."""
    # The shape first, for every caller: the AI side through tools.submit and the Guard's own areas alike.
    shape = request_shape_problem(request)
    if shape:
        k.fail("invalid-input", shape)
    state = k.state
    store = k.store
    project = k.project(request["projectId"])
    person = request.get("requestedBy") or k.person()
    known_role = is_known_role(request["role"])
    role = request["role"] if known_role else None
    classified = classify(request, state["extensions"])
    c = classified["classification"] if classified["ok"] else None
    level = c["level"] if c else None
    requested_ids: list[str] = list(request.get("objectIds") or [])
    # The objects are 3ds Max's, read now; while it cannot be reached, the scene last read stands.
    found = k._objects_by_id(project["id"], requested_ids) if requested_ids else {}
    objects = [found[i] for i in requested_ids if i in found]
    missing = [i for i in requested_ids if i not in found]
    # The kind of a Change is the strictest of its action's kind and the kind of the property it writes.
    action_kind = c["kind"] if c else None
    named = _named_property(request, action_kind)
    named_kind = property_kind(named, objects) if named is not None else None
    if not action_kind:
        kind = None
    elif _is_property_set(request):
        kind = named_kind
    elif named_kind:
        kind = strictest_kind(action_kind, named_kind)
    else:
        kind = action_kind
    names = [found[i]["name"] if i in found else i for i in requested_ids]
    paid_request = request.get("paid")
    if c and c["paid"] and c.get("extension") and c.get("command"):
        describe = _quote_label(request, c, "")
    elif isinstance(paid_request, dict):
        describe = paid_request["label"]
    else:
        describe = js_string(_title_for(request, kind, names, named)) if kind else action_text(request["action"])

    store.append_history(
        {
            "projectId": project["id"],
            "kind": "request",
            "summary": f"{ROLE_LABELS[role] if role else 'A request with no known Role'} asked: {describe}.",
            "person": person["name"],
            "role": role,
            "level": level,
        }
    )
    store.emit(["history"], project["id"])
    who = {"person": person, "role": role, "level": level}

    def refuse(code: str, reason: str, object_names: list[str] | None = None) -> dict[str, Any]:
        refusal = {"code": code, "reason": reason, "objectNames": list(object_names or [])}
        k.record_refusal(project["id"], refusal, who, describe)
        return {"status": "refused", "refusal": refusal}

    # 0. Only the ten Roles on the Guard's own list may ask
    if not known_role:
        return refuse("unknown-action", unknown_role_reason(request["role"]))

    # 0b. Nothing is asked of an archived Project
    if project.get("archived"):
        return refuse("project-archived", project_archived_reason(project["name"]))

    # 1. Only what the Guard's tables know: a Typed Action on its list, an Extension Command in the Hub, switched on
    if not classified["ok"]:
        return refuse(classified["code"], classified["reason"])
    t = classified["classification"]

    # 2. No Attached Scene
    if needs_scene(request) and not project.get("attachedScene"):
        return refuse("no-attached-scene", no_scene_reason(project["name"]))

    # 2b. 3ds Max must be free for anything that touches the scene: Sthyra OS waits and never interrupts it
    if needs_scene(request):
        problem = k.max_problem(project["id"])
        if problem:
            return refuse(problem["code"], problem["reason"])

    # 3. Only objects in the scene
    if missing:
        scene = project.get("attachedScene")
        return refuse("unknown-object", unknown_object_reason(missing, scene["fileName"] if scene else project["name"]), missing)

    # 4. A paid step needs a positive whole amount; every Connector it uses must be one the Hub knows.
    #    An Extension Command's amount and Connector are its own, from the Hub; the request's are ignored.
    amount_cents: Any = 0
    if t["paid"]:
        if t["command"]:
            if not is_valid_amount(t["priceCents"]):
                return refuse("invalid-amount", unpriced_command_reason(request["action"]))
            amount_cents = t["priceCents"]
        else:
            amount = paid_request.get("amountCents") if isinstance(paid_request, dict) else t["priceCents"]
            if from_ai:
                connector_id = t["connectorId"] or (paid_request.get("connectorId") if isinstance(paid_request, dict) else None)
                amount = ai_picture_amount(k, connector_id, amount)
            if not is_valid_amount(amount):
                return refuse("invalid-amount", INVALID_AMOUNT_REASON)
            amount_cents = amount
    used: list[Any] = []
    if t["command"]:
        if js_truthy(t["paid"]) or js_truthy(t["connectorId"]):
            used.append(t["connectorId"])
    elif js_truthy(t["paid"]) or js_truthy(t["connectorId"]):
        given = paid_request.get("connectorId") if isinstance(paid_request, dict) else None
        used.append(_or(t["connectorId"], given))
    sends = request.get("sendsPicture")
    if js_truthy(sends):
        used.append(sends.get("connectorId"))
    connectors: list[dict[str, Any]] = []
    for connector_id in used:
        connector = next((x for x in state["connectors"] if x["id"] == connector_id), None) if js_truthy(connector_id) else None
        if connector is None:
            return refuse("unknown-connector", unknown_connector_reason(connector_id))
        connectors.append(connector)

    # 4b. A picture or film is made only through a Connector that makes them
    if t["sendsPicture"] and connectors and connectors[0]["id"] not in PICTURE_CONNECTORS:
        return refuse("unknown-connector", not_picture_connector_reason(connectors[0]["name"]))
    sends_picture = js_truthy(sends) or bool(t["sendsPicture"])

    # 5. Nothing leaves an NDA Project: no picture, and no Connector that is unavailable on NDA
    if project.get("setting") == "nda":
        blocked = next((x for x in connectors if not js_truthy(x.get("availableOnNda"))), None)
        if blocked is None and sends_picture and connectors:
            blocked = connectors[-1]
        if blocked is not None:
            return refuse("nda", nda_reason(project["name"], blocked["name"]))

    # 5b. Nothing goes through a Connector that is not ready or signed in
    unavailable = next((x for x in connectors if not connector_usable(x)), None)
    if unavailable is not None:
        return refuse("connector-unavailable", connector_unavailable_reason(unavailable))

    # 6. A paid step is always quoted, or refused at the cap
    if t["paid"]:
        connector = connectors[0]
        if exceeds_cap(project["spendCents"], amount_cents, project["capCents"]):
            return refuse("cap-exceeded", cap_reason(amount_cents, project["name"], project["spendCents"], project["capCents"]))
        label = _quote_label(request, t, describe)
        quote = {
            "id": store.next_id("quote", "q"),
            "projectId": project["id"],
            "label": label,
            "connectorId": connector["id"],
            "connectorName": connector["name"],
            "role": request["role"],
            "amountCents": amount_cents,
            "spendAfterCents": project["spendCents"] + amount_cents,
            "capCents": project["capCents"],
            "warning": quote_warning(project["spendCents"], amount_cents, project["capCents"]),
            "state": "awaiting",
            "createdAt": k.now(),
            "decidedAt": None,
            "decidedBy": None,
        }
        state["quotes"].append(quote)
        if sends_picture:
            k.quote_sends_picture[quote["id"]] = True
        if t["command"]:
            k.quote_action[quote["id"]] = request["action"]
        store.append_history(
            {
                "projectId": project["id"],
                "kind": "quote",
                "summary": f"Quote {quote['id']}: {label}, {format_usd(amount_cents)} through {quote['connectorName']}.",
                "person": person["name"],
                "role": request["role"],
                "level": level,
            }
        )
        store.emit(["conversation", "history"], project["id"])
        k.notify_quote(quote)
        return {"status": "quoted", "quoteId": quote["id"], "warning": quote["warning"]}

    # 7. Look and Add run at once
    if t["level"] != "change":
        try:
            rows = _look_rows(_Context(k, request, project, who, describe), t["level"], from_ai)
        except _Refused as refused:
            return refuse(refused.code, refused.reason)
        except ValueProblem as problem:
            return refuse("unknown-property", problem.reason)
        return {"status": "done", "level": t["level"], "rows": rows}

    # 8. A Change writes only a property the Guard can classify. Render settings belong to the scene, not to objects.
    if not kind:
        return refuse("unknown-property", unknown_property_reason(named if named is not None else _value(request, "property"), names))
    if action_kind == "render-settings":
        if requested_ids:
            return refuse("unknown-property", RENDER_SETTINGS_OBJECTS_REASON, names)
        if named is not None and named in PROPERTY_KINDS:
            return refuse("unknown-property", not_render_setting_reason(named))

    # 9. The Locked Set refuses shape, position and removal: for the kind as classified, and for every item that
    #    writes a fingerprinted property or the layer of a locked object, whatever kind the Change claims
    written = _write_of(request, kind, named)[0]
    locked = locked_write_block(kind, [{"name": o["name"], "locked": o["locked"], "property": written} for o in objects])
    if locked:
        return refuse("locked-set", locked_set_reason(locked), locked)

    # 9b. Every value the Guard reads is one 3ds Max can take, written as 3ds Max will show it (P1)
    try:
        values = change_values(action_kind, named, _values(request))
    except ValueProblem as problem:
        return refuse("unknown-property", problem.reason, names)
    if values is not None:
        request = {**request, "values": values}

    change = _build_change(k, request, project, objects, kind, named)

    # 10. Covered by a Standing Approval in this session: same kind, request kind, action and property, every
    #     target in its group, the new Change eligible on live state, and the session active (not interrupted)
    session = k.session(project["id"])
    standing = None
    if session["state"] == "active":
        standing = next(
            (
                sa
                for sa in session["standingApprovals"]
                if sa.get("sessionId") == session["id"] and standing_approval_covers(scope_of_approval(sa), scope_of_change(change))
            ),
            None,
        )
    apply_change = _apply_change() if standing is not None and change["standingApproval"]["eligible"] else None
    state["changes"].append(change)

    if standing is not None and apply_change is not None:
        change["approvalVia"] = "standing-approval"
        change["decidedBy"] = standing["grantedBy"]
        change["decidedAt"] = k.now()
        # The write is one step. If it fails, nothing stays written, the Change waits for a person, History says so,
        # and the caller is told exactly that: a Change exists and was not applied. apply_change claims the Change
        # (`applying`) before the lock is first let go, so a Reject or an Approve meanwhile meets a refusal.
        try:
            apply_change(k, change)
        except Exception as error:
            details = error.details if isinstance(error, GuardError) and isinstance(error.details, dict) else {}
            if details.get("unconfirmed") and change["state"] == "applying":
                # 3ds Max went away mid-write: whether it was written is settled when it is back (core/apply.py). The
                # Change is not put back and History says nothing until then.
                k.add_task_for(change)
                k.touch(project["id"], change_activity_text(change))
                store.emit(["changes", "conversation", "tasks", "history", "session", "max"], project["id"])
                k.notify_change(change)
                raise
            if details.get("written") and change["state"] == "awaiting-verdict":
                # A re-check failed after the write and undo did not take it back: it was applied under the Standing
                # Approval and stands, so it is not put back. The error says what to do.
                granted = standing["grantedBy"]["name"]
                store.append_history(
                    {
                        "projectId": project["id"],
                        "kind": "approval",
                        "summary": f"Applied {change['id']} under the Standing Approval for {CHANGE_KIND_LABELS[kind]} on "
                        f"{standing['group']['name']}: {js_string(change['title'])}.",
                        "person": granted,
                        "role": change["role"],
                        "level": "change",
                        "changeId": change["id"],
                    }
                )
                if change.get("recordId"):
                    store.append_history(
                        {
                            "projectId": project["id"],
                            "kind": "change-record",
                            "summary": f"Change Record {js_string(change['recordId'])} written: {js_string(change['title'])}.",
                            "person": granted,
                            "role": change["role"],
                            "level": "change",
                            "changeId": change["id"],
                        }
                    )
                k.add_task_for(change)
                k.touch(project["id"], change_activity_text(change))
                store.emit(["changes", "conversation", "history", "tasks", "scene"], project["id"])
                k.notify_change(change)
                raise
            if change["state"] != "awaiting-approval":
                # Decided on while it was written, which the claim does not allow: that decision stands.
                raise
            reason = error.message if isinstance(error, GuardError) else "The Change could not be written, so nothing was changed."
            change["approvalVia"] = None
            change["decidedBy"] = None
            change["decidedAt"] = None
            store.append_history(
                {
                    "projectId": project["id"],
                    "kind": "refusal",
                    "summary": put_back_text(change["id"], reason),
                    "person": person["name"],
                    "role": change["role"],
                    "level": "change",
                    "changeId": change["id"],
                }
            )
            k.add_task_for(change)
            k.touch(project["id"], change_activity_text(change))
            store.emit(["changes", "conversation", "history", "tasks"], project["id"])
            k.notify_change(change)
            code = error.code if isinstance(error, GuardError) else "invalid-state"
            raise GuardError(code, put_back_text(change["id"], reason), {"changeId": change["id"]}) from None
        granted = standing["grantedBy"]["name"]
        store.append_history(
            {
                "projectId": project["id"],
                "kind": "approval",
                "summary": f"Applied {change['id']} under the Standing Approval for {CHANGE_KIND_LABELS[kind]} on "
                f"{standing['group']['name']}: {js_string(change['title'])}.",
                "person": granted,
                "role": change["role"],
                "level": "change",
                "changeId": change["id"],
            }
        )
        store.append_history(
            {
                "projectId": project["id"],
                "kind": "change-record",
                "summary": f"Change Record {js_string(change['recordId'])} written: {js_string(change['title'])}.",
                "person": granted,
                "role": change["role"],
                "level": "change",
                "changeId": change["id"],
            }
        )
        k.add_task_for(change)
        k.touch(project["id"], change_activity_text(change))
        store.emit(["changes", "conversation", "history", "tasks", "scene"], project["id"])
        k.notify_change(change)
        return {"status": "applied-under-standing-approval", "changeId": change["id"]}

    # 11. Wait for a person
    k.add_task_for(change)
    k.touch(project["id"], change_activity_text(change))
    store.emit(["changes", "conversation", "tasks"], project["id"])
    k.notify_change(change)
    return {"status": "awaiting-decision", "changeId": change["id"]}


# ---------------------------------------------------------------- tools.*
UNREADABLE = "The Guard could not read this request: it is not a request. Nothing was made."
UNFINISHED = "The Guard could not finish this request. Look at Changes and History for what it made."


@rpc("tools.submit")
def tools_submit(k: GuardKernel, request: Any = None) -> Any:
    # The shape is checked first, then the AI side's request is read from a fresh copy that does not say who asked
    # or what the approval card says: the person is this Seat's, and the title is the Guard's own.
    try:
        problem = request_shape_problem(request)
        if problem:
            raise GuardError("invalid-input", problem)
        copy = ai_side_copy(request)
    except GuardError:
        raise
    except Exception:
        raise GuardError("invalid-input", UNREADABLE) from None
    # Only a GuardError leaves the Guard. Anything else is not said to have done nothing: it may have.
    try:
        return k.reply(lambda: submit(k, copy, from_ai=True))
    except GuardError:
        raise
    except Exception:
        raise GuardError("invalid-state", UNFINISHED) from None


@rpc("tools.checkDecision")
def tools_check_decision(k: GuardKernel, change_id: Any = None) -> Any:
    def run() -> Any:
        change = k.change(change_id)
        return {"changeId": change["id"], "state": change["state"]}

    return k.reply(run)


@on_load(LOAD_ORDER["submit"])
def install(k: GuardKernel) -> None:
    """`installSubmit`: the submit and quote hooks of this Guard."""
    k.install_submit(lambda kernel, request: submit(kernel, request))
    install_quote(k, submit)
