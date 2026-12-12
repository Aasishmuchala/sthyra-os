"""Scene health, on member `scene`: a port of app/src/guard/sample/areas/sceneHealth.ts.

Checks of the Attached Scene, fixes one at a time, the files the scene depends on, and drawing revisions. A check is
a Look: it reads the scene and changes nothing. A fix is a request sent through `k.submit`, so the Locked Set,
Extension and 3ds Max rules apply unchanged; the finding then follows its Change. Drawings never change the scene.

What real infrastructure changes:
- A check reads the Attached Scene through the Max link, with Looks, so it works on any scene the stand-in or 3ds
  Max holds: missing files from `scene.dependencies`, units and input gamma from `scene.summary`, names and layers from
  `objects.list` (`k.objects`) against the studio standards, the render settings (`render-settings.read`), the lights
  (`lights.list`) and the cameras (`cameras.list`) for the pre-render check. A Look 3ds Max refuses refuses the check
  with the sentences of architecture 4.8; with no Max link at all, what it would have read is read as nothing.
- The output folder is wrong when its last folder names another version than the Attached Scene's file (`v13` beside
  `_v14.max`); the fix points it at the folder of the scene's version. As in the sample, a render setting a fix
  applied stays fixed until its Change is reversed, whatever the scene reads.
- What the sample knew of its own world and kept in this code (the output folder, the render elements, Veranza's
  switched-off light, the files each scene depends on, millimetres and an output gamma of 1.0) is put into the
  stand-in's scenes once, when a world is written (`seed_world_scenes`), so the checks read it from the scene.
- The files a scene depends on are this area's records (the world's, with their display paths, and whatever a
  relink did to them), followed by any file `scene.dependencies` reports that no record covers. A record's state
  follows its relink Changes, as in the sample.
- Veranza's heavy objects, its glass and its site barriers are the sample's own findings, by name: a Row (C4) has no
  face counts and no camera visibility, so they cannot be found in any scene from the Looks there are.

Departures:
- The seeded health check (chk-0001) comes from the world (C5); it is not made again when a Guard is loaded.
- The standards check reads every standard it knows from the scene: std-02 (camera names), std-04 (lights on LIGHTS)
  and std-05 (units) are checked too; std-01 and std-03 find the objects that break them, so the sample's four
  default-named objects and its site plan, which are not in the world's scene, are not found.
- A relink fix whose file the scene no longer depends on, and a note that is not text, are refused with a Guard error
  (the sample stops with a TypeError).
"""

from __future__ import annotations

import hashlib
import re
from typing import TYPE_CHECKING, Any, Callable

from ..errors import GuardError
from ..registry import LOAD_ORDER, on_load, rpc
from ..core.max_area import call_max, error_code, interrupt, not_free_reason
from ..core.rules import SET_ASIDE_LAYER
from ..core.text import js_string, js_trim

if TYPE_CHECKING:
    from ..kernel import GuardKernel

AREA = "sceneHealth"
KINDS = ("health", "pre-render", "standards")
KIND_TEXT = {
    "health": "the scene health check",
    "pre-render": "the pre-render check",
    "standards": "the studio standards check",
}
DIFFERENCE_STATES = ("open", "noted", "handled")
PROXY_SHAPE = "V-Ray proxy of one source mesh"
DEPENDENCY_TYPES = ("texture", "proxy", "linked-scene", "hdri", "ies", "other")

# The Render tab's tables (sample/data/renderExtra.ts): memory one camera needs at the Project's base size, in GB,
# and the sizes its cameras render at. The check, the submit sheet and the Pool agree on them.
CAMERA_MEMORY: dict[str, dict[str, int]] = {
    "veranza": {"C01": 96, "C02": 96, "C03": 110, "C04": 120, "C05": 48, "C06": 96, "C07": 160, "C08": 96, "C09": 140, "C10": 96},
    "alder": {"C01": 72, "C02": 72, "C03": 72},
    "birchfield": {"C01": 64, "C02": 64, "C03": 64},
}
MEMORY_ESTIMATES: dict[str, int] = {pid: max(memory.values()) for pid, memory in CAMERA_MEMORY.items()}
RESOLUTIONS: dict[str, list[str]] = {
    "veranza": ["5120 × 2880", "6000 × 3375", "3840 × 2160"],
    "alder": ["4096 × 2304", "5120 × 2880", "3840 × 2160"],
    "birchfield": ["4096 × 2304", "5120 × 2880", "3840 × 2160"],
}
DEFAULT_RESOLUTIONS = ["5120 × 2880", "3840 × 2160"]

# What the sample's world says of its scenes, put into the stand-in's scenes when a world is written.
VZ = "P:\\Projects\\2026\\Trifecta Veranza"
WORLD_UNITS = "Millimeters"
WORLD_RENDER_SETTINGS: dict[str, dict[str, str]] = {
    "*": {"Output gamma": "1.0"},
    "veranza": {
        "Output folder": f"{VZ}\\Renders\\v13",
        "Output size": "5120 × 2880",
        "Output format": "16-bit EXR",
        "Cryptomatte": "Off",
        "Z-depth": "Off",
    },
}
WORLD_LIGHTS_OFF: dict[str, list[str]] = {"veranza": ["Light_Facade_Wash_03"]}

# What a standard asks of the scene, for the standards this check knows.
DEFAULT_NAME = re.compile(
    r"^(Box|Sphere|GeoSphere|Cylinder|Tube|Torus|Cone|Pyramid|Teapot|Plane|Line|Rectangle|Circle|Ellipse|Arc|Donut|NGon"
    r"|Star|Text|Helix|Section|ChamferBox|ChamferCyl|Capsule|Spindle|Hedra|Prism|Object|Shape|Group|Dummy|Point|Omni"
    r"|Spot|Direct|Camera)\d{3}$"
)
CAMERA_NAME = re.compile(r"^C\d{2}$")
UNITS_TEXT = {
    "millimeters": "millimetres",
    "millimetres": "millimetres",
    "centimeters": "centimetres",
    "centimetres": "centimetres",
    "meters": "metres",
    "metres": "metres",
    "kilometers": "kilometres",
    "inches": "inches",
    "feet": "feet",
    "miles": "miles",
}
OFF_VALUES = ("off", "false", "no", "0")
NUMBER_WORDS = ("No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve")
LOOK_TEXT = {
    "scene.summary": "summarise the scene",
    "scene.dependencies": "list the files the scene depends on",
    "render-settings.read": "read the render settings",
    "lights.list": "list the lights",
    "cameras.list": "list the cameras",
    "objects.list": "list the objects",
    "scene.fingerprints": "read the fingerprints of the scene",
}


def _empty() -> dict[str, Any]:
    return {"counter": 0, "checks": [], "dependencies": [], "relinks": [], "settings": [], "drawings": [], "carried": {}}


def _area(k: GuardKernel) -> dict[str, Any]:
    return k.area(AREA, _empty)


def _applied(change: dict[str, Any] | None) -> bool:
    return change is not None and change.get("state") in ("awaiting-verdict", "kept")


def _pending(change: dict[str, Any] | None) -> bool:
    return change is not None and change.get("state") in ("awaiting-approval", "applying")


def join_names(names: list[str]) -> str:
    if len(names) <= 1:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def render_size(project_id: str) -> str:
    """The size the Project's cameras render at: the size its last renders used."""
    return RESOLUTIONS.get(project_id, DEFAULT_RESOLUTIONS)[0]


def _number_word(n: int) -> str:
    return NUMBER_WORDS[n] if 0 <= n < len(NUMBER_WORDS) else str(n)


def _base_name(path: str) -> str:
    return re.split(r"[\\/]", path)[-1]


# ---------------------------------------------------------------- reading the scene through the Max link
def max_refusal(k: GuardKernel, project_id: str, result: dict[str, Any] | None, what: str) -> GuardError:
    """Architecture 4.8: what a Max link error refuses, as a GuardError. `what` is the Look's plain words."""
    code = error_code(result) or "failed"
    if code == "gone":
        interrupt(k, [project_id], "3ds Max closed.")
    free = not_free_reason(k, project_id, code)
    if free is not None:
        return GuardError("max-unavailable", free["reason"], {"refusalCode": free["code"]})
    if code == "outcome-unknown":
        interrupt(k, [project_id], "3ds Max did not answer.")
        return GuardError(
            "max-unavailable",
            f"3ds Max did not answer when asked to {what}. The session is marked interrupted. Ask again when it answers.",
            {"refusalCode": "max-not-responding"},
        )
    return GuardError("invalid-state", f"3ds Max could not {what}, so nothing was done.")


def look(k: GuardKernel, project_id: str, action: str, values: dict[str, Any] | None = None, *, strict: bool) -> dict[str, Any] | None:
    """One Look on the Project's attached window: its value; None when there is no 3ds Max to ask. A refusal raises
    when `strict`, and reads as None otherwise (a read for the screens never fails because 3ds Max is busy)."""
    result = call_max(k, project_id, action, dict(values or {}))
    if result is None:
        return None
    if result.get("ok"):
        value = result.get("value")
        return value if isinstance(value, dict) else {}
    if strict:
        raise max_refusal(k, project_id, result, LOOK_TEXT.get(action, action))
    return None


class _Scene:
    """What one check reads of the Attached Scene, each Look asked once."""

    def __init__(self, k: GuardKernel, project_id: str) -> None:
        self.k = k
        self.project_id = project_id
        self._looks: dict[str, dict[str, Any] | None] = {}
        self._objects: list[dict[str, Any]] | None = None

    def _look(self, action: str) -> dict[str, Any] | None:
        if action not in self._looks:
            self._looks[action] = look(self.k, self.project_id, action, strict=True)
        return self._looks[action]

    def objects(self) -> list[dict[str, Any]]:
        if self._objects is None:
            self._objects = self.k.objects(self.project_id)
        return self._objects

    def summary(self) -> dict[str, Any]:
        return self._look("scene.summary") or {}

    def render_values(self) -> dict[str, str]:
        values = (self._look("render-settings.read") or {}).get("values")
        return {str(name): js_string(v) for name, v in values.items()} if isinstance(values, dict) else {}

    def lights(self) -> list[dict[str, Any]]:
        return [x for x in (self._look("lights.list") or {}).get("lights") or [] if isinstance(x, dict)]

    def cameras(self) -> list[dict[str, Any]]:
        return [x for x in (self._look("cameras.list") or {}).get("cameras") or [] if isinstance(x, dict)]

    def files(self) -> list[dict[str, Any]] | None:
        value = self._look("scene.dependencies")
        return None if value is None else _files_of(value)


def _files_of(value: dict[str, Any]) -> list[dict[str, Any]]:
    return [f for f in value.get("files") or [] if isinstance(f, dict) and isinstance(f.get("path"), str) and f["path"]]


# ---------------------------------------------------------------- dependencies
def _change_of(k: GuardKernel, change_id: str | None) -> dict[str, Any] | None:
    if not change_id:
        return None
    return next((c for c in k.state["changes"] if c["id"] == change_id), None)


def _dependency_view(k: GuardKernel, area: dict[str, Any], d: dict[str, Any]) -> dict[str, Any]:
    """A record as it reads now: a file's state follows the latest applied relink of it."""
    path = d["path"]
    state = d["state"]
    suggested = d.get("suggestedPath")
    for relink in area["relinks"]:
        item = next((i for i in relink["items"] if i["id"] == d["id"]), None)
        if item is not None and _applied(_change_of(k, relink["changeId"])):
            path = item["after"]
            state = "found"
            suggested = None
    view = {key: value for key, value in d.items() if key != "material"}
    return {**view, "path": path, "state": state, "suggestedPath": suggested}


def _live_id(project_id: str, path: str) -> str:
    return "dep-" + hashlib.sha256(f"{project_id}|{path}".encode("utf-8")).hexdigest()[:12]


def _live_dependency(project_id: str, f: dict[str, Any]) -> dict[str, Any]:
    kind = f.get("kind")
    return {
        "id": _live_id(project_id, f["path"]),
        "projectId": project_id,
        "fileName": _base_name(f["path"]),
        "path": f["path"],
        "type": kind if kind in DEPENDENCY_TYPES else "other",
        "state": "missing" if f.get("missing") is True else "found",
        "usedBy": len(f.get("usedBy") or []),
        "sizeBytes": None,
        "suggestedPath": None,
        "usedByIds": [i for i in f.get("usedBy") or [] if isinstance(i, str)],
    }


def dependencies_of(k: GuardKernel, project_id: str, files: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """The Project's records, then each file `files` (from `scene.dependencies`) reports that no record covers. A
    record covers its own path and every path its relinks named. Live rows keep the ids of the objects using them in
    `usedByIds`, which `public` drops."""
    area = _area(k)
    records = [d for d in area["dependencies"] if d["projectId"] == project_id]
    out = [_dependency_view(k, area, d) for d in records]
    if files:
        ids = {d["id"] for d in records}
        covered = {d["path"] for d in records}
        for relink in area["relinks"]:
            for item in relink["items"]:
                if item["id"] in ids:
                    covered.update((item["before"], item["after"]))
        for f in files:
            if f["path"] not in covered:
                covered.add(f["path"])
                out.append(_live_dependency(project_id, f))
    return out


def public(dependency: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in dependency.items() if key != "usedByIds"}


def _read_dependencies(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    """For the screens and for relinking: the records, and what 3ds Max reports when it can be asked."""
    value = look(k, project_id, "scene.dependencies", strict=False)
    return dependencies_of(k, project_id, None if value is None else _files_of(value))


def _setting_fixed(k: GuardKernel, project_id: str, property: str) -> bool:
    return any(
        s["projectId"] == project_id and s["property"] == property and _applied(_change_of(k, s["changeId"]))
        for s in _area(k)["settings"]
    )


# ---------------------------------------------------------------- what each check finds, read from the scene now
def _draft(key: str, group: str, severity: str, title: str, detail: str, **rest: Any) -> dict[str, Any]:
    return {
        "key": key,
        "group": group,
        "severity": severity,
        "title": title,
        "detail": detail,
        "objectNames": rest.get("objectNames", []),
        "fix": rest.get("fix"),
        "spec": rest.get("spec"),
    }


def _change_fix(label: str, extension_name: str | None = None) -> dict[str, Any]:
    return {"label": label, "level": "change", "extensionName": extension_name}


def _extension_name(k: GuardKernel, id: str) -> str:
    found = next((e for e in k.state["extensions"] if e["id"] == id), None)
    return found["name"] if found else id


def _missing_file_drafts(k: GuardKernel, project_id: str, scene: _Scene) -> list[dict[str, Any]]:
    area = _area(k)
    deps = dependencies_of(k, project_id, scene.files())
    names_by_material: dict[str, list[str]] = {}
    names_by_id: dict[str, str] = {}
    for o in scene.objects():
        names_by_material.setdefault(o["props"].get("Material"), []).append(o["name"])
        names_by_id[o["id"]] = o["name"]
    drafts = []
    for d in deps:
        seed = next((s for s in area["dependencies"] if s["id"] == d["id"]), None)
        if seed is not None:
            using = list(names_by_material.get(seed["material"], [])) if seed.get("material") else []
        else:
            using = [names_by_id[i] for i in d.get("usedByIds", []) if i in names_by_id]
        relink = (
            {"kind": "relink", "items": [{"id": d["id"], "newPath": d["suggestedPath"]}], "title": f"Relink {d['fileName']}"}
            if d.get("suggestedPath")
            else None
        )
        fix = _change_fix("Relink to the copy in the Project folder") if relink else None
        if d["state"] == "missing":
            detail = (
                f"Not found at {d['path']}. A file with the same name is in the Project folder: {d['suggestedPath']}."
                if d.get("suggestedPath")
                else f"Not found at {d['path']}."
            )
            drafts.append(
                _draft(f"missing:{d['id']}", "missing-files", "problem", f"{d['fileName']} is missing", detail, objectNames=using, fix=fix, spec=relink)
            )
        elif d["state"] == "drive-offline":
            drive = d["path"][:2]
            copy = f"A copy is in the Project folder: {d['suggestedPath']}." if d.get("suggestedPath") else ""
            drafts.append(
                _draft(
                    f"offline:{d['id']}",
                    "broken-paths",
                    "warning",
                    f"{d['fileName']} is on drive {drive}, which is not connected",
                    js_trim(f"Used by {js_string(d['usedBy'])} scattered objects. {copy}"),
                    objectNames=using,
                    fix=fix,
                    spec=relink,
                )
            )
    return drafts


def _memory_draft(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    gb = MEMORY_ESTIMATES.get(project_id)
    if gb is None:
        return []
    # Workstation memory, against the Pool's workstations (not their graphics cards), as Render plans it.
    short = [ws for ws in k.state["pool"] if ws["memoryGb"] < gb]
    if short:
        names = join_names([ws["name"] for ws in short])
        has = "has" if len(short) == 1 else "have"
        detail = f"{names} {has} {js_string(short[0]['memoryGb'])} GB and cannot take it; the other workstations in the Pool can."
    else:
        detail = "Every workstation in the Pool can take it."
    title = f"About {js_string(gb)} GB of workstation memory for the heaviest camera at {render_size(project_id)}"
    return [_draft("memory", "memory", "note", title, detail)]


def _lights_off_draft(scene: _Scene) -> list[dict[str, Any]]:
    off = [js_string(x.get("name")) for x in scene.lights() if x.get("on") is False]
    if not off:
        return []
    if len(off) == 1:
        return [_draft("light-off", "lights", "note", f"{off[0]} is switched off", "It may be off on purpose. Nothing renders from it.", objectNames=off)]
    return [
        _draft(
            "light-off",
            "lights",
            "note",
            f"{_number_word(len(off))} lights are switched off",
            "They may be off on purpose. Nothing renders from them.",
            objectNames=off,
        )
    ]


def _veranza_drafts(k: GuardKernel, scene: _Scene) -> list[dict[str, Any]]:
    """The sample's own findings on Veranza's scene, by name, read from the objects as they are now."""
    objects = scene.objects()

    def not_proxy(o: dict[str, Any]) -> bool:
        return o["props"].get("Shape") != PROXY_SHAPE

    maxoptimizer = _extension_name(k, "maxoptimizer")
    core = [o for o in objects if o["name"] == "Tower_Core_Shell" and not_proxy(o)]
    louvres = [o for o in objects if (o["name"] or "").startswith("Canopy_Louvre_") and not_proxy(o)]
    glass = [o for o in objects if o["props"].get("Material") == "Glass_Low_Iron"]
    barriers = [o for o in objects if (o["name"] or "").startswith("Site_Barrier_") and o["layer"] != SET_ASIDE_LAYER]
    drafts = []
    if core:
        drafts.append(
            _draft(
                "heavy:core",
                "heavy-objects",
                "warning",
                "Tower_Core_Shell has 2.4 million faces",
                "It is the heaviest single object in the scene. MaxOptimizer would replace it with a V-Ray proxy.",
                objectNames=[o["name"] for o in core],
                fix=_change_fix("Make a V-Ray proxy", maxoptimizer),
                spec={
                    "kind": "request",
                    "request": {
                        "role": "technical",
                        "requestKind": "extension-command",
                        "action": "maxoptimizer.make-proxies",
                        "objectIds": [o["id"] for o in core],
                        "groupName": "Tower_Core_Shell",
                        "values": {"shape": PROXY_SHAPE, "title": "Make a V-Ray proxy of Tower_Core_Shell"},
                    },
                },
            )
        )
    if louvres:
        n = js_string(len(louvres))
        drafts.append(
            _draft(
                "heavy:louvres",
                "heavy-objects",
                "warning",
                f"{n} canopy louvres are separate copies of one heavy object",
                "Each holds its own 180,000 faces. As V-Ray proxies of one mesh they would render the same and load in "
                "a fraction of the memory.",
                objectNames=[o["name"] for o in louvres],
                fix=_change_fix("Make them V-Ray proxies of one mesh", maxoptimizer),
                spec={
                    "kind": "request",
                    "request": {
                        "role": "technical",
                        "requestKind": "extension-command",
                        "action": "maxoptimizer.make-proxies",
                        "objectIds": [o["id"] for o in louvres],
                        "groupName": "Canopy louvres",
                        "values": {"shape": PROXY_SHAPE, "title": f"Make {n} canopy louvres V-Ray proxies of one mesh"},
                    },
                },
            )
        )
    if glass:
        drafts.append(
            _draft(
                "material:glass",
                "materials",
                "warning",
                "Glass_Low_Iron uses a refraction setting V-Ray 7 does not accept",
                "V-Ray 7 renders it as black glass. Ask the Material Role in Chat for a replacement material.",
                objectNames=[o["name"] for o in glass],
            )
        )
    if barriers:
        n = js_string(len(barriers))
        drafts.append(
            _draft(
                "unused:barriers",
                "layers",
                "warning",
                f"{n} site barriers are hidden and seen by no camera",
                f"They sit on SITE_Temporary and still load with the scene. Set aside, they stay in the file on "
                f"{SET_ASIDE_LAYER} and can be brought back.",
                objectNames=[o["name"] for o in barriers],
                fix=_change_fix("Set them aside"),
                spec={
                    "kind": "request",
                    "request": {
                        "role": "technical",
                        "requestKind": "typed-action",
                        "action": "object.set-aside",
                        "objectIds": [o["id"] for o in barriers],
                        "groupName": "Site barriers",
                        "values": {"title": f"Set {n} site barriers aside"},
                    },
                },
            )
        )
    return drafts


def _health_drafts(k: GuardKernel, project_id: str, scene: _Scene) -> list[dict[str, Any]]:
    drafts = _missing_file_drafts(k, project_id, scene)
    if project_id == "veranza":
        drafts += _veranza_drafts(k, scene)
    return [*drafts, *_memory_draft(k, project_id), *_lights_off_draft(scene)]


_SCENE_VERSION = re.compile(r"_v(\d+)\.max$", re.IGNORECASE)
_FOLDER_VERSION = re.compile(r"^v(\d+)$", re.IGNORECASE)


def _scene_version(file_name: str) -> tuple[int, int] | None:
    """The version number in a scene's file name (`_v14.max`), and how many digits it is written with."""
    found = _SCENE_VERSION.search(file_name or "")
    return (int(found.group(1)), len(found.group(1))) if found else None


def _output_folder_draft(k: GuardKernel, project_id: str, scene_file: str, output: str) -> list[dict[str, Any]]:
    """The output folder is wrong when its last folder names another version than the Attached Scene's file. A fix
    applied to it stands, as in the sample, until its Change is reversed."""
    version = _scene_version(scene_file)
    cut = max(output.rfind("\\"), output.rfind("/"))
    last = output[cut + 1 :] if cut >= 0 else output
    found = _FOLDER_VERSION.match(last)
    if version is None or found is None or int(found.group(1)) == version[0] or _setting_fixed(k, project_id, "Output folder"):
        return []
    n = int(found.group(1))
    right_name = f"{last[0]}{version[0]:0{max(len(found.group(1)), version[1])}d}"
    right = f"{output[: cut + 1]}{right_name}"
    if n == version[0] - 1:
        title = "The output folder is the previous version's"
    elif n < version[0]:
        title = "The output folder is an older version's"
    else:
        title = "The output folder is a later version's"
    return [
        _draft(
            "output-folder",
            "render-output",
            "problem",
            title,
            f"Frames would be written to {output}, among the {last} renders, not to {right}.",
            fix=_change_fix(f"Point the output at the {right_name} folder"),
            spec={
                "kind": "render-setting",
                "property": "Output folder",
                "before": output,
                "after": right,
                "title": f"Point the render output at the {right_name} folder",
            },
        )
    ]


def _render_elements_draft(values: dict[str, str]) -> list[dict[str, Any]]:
    off = [name for name in ("Cryptomatte", "Z-depth") if name in values and js_trim(values[name]).lower() in OFF_VALUES]
    if not off:
        return []
    missing = {"Cryptomatte": "masks", "Z-depth": "depth pass"}
    title = f"{join_names(off)} {'is' if len(off) == 1 else 'are'} switched off"
    detail = f"The EXR would have no {' or '.join(missing[name] for name in off)} for compositing."
    return [_draft("render-elements", "render-elements", "warning", title, detail)]


def _pre_render_drafts(k: GuardKernel, project_id: str, scene: _Scene) -> list[dict[str, Any]]:
    project = k.project(project_id)
    scene_file = (project.get("attachedScene") or {}).get("fileName") or ""
    values = scene.render_values()
    drafts: list[dict[str, Any]] = []
    output = values.get("Output folder")
    if output:
        drafts += _output_folder_draft(k, project_id, scene_file, output)
    drafts += _render_elements_draft(values)
    missing = [d for d in dependencies_of(k, project_id, scene.files()) if d["state"] == "missing"]
    if missing:
        drafts.append(
            _draft(
                "missing-files",
                "missing-files",
                "warning",
                "One texture is still missing" if len(missing) == 1 else f"{js_string(len(missing))} textures are still missing",
                f"{join_names([d['fileName'] for d in missing])}. V-Ray renders those materials without them. Relink them under Files.",
            )
        )
    drafts += _memory_draft(k, project_id)
    drafts += _lights_off_draft(scene)
    cameras = scene.cameras()
    if cameras:
        size = values.get("Output size") or render_size(project_id)
        format_ = values.get("Output format")
        as_format = f", as {format_}" if format_ else ""
        count = len(cameras)
        are = "camera is" if count == 1 else "cameras are"
        version = _scene_version(scene_file)
        before = f"v{version[0] - 1:0{version[1]}d}" if version and version[0] > 1 else "last"
        drafts.append(
            _draft(
                "resolution",
                "render-output",
                "note",
                f"{_number_word(count)} {are} set to render at {size}{as_format}",
                f"The same size and format as the {before} renders.",
            )
        )
    return drafts


def _standards_drafts(k: GuardKernel, project_id: str, scene: _Scene) -> list[dict[str, Any]]:
    def enabled(id: str) -> dict[str, Any] | None:
        return next((s for s in k.state["standards"] if s["id"] == id and s.get("enabled")), None)

    drafts: list[dict[str, Any]] = []
    project = k.project(project_id)
    folder = js_string(project.get("folder") or "")

    naming = enabled("std-01")
    if naming:
        defaults = [o["name"] for o in scene.objects() if DEFAULT_NAME.match(o["name"] or "")]
        if defaults:
            keep = "One object keeps" if len(defaults) == 1 else f"{js_string(len(defaults))} objects keep"
            drafts.append(_draft("std-01", "naming", "warning", f"{keep} the name 3ds Max gave it", f"Standard: {naming['text']}", objectNames=defaults))
    cameras = enabled("std-02")
    if cameras:
        wrong = [o["name"] for o in scene.objects() if o["kind"] == "camera" and not CAMERA_NAME.match(o["name"] or "")]
        if wrong:
            title = f"{wrong[0]} is not named C and two digits" if len(wrong) == 1 else f"{js_string(len(wrong))} cameras are not named C and two digits"
            drafts.append(_draft("std-02", "naming", "warning", title, f"Standard: {cameras['text']}", objectNames=wrong))
    layers = enabled("std-03")
    if layers:
        drawings = [o for o in scene.objects() if o["origin"] == "cad-import" and not (o["layer"] or "").startswith("CAD_Import")]
        if drawings:
            if len(drawings) == 1:
                title = f"The imported drawing {drawings[0]['name']} sits on layer {drawings[0]['layer']}"
            else:
                title = f"{js_string(len(drawings))} imported drawing objects sit outside a CAD_Import layer"
            drafts.append(_draft("std-03", "layers", "warning", title, f"Standard: {layers['text']}", objectNames=[o["name"] for o in drawings]))
    lights = enabled("std-04")
    if lights:
        stray = [o["name"] for o in scene.objects() if o["kind"] == "light" and o["layer"] != "LIGHTS"]
        if stray:
            title = f"{stray[0]} is not on the LIGHTS layer" if len(stray) == 1 else f"{js_string(len(stray))} lights are not on the LIGHTS layer"
            drafts.append(_draft("std-04", "layers", "warning", title, f"Standard: {lights['text']}", objectNames=stray))
    units = enabled("std-05")
    if units:
        given = scene.summary().get("units")
        if isinstance(given, str) and given:
            text = UNITS_TEXT.get(given.lower(), given.lower())
            if text != "millimetres":
                drafts.append(_draft("std-05", "units", "warning", f"System units are {text}", f"Standard: {units['text']}"))
    gamma = enabled("std-06")
    if gamma:
        output = scene.render_values().get("Output gamma")
        if output is not None and not _gamma_is(output, 2.2) and not _setting_fixed(k, project_id, "Output gamma"):
            drafts.append(
                _draft(
                    "std-06",
                    "render-output",
                    "warning",
                    f"Output gamma is {output}",
                    f"Standard: {gamma['text']}",
                    fix=_change_fix("Set output gamma to 2.2"),
                    spec={"kind": "render-setting", "property": "Output gamma", "before": output, "after": "2.2", "title": "Set output gamma to 2.2"},
                )
            )
        given_gamma = scene.summary().get("gamma")
        if isinstance(given_gamma, (int, float)) and not isinstance(given_gamma, bool) and not _gamma_is(given_gamma, 2.2):
            drafts.append(_draft("std-06-input", "render-output", "warning", f"Input gamma is {js_string(given_gamma)}", f"Standard: {gamma['text']}"))
    maps = enabled("std-07")
    if maps:
        outside = _outside(k, project_id, scene, "texture", f"{folder}\\Maps")
        if outside:
            where = "the Library" if all("\\library\\" in d["path"].lower() for d in outside) else "other folders"
            names = join_names([d["fileName"] for d in outside])
            count = "One texture is" if len(outside) == 1 else f"{_number_word(len(outside))} textures are"
            verb = "is" if len(outside) == 1 else "are"
            drafts.append(
                _draft("std-07", "broken-paths", "note", f"{count} outside the Project's Maps folder", f"Standard: {maps['text']} {names} {verb} in {where} instead.")
            )
    proxies = enabled("std-08")
    if proxies:
        outside = _outside(k, project_id, scene, "proxy", f"{folder}\\Proxies")
        if outside:
            title = (
                f"{outside[0]['fileName']} is outside the Project's Proxies folder"
                if len(outside) == 1
                else f"{_number_word(len(outside))} proxies are outside the Project's Proxies folder"
            )
            drafts.append(_draft("std-08", "broken-paths", "warning", title, f"Standard: {proxies['text']}"))
    return drafts


def _gamma_is(value: Any, wanted: float) -> bool:
    try:
        return abs(float(value) - wanted) < 1e-6
    except (TypeError, ValueError):
        return False


def _outside(k: GuardKernel, project_id: str, scene: _Scene, type_: str, folder: str) -> list[dict[str, Any]]:
    """Files of one type, found, that are not under `folder` (a display path, as the Project names its folder)."""
    prefix = folder.lower().rstrip("\\") + "\\"
    return [
        d
        for d in dependencies_of(k, project_id, scene.files())
        if d["type"] == type_ and d["state"] == "found" and not d["path"].lower().startswith(prefix)
    ]


DRAFTS: dict[str, Callable[[Any, str, _Scene], list[dict[str, Any]]]] = {
    "health": _health_drafts,
    "pre-render": _pre_render_drafts,
    "standards": _standards_drafts,
}


# ---------------------------------------------------------------- checks and findings as they read now
def _carry_key(project_id: str, kind: str, key: str) -> str:
    return f"{project_id}|{kind}|{key}"


def _settle(k: GuardKernel, check: dict[str, Any], f: dict[str, Any]) -> None:
    """A finding's state follows its Change: waiting is fix-waiting, applied is fixed, rejected or reversed is open."""
    if f["ignoredNote"] is not None:
        f["state"] = "ignored"
        return
    change = _change_of(k, f["changeId"])
    if _pending(change):
        f["state"] = "fix-waiting"
    elif _applied(change):
        f["state"] = "fixed"
    else:
        f["state"] = "open"
        if f["changeId"]:
            f["changeId"] = None
            _area(k)["carried"].pop(_carry_key(check["projectId"], check["kind"], f["key"]), None)


def _check_view(k: GuardKernel, check: dict[str, Any]) -> dict[str, Any]:
    for f in check["findings"]:
        _settle(k, check, f)
    findings = [{key: value for key, value in f.items() if key not in ("key", "spec")} for f in check["findings"]]
    passes = not any(f["severity"] == "problem" and f["state"] in ("open", "fix-waiting") for f in findings)
    return {**check, "findings": findings, "passes": passes}


def _latest(k: GuardKernel, project_id: str, kind: str) -> dict[str, Any] | None:
    found = [c for c in _area(k)["checks"] if c["projectId"] == project_id and c["kind"] == kind]
    return found[-1] if found else None


def _make_check(k: GuardKernel, project_id: str, kind: str, scene_file_name: str, ran_at: str) -> dict[str, Any]:
    area = _area(k)
    # What the scene holds is read first: a Look 3ds Max refuses leaves no check behind and takes no number.
    drafts = DRAFTS[kind](k, project_id, _Scene(k, project_id))
    area["counter"] += 1
    id = f"chk-{area['counter']:04d}"
    findings = []
    for i, d in enumerate(drafts):
        carried = area["carried"].get(_carry_key(project_id, kind, d["key"]))
        keep = carried["changeId"] if carried and carried.get("changeId") and _pending(_change_of(k, carried["changeId"])) else None
        findings.append(
            {
                "id": f"{id}-f{i + 1:02d}",
                "checkId": id,
                "group": d["group"],
                "severity": d["severity"],
                "title": d["title"],
                "detail": d["detail"],
                "objectNames": d["objectNames"],
                "fix": d["fix"],
                "state": "open",
                "changeId": keep,
                "ignoredNote": carried.get("ignoredNote") if carried else None,
                "key": d["key"],
                "spec": d["spec"],
            }
        )
    check = {
        "id": id,
        "projectId": project_id,
        "sceneFileName": scene_file_name,
        "kind": kind,
        "ranAt": ran_at,
        "findings": findings,
        "memoryEstimateGb": None if kind == "standards" else MEMORY_ESTIMATES.get(project_id),
    }
    area["checks"].append(check)
    return check


def _find_finding(k: GuardKernel, finding_id: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    for check in _area(k)["checks"]:
        finding = next((f for f in check["findings"] if f["id"] == finding_id), None)
        if finding is not None:
            return check, finding
    k.fail("not-found", f"There is no finding {js_string(finding_id)}.")
    raise AssertionError("k.fail always raises")


# ---------------------------------------------------------------- sending a fix or a relink through the Guard
def _sent(outcome: dict[str, Any]) -> bool:
    return outcome.get("status") in ("awaiting-decision", "applied-under-standing-approval")


def _send_relink(k: GuardKernel, project_id: str, items: list[dict[str, Any]], title: str) -> dict[str, Any]:
    """After a relink Change is made, its items name the files, not scene objects."""
    deps = _read_dependencies(k, project_id)
    rows = []
    for item in items:
        dep = next((d for d in deps if d["id"] == item["id"]), None)
        if dep is None:
            k.fail("not-found", f"{k.project(project_id)['name']}'s scene does not depend on a file with the id {js_string(item['id'])}.")
        assert dep is not None
        rows.append({"id": dep["id"], "fileName": dep["fileName"], "before": dep["path"], "after": js_trim(item["newPath"])})
    outcome = k.submit(
        {
            "projectId": project_id,
            "role": "technical",
            "requestKind": "typed-action",
            "action": "paths.relink",
            "groupName": rows[0]["fileName"] if len(rows) == 1 else f"{js_string(len(rows))} files",
            "values": {"title": title, "path": rows[0]["after"]},
        }
    )
    if _sent(outcome):
        change = k.change(outcome["changeId"])
        change["items"] = [
            {"objectId": r["id"], "objectName": r["fileName"], "property": "Path", "before": r["before"], "after": r["after"], "locked": False}
            for r in rows
        ]
        change["group"] = {"name": change["group"]["name"], "objectIds": [r["id"] for r in rows]}
        _area(k)["relinks"].append(
            {"changeId": change["id"], "projectId": project_id, "items": [{"id": r["id"], "before": r["before"], "after": r["after"]} for r in rows]}
        )
        k.store.emit(["changes", "conversation", "scene"], project_id)
    return outcome


def _send_setting(k: GuardKernel, project_id: str, spec: dict[str, Any]) -> dict[str, Any]:
    outcome = k.submit(
        {
            "projectId": project_id,
            "role": "rendering",
            "requestKind": "typed-action",
            "action": "render-settings.change",
            "groupName": "Render settings",
            "values": {"title": spec["title"], "property": spec["property"], "value": spec["after"]},
        }
    )
    if _sent(outcome):
        change = k.change(outcome["changeId"])
        change["items"] = [
            {
                "objectId": "render-settings",
                "objectName": "Render settings",
                "property": spec["property"],
                "before": spec["before"],
                "after": spec["after"],
                "locked": False,
            }
        ]
        _area(k)["settings"].append({"changeId": change["id"], "projectId": project_id, "property": spec["property"]})
        k.store.emit(["changes", "conversation", "scene"], project_id)
    return outcome


def _drawing_view(k: GuardKernel, d: dict[str, Any]) -> dict[str, Any]:
    """A difference's lock mark is read from the scene table now."""
    by_name: dict[str, dict[str, Any]] = {}
    for o in k.objects(d["projectId"]):
        by_name.setdefault(o["name"], o)
    differences = []
    for x in d["differences"]:
        found = by_name.get(x["objectName"])
        differences.append({**x, "locked": found["locked"]} if found is not None else dict(x))
    return {**d, "differences": differences}


# ---------------------------------------------------------------- the methods
@rpc("scene.checks")
def scene_checks(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        latest = (_latest(k, project_id, kind) for kind in KINDS)
        return [_check_view(k, c) for c in latest if c is not None]

    return k.reply(run)


@rpc("scene.runCheck")
def scene_run_check(k: GuardKernel, project_id: str, kind: Any = None) -> Any:
    def run() -> Any:
        project = k.require_not_archived(project_id)
        if not isinstance(kind, str) or kind not in KINDS:
            k.fail("invalid-input", f"{js_string(kind)} is not a scene check.")
        scene = project.get("attachedScene")
        if not scene:
            k.fail("invalid-state", f"{project['name']} has no Attached Scene. Attach an open 3ds Max scene first, then check it.")
        k.require_max(project_id)
        check = _make_check(k, project_id, kind, scene["fileName"], k.now())
        person = k.person()
        count = len(check["findings"])
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "request",
                "summary": f"{person['name']} ran {KIND_TEXT[kind]} on {check['sceneFileName']}: "
                f"{'one finding' if count == 1 else f'{js_string(count)} findings'}.",
                "person": person["name"],
                "role": None,
                "level": "look",
            }
        )
        k.store.emit(["scene", "history"], project_id)
        return _check_view(k, check)

    return k.reply(run)


@rpc("scene.fix")
def scene_fix(k: GuardKernel, finding_id: Any = None) -> Any:
    def run() -> Any:
        check, finding = _find_finding(k, finding_id)
        k.require_not_archived(check["projectId"])
        _settle(k, check, finding)
        if finding["state"] != "open":
            k.fail("invalid-state", f'"{finding["title"]}" is not open, so it has no fix to send.')
        if not finding["fix"] or not finding["spec"]:
            k.fail("invalid-state", f'"{finding["title"]}" has no fix. Ask in Chat instead.')
        spec = finding["spec"]
        if spec["kind"] == "relink":
            outcome = _send_relink(k, check["projectId"], spec["items"], spec["title"])
        elif spec["kind"] == "render-setting":
            outcome = _send_setting(k, check["projectId"], spec)
        else:
            outcome = k.submit({**spec["request"], "projectId": check["projectId"]})
        if _sent(outcome):
            finding["changeId"] = outcome["changeId"]
            _area(k)["carried"][_carry_key(check["projectId"], check["kind"], finding["key"])] = {
                "ignoredNote": None,
                "changeId": outcome["changeId"],
            }
        k.store.emit(["scene"], check["projectId"])
        return outcome

    return k.reply(run)


@rpc("scene.ignore")
def scene_ignore(k: GuardKernel, finding_id: Any = None, note: Any = None) -> Any:
    def run() -> Any:
        check, finding = _find_finding(k, finding_id)
        k.require_not_archived(check["projectId"])
        if note is not None and not isinstance(note, str):
            k.fail("invalid-input", "Write why this finding is ignored, as text.")
        text = js_trim(note or "")
        if not text:
            k.fail("invalid-input", "Write why this finding is ignored.")
        _settle(k, check, finding)
        if finding["state"] != "open":
            k.fail("invalid-state", f'"{finding["title"]}" is not open, so it cannot be ignored.')
        finding["ignoredNote"] = text
        _area(k)["carried"][_carry_key(check["projectId"], check["kind"], finding["key"])] = {"ignoredNote": text, "changeId": None}
        k.store.emit(["scene"], check["projectId"])
        return next(f for f in _check_view(k, check)["findings"] if f["id"] == finding_id)

    return k.reply(run)


@rpc("scene.dependencies")
def scene_dependencies(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        return [public(d) for d in _read_dependencies(k, project_id)]

    return k.reply(run)


@rpc("scene.relink")
def scene_relink(k: GuardKernel, project_id: str, items: Any = None) -> Any:
    def run() -> Any:
        project = k.require_not_archived(project_id)
        if not isinstance(items, list) or not items:
            k.fail("invalid-input", "Choose at least one file to relink.")
        for item in items:
            if (
                not isinstance(item, dict)
                or not isinstance(item.get("id"), str)
                or ("newPath" in item and not isinstance(item["newPath"], str))
            ):
                k.fail("invalid-input", "Give each file to relink and its new path as text.")
        deps = _read_dependencies(k, project_id)
        for item in items:
            dep = next((d for d in deps if d["id"] == item["id"]), None)
            if dep is None:
                k.fail("not-found", f"{project['name']}'s scene does not depend on a file with the id {item['id']}.")
            assert dep is not None
            if not js_trim(item.get("newPath") or ""):
                k.fail("invalid-input", f"Type the new path for {dep['fileName']}.")
        if len(items) == 1:
            title = f"Relink {next(d for d in deps if d['id'] == items[0]['id'])['fileName']}"
        else:
            title = f"Relink {js_string(len(items))} files"
        return _send_relink(k, project_id, items, title)

    return k.reply(run)


@rpc("scene.drawings")
def scene_drawings(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        # [box] Stage 10 A4: a drawing revision is the world's data. Importing a DWG by script beside the model, and
        # whether its names and layers survive the import, wait for a one-day probe on the workstation.
        return [_drawing_view(k, d) for d in _area(k)["drawings"] if d["projectId"] == project_id]

    return k.reply(run)


@rpc("scene.setDrawingDifferenceState")
def scene_set_drawing_difference_state(k: GuardKernel, difference_id: Any = None, state: Any = None) -> Any:
    def run() -> Any:
        if not isinstance(state, str) or state not in DIFFERENCE_STATES:
            k.fail("invalid-input", f"{js_string(state)} is not a state for a drawing difference.")
        revision = next((d for d in _area(k)["drawings"] if any(x["id"] == difference_id for x in d["differences"])), None)
        if revision is None:
            k.fail("not-found", f"There is no drawing difference {js_string(difference_id)}.")
        assert revision is not None
        k.require_not_archived(revision["projectId"])
        difference = next(x for x in revision["differences"] if x["id"] == difference_id)
        difference["state"] = state
        k.store.emit(["scene"], revision["projectId"])
        return _drawing_view(k, revision)

    return k.reply(run)


# ---------------------------------------------------------------- when a Guard is loaded
def seed_world_scenes(k: GuardKernel) -> None:
    """When a world is written: what the sample's world says of its scenes, into the stand-in's scenes, so a check
    reads it as it would read it from 3ds Max. Every scene gets millimetres and an output gamma of 1.0; an attached
    scene gets its Project's render settings, the files its records say it depends on (missing unless found) and
    its switched-off lights. Values already in a scene stay."""
    link = k.max_link
    standin = getattr(link, "standin", None)
    if standin is None or not all(hasattr(link, name) for name in ("has", "standin_id", "save")):
        return
    area = _area(k)
    for window in k.state["maxWindows"]:
        window_id = window["id"]
        if not link.has(window_id):  # type: ignore[union-attr]
            continue
        scene = standin.scene(link.standin_id(window_id))  # type: ignore[union-attr]
        project_id = window.get("attachedToProjectId")
        scene._file["units"] = WORLD_UNITS
        for name, value in {**WORLD_RENDER_SETTINGS["*"], **WORLD_RENDER_SETTINGS.get(project_id or "", {})}.items():
            scene._render_values.setdefault(name, value)
        if project_id:
            by_material: dict[str, list[str]] = {}
            for rec in scene._objects.values():
                by_material.setdefault(rec.props.get("Material"), []).append(rec.id)
            for d in area["dependencies"]:
                if d["projectId"] != project_id or d["path"] in scene._deps:
                    continue
                material = d.get("material")
                scene._deps[d["path"]] = {
                    "kind": d["type"],
                    "missing": d["state"] != "found",
                    "usedBy": list(by_material.get(material, [])) if material else [],
                }
            off = set(WORLD_LIGHTS_OFF.get(project_id, ()))
            for rec in scene._objects.values():
                if rec.kind == "light" and rec.name in off:
                    rec.data["on"] = False
        link.save(window_id)  # type: ignore[union-attr]


@on_load(LOAD_ORDER["sceneHealth"])
def load_scene_health(k: GuardKernel) -> None:
    if k.world_created:
        seed_world_scenes(k)


__all__ = ["dependencies_of", "join_names", "look", "max_refusal", "public", "render_size", "seed_world_scenes"]
