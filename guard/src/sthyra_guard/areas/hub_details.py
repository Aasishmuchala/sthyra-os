"""Hub details, on member `hub`: an Extension's sheet, a Connector's sheet and the SDK document. A port of
app/src/guard/sample/areas/hubDetails.ts and data/hubDetails.ts.

The detail is built from live state each time it is asked: the Hub's Extension list (`state["extensions"]`, the list
extensions/registry.py's `merge_into` keeps), versions found, which Roles may call a command, Changes waiting on the
Extension, whether a key is present and this month's spend. Only each Extension's settings are kept here (the area
`hubDetails`, studio-wide).

What real infrastructure adds, without changing what the sample's six Extensions show:
- An Extension the Guard loaded from its extension.json (the Extension table, extensions/registry.py) takes its
  needs and its commands' inputs, returns and running time from that file. Where the sample has no sheet for it,
  its documentation and where its key is kept come from the file too.
- The SDK document is the sample's, with one more section that sets out extension.json, the contract every
  Extension carries (architecture 6), from the Guard's own reading of it (extensions/manifest.py).
"""

from __future__ import annotations

import copy
import re
from typing import Any, TypedDict

from ..core.settings import KEY_CONNECTORS
from ..core.text import CHANGE_KIND_LABELS, js_string, js_trim
from ..registry import LOAD_ORDER, on_load, rpc

NO_KEY = "Needs no key."
DEFAULT_RETURNS = "Rows a person can read."
REGISTRY = "hubDetails.registry"


class NeedSpec(TypedDict):
    """One thing an Extension needs: a Max Plugin by id, or 3ds Max itself ('max'), at a version."""

    name: str
    wants: str
    # A Max Plugin id, or 'max' for 3ds Max; None when no Max Plugin the Hub knows matches.
    source: str | None
    # The lowest version that meets the need, compared number by number.
    minVersion: str


def _input(name: str, kind: str, required: bool = True) -> dict[str, Any]:
    return {"name": name, "kind": kind, "required": required}


def _need(name: str, wants: str, source: str, min_version: str) -> NeedSpec:
    return {"name": name, "wants": wants, "source": source, "minVersion": min_version}


def _choice(id: str, label: str, value: str, options: list[str], description: str) -> dict[str, Any]:
    return {"id": id, "label": label, "kind": "choice", "value": value, "options": options, "description": description}


def _switch(id: str, label: str, value: bool, description: str) -> dict[str, Any]:
    return {"id": id, "label": label, "kind": "switch", "value": value, "description": description}


def _text(id: str, label: str, value: str, description: str) -> dict[str, Any]:
    return {"id": id, "label": label, "kind": "text", "value": value, "description": description}


def _doc(heading: str, body: str) -> dict[str, str]:
    return {"heading": heading, "body": body}


def _command(inputs: list[dict[str, Any]], returns: str, long_running: bool) -> dict[str, Any]:
    return {"inputs": inputs, "returns": returns, "longRunning": long_running}


# What an Extension's sheet shows beyond the Hub's list, for the sample's six Extensions.
EXTENSION_EXTRAS: dict[str, dict[str, Any]] = {
    "matforge": {
        "documentation": [
            _doc("What it does", "MatForge reads a reference photo and builds a V-Ray material from it on a Sthyra layer. It can also find the closest material already in the Library, which costs nothing."),
            _doc("How it reaches the scene", "Building a material is an Add: nothing that already exists is touched. Assigning it is a Change, so it waits for your approval and is written to a Change Record."),
            _doc("What it sends out", "The reference photo goes to Higgsfield, on Cloud Allowed Projects only. On an NDA Project the Guard refuses the paid step before anything leaves the studio."),
        ],
        "settings": [
            _choice("map-size", "Largest map", "4K", ["2K", "4K", "8K"], "The size of the largest map MatForge writes."),
            _switch("library-first", "Look in the Library first", True, "Offer the closest Library material before building a new one."),
            _text("name-prefix", "Name prefix", "MF_", "Put in front of the name of every material it builds."),
        ],
        "needs": [_need("V-Ray 7", "7.0 or later", "vray", "7.0"), _need("3ds Max 2026", "2026 or later", "max", "2026")],
        "roles": ["material"],
        "keyKeptIn": "The Higgsfield key, in the Windows credential store. Only the Guard reads it.",
        "commandDetail": {
            "build-from-photo": _command([_input("Reference photo", "picture"), _input("Material name", "text", False)], "A new V-Ray material on the Sthyra_Materials layer, and a preview.", True),
            "find-closest": _command([_input("Reference photo", "picture")], "The closest Library material and how alike it is.", False),
            "assign": _command([_input("Objects", "objects"), _input("Material", "material")], "A Change Record: each object, its material before and after.", False),
        },
    },
    "maxslim": {
        "documentation": [
            _doc("What it does", "MaxSlim reports what makes a scene heavy: duplicated geometry, oversized maps, modifier stacks nobody uses. Slimming does all three in one approved step."),
            _doc("What slimming declares", "Slimming declares the objects it will instance, the maps it will resize and the modifiers it will collapse. The Guard compares the scene before and after; anything changed outside that list undoes the step."),
            _doc("Forest Pack", "Scenes with Forest Pack scatters need Forest Pack 9.0 or later, so MaxSlim can leave the scatters alone. This workstation has an older version."),
        ],
        "settings": [
            _choice("map-limit", "Resize maps larger than", "4K", ["2K", "4K", "8K"], "Maps above this size are resized when the scene is slimmed."),
            _switch("keep-modifiers", "Keep modifiers on the Locked Set", True, "Never collapse a modifier on an object in the Locked Set."),
            _text("report-folder", "Report folder", "_sthyra_reports", "Where the heaviness report is written, inside the scene folder."),
        ],
        "needs": [_need("3ds Max 2026", "2026 or later", "max", "2026"), _need("Forest Pack 9.0 or later", "9.0 or later", "forest-pack", "9.0")],
        "roles": ["technical"],
        "keyKeptIn": NO_KEY,
        "commandDetail": {
            "report": _command([_input("Scene", "the Attached Scene")], "The heaviest objects, maps and modifiers, with their memory.", True),
            "slim-scene": _command([_input("Scene", "the Attached Scene"), _input("Map limit", "choice", False)], "What was instanced, resized and collapsed, and what the after-check found.", True),
        },
    },
    "maxoptimizer": {
        "documentation": [
            _doc("What it does", "MaxOptimizer audits a scene for heavy geometry and repeated objects, and replaces repeated heavy objects with V-Ray proxies."),
            _doc("How it reaches the scene", "Making proxies is a Change. Objects in the Locked Set are refused by the Guard before MaxOptimizer is asked."),
        ],
        "settings": [
            _choice("min-repeats", "Make a proxy after", "5 copies", ["3 copies", "5 copies", "10 copies"], "How many copies of one object before it becomes a proxy."),
            _text("proxy-folder", "Proxy folder", "_proxies", "Where proxy files are written, inside the scene folder."),
        ],
        "needs": [_need("V-Ray 7", "7.0 or later", "vray", "7.0"), _need("tyFlow", "1.100 or later", "tyflow", "1.100")],
        "roles": ["technical"],
        "keyKeptIn": NO_KEY,
        "commandDetail": {
            "audit": _command([_input("Scene", "the Attached Scene")], "Heavy objects and groups of repeated objects, with their polygon counts.", True),
            "make-proxies": _command([_input("Objects", "objects")], "A Change Record: each object and the proxy that replaced it.", True),
        },
    },
    "maxrescue": {
        "documentation": [
            _doc("What it does", "MaxRescue finds where a heavy scene spends its memory and reduces it without changing what renders."),
            _doc("Why it is off", "Its last memory reduction stopped when 3ds Max stopped responding. It stays off until the workstation test passes."),
        ],
        "settings": [
            _choice("target", "Aim for", "48 GB", ["32 GB", "48 GB", "64 GB"], "The memory the scene should fit in after reducing."),
        ],
        "needs": [_need("3ds Max 2026", "2026 or later", "max", "2026")],
        "roles": ["technical"],
        "keyKeptIn": NO_KEY,
        "commandDetail": {
            "memory-report": _command([_input("Scene", "the Attached Scene")], "Memory by object, map and modifier.", True),
            "reduce-memory": _command([_input("Scene", "the Attached Scene"), _input("Aim", "choice", False)], "What was reduced, and what the after-check found.", True),
        },
    },
    "maxgaffer": {
        "documentation": [
            _doc("What it does", "MaxGaffer shows lighting scenarios for a camera side by side, seeds a dome light from a reference sky, and changes the lights so a camera matches a reference."),
            _doc("How it reaches the scene", "A scenario board is a Look and a dome light is an Add. Matching a camera alters existing lights, so it is a Change and lists every light it alters before you approve."),
        ],
        "settings": [
            _choice("options", "Options to propose", "3", ["2", "3", "4"], "How many lighting options a match proposes."),
            _switch("keep-sun", "Keep the sun angle", False, "Leave the sun where it is and match with the other lights only."),
        ],
        "needs": [_need("V-Ray 7", "7.0 or later", "vray", "7.0")],
        "roles": ["lighting"],
        "keyKeptIn": NO_KEY,
        "commandDetail": {
            "scenario-board": _command([_input("Camera", "camera")], "Lighting scenarios as small region renders.", True),
            "seed-dome": _command([_input("Reference sky", "picture")], "A new dome light on the Sthyra_Lights layer.", False),
            "match-camera": _command([_input("Camera", "camera"), _input("Reference", "picture")], "A Change Record: each light, its values before and after.", True),
        },
    },
    "maxdirector": {
        "documentation": [
            _doc("What it does", "MaxDirector proposes camera positions for a shot list and creates the ones you choose on a Sthyra layer."),
            _doc("How it reaches the scene", "Proposing is a Look. Creating a camera is an Add: it never moves an existing camera."),
        ],
        "settings": [
            _choice("lens", "Default lens", "28 mm", ["24 mm", "28 mm", "35 mm"], "The focal length of proposed cameras."),
            _text("eye-height", "Eye height", "1.6 m", "The height of a proposed camera above the ground."),
        ],
        "needs": [_need("3ds Max 2026", "2026 or later", "max", "2026")],
        "roles": ["visualisation"],
        "keyKeptIn": NO_KEY,
        "commandDetail": {
            "propose-shots": _command([_input("Shot list", "text")], "Proposed camera positions, each with a viewport grab.", True),
            "create-camera": _command([_input("Proposal", "proposal")], "A new camera on the Sthyra_Cameras layer.", False),
        },
    },
}

# The MaxSlim run that the Guard undid after its check. Its time is read from the Change it made.
UNDONE_RUN: dict[str, Any] = {
    "id": "run-0884",
    "extensionId": "maxslim",
    "changeId": "chg-0122",
    "commandName": "slim-scene",
    "projectName": "Trifecta Veranza",
    "durationSec": 412,
    "message": "MaxSlim changed more than it declared. The Guard undid the step.",
}

# What each Connector's sheet shows beyond the Hub's list.
CONNECTOR_EXTRAS: dict[str, dict[str, Any]] = {
    "poliigon": {
        "writtenAnswer": {
            "asked": "Whether Sthyra OS may download Poliigon assets for the studio, by program, on the studio's own account.",
            "state": "drafted",
            "since": None,
        }
    },
    "cosmos": {
        "writtenAnswer": {
            "asked": "Whether Sthyra OS may place Chaos Cosmos assets in a scene by program, and how render licences are counted.",
            "state": "drafted",
            "since": None,
        }
    },
}

SDK_SECTIONS: list[dict[str, str]] = [
    _doc("What an Extension is", "An Extension is a package built on the Sthyra SDK. It adds a capability to Sthyra OS: a name, a version, a summary, what it needs, what it sends out, and a list of commands."),
    _doc("Commands and levels", "Every command declares one level. A Look only reads the scene. An Add creates new objects, materials or lights and touches nothing that existed. A Change alters or deletes something that existed, and declares what it alters. The Guard classifies a command by what it declares, never by its name."),
    _doc("Paid commands", "A command that costs money declares the Connector it uses. The Guard quotes it before it runs, refuses it on an NDA Project when the Connector sends pictures, and refuses it at the Project's monthly cap."),
    _doc("The common result", "Every command returns the same shape: what it did, in rows a person can read; the objects it created; and, for a Change, the Change Record with each value before and after. A command that fails says why in one plain sentence."),
    _doc("Reaching the scene only through the Guard", "An Extension never talks to 3ds Max directly. Each command is sent to the Guard, which checks the Locked Set, the Project setting, the cap and whether 3ds Max is free, asks for approval where the level needs it, and compares the scene before and after. Anything changed outside what was declared is undone."),
    _doc("Switching an Extension off", "An Extension that is off cannot be called by any Role. A Change of it that is still waiting for approval is refused when someone approves it."),
]


def _contract_section() -> dict[str, str]:
    """extension.json, as the Guard reads it (extensions/manifest.py)."""
    from ..extensions.manifest import CHANGE_KINDS, INPUT_TYPES

    kinds = "; ".join(CHANGE_KIND_LABELS[kind] for kind in CHANGE_KINDS)
    types = ", ".join(INPUT_TYPES)
    return _doc(
        "The extension.json file",
        "Every Extension carries an extension.json beside its Python module: its id, name, version and summary; what it "
        "needs (3ds Max, the renderer, Max Plugins and their versions); what it sends out, and through which Connector; "
        f"and its commands. Each command names its level, its inputs (each one of {types}, required or not), what it "
        f"returns, and, for a Change, the kinds of Change it makes ({kinds}) and the properties it writes. The Guard "
        "builds its own tables from this file when it loads the Extension. A file it cannot read in full is not loaded, "
        "and a request never says its own level.",
    )


# ---------------------------------------------------------------- reading live state
def _area(k: Any) -> dict[str, Any]:
    return k.area(
        "hubDetails", lambda: {"settings": {id: copy.deepcopy(extra["settings"]) for id, extra in EXTENSION_EXTRAS.items()}}
    )


def _parse_int(text: str) -> int:
    """`Number.parseInt(text, 10) || 0`: the leading whole number, else 0."""
    match = re.match(r"[ \t\n\r\f\v]*([+-]?\d+)", text)
    return int(match.group(1)) if match else 0


def at_least(found: str, wanted: str) -> bool:
    """Compares two dotted versions number by number. The version is the last word: "3ds Max 2026.3" is 2026.3."""
    words = js_trim(found).split()
    number = words[-1] if words else ""
    a = [_parse_int(x) for x in number.split(".")]
    b = [_parse_int(x) for x in wanted.split(".")]
    for i in range(max(len(a), len(b))):
        x = a[i] if i < len(a) else 0
        y = b[i] if i < len(b) else 0
        if x != y:
            return x > y
    return True


def _extension_of(k: Any, extension_id: Any) -> dict[str, Any]:
    found = next((e for e in k.state["extensions"] if e.get("id") == extension_id), None)
    if found is None:
        k.fail("not-found", f"There is no Extension {js_string(extension_id)}.")
    return found


def _registry(k: Any) -> Any:
    """The Extension table loaded from extension.json files, once per Guard; None when it cannot be read."""
    if REGISTRY not in k.runtime:
        from ..extensions.registry import ExtensionRegistry

        try:
            k.runtime[REGISTRY] = ExtensionRegistry.for_config(k.config).load()
        except OSError:
            k.runtime[REGISTRY] = None
    return k.runtime[REGISTRY]


def _manifest(k: Any, extension_id: str) -> Any:
    registry = _registry(k)
    loaded = registry.extensions.get(extension_id) if registry is not None else None
    return loaded.manifest if loaded is not None else None


def _plugin_need(k: Any, name: str, version: str | None) -> NeedSpec:
    """A need written in extension.json as a name and a version, matched to a Max Plugin the Hub knows by its name."""
    plugin = next((p for p in k.state["maxPlugins"] if js_string(p.get("name")).lower() == name.lower()), None)
    if plugin is None:
        # A renderer is written with its version ("V-Ray 7"): the Max Plugin's name is the start of it.
        plugin = next(
            (p for p in k.state["maxPlugins"] if p.get("name") and name.lower().startswith(js_string(p["name"]).lower() + " ")),
            None,
        )
        if plugin is not None and version is None:
            version = name[len(js_string(plugin["name"])) :].strip() or None
    shown = f"{name} {version}" if version and not name.endswith(version) else name
    return {
        "name": shown,
        "wants": f"{version} or later" if version else "Any version",
        "source": plugin["id"] if plugin is not None else None,
        "minVersion": version or "0",
    }


def _manifest_needs(k: Any, manifest: Any) -> list[NeedSpec]:
    needs: list[NeedSpec] = []
    if manifest.needs.max:
        needs.append(_need(f"3ds Max {manifest.needs.max}", f"{manifest.needs.max} or later", "max", manifest.needs.max))
    if manifest.needs.renderer:
        needs.append(_plugin_need(k, manifest.needs.renderer, None))
    needs.extend(_plugin_need(k, p.name, p.version) for p in manifest.needs.max_plugins)
    return needs


def _manifest_documentation(manifest: Any) -> list[dict[str, str]]:
    leaving = "; ".join(f"{s.service}: {s.data}" for s in manifest.sends_out)
    return [_doc("What it does", manifest.summary), _doc("What it sends out", leaving or "Nothing leaves the studio.")]


def _manifest_key(k: Any, manifest: Any) -> str:
    ids = list(dict.fromkeys(c.connector for c in manifest.commands if c.connector))
    if not ids:
        return NO_KEY
    names = [next((js_string(c["name"]) for c in k.state["connectors"] if c.get("id") == i), i) for i in ids]
    if len(names) == 1:
        return f"The {names[0]} key, in the Windows credential store. Only the Guard reads it."
    return f"The {', '.join(names[:-1])} and {names[-1]} keys, in the Windows credential store. Only the Guard reads them."


def _need_detail(k: Any, spec: NeedSpec) -> dict[str, Any]:
    found: str | None = None
    if spec["source"] == "max":
        windows = k.instances_view()
        found = windows[0].get("maxVersion") if windows else None
    elif spec["source"] is not None:
        plugin = next((p for p in k.state["maxPlugins"] if p.get("id") == spec["source"]), None)
        found = plugin.get("version") if plugin is not None and plugin.get("detected") else None
    met = found is not None and at_least(js_string(found), spec["minVersion"])
    return {"name": spec["name"], "wants": spec["wants"], "found": found, "met": met}


def _roles_for(k: Any, extension: dict[str, Any]) -> list[str]:
    """The Roles whose list names one of the Extension's commands; the seeded ones when none does."""
    prefix = f"{extension['id']}."
    from_roles = [
        r["role"] for r in k.state["roles"] if any(js_string(c.get("action")).startswith(prefix) for c in r.get("calls", []))
    ]
    seeded = (EXTENSION_EXTRAS.get(extension["id"]) or {}).get("roles", [])
    return list(dict.fromkeys([*from_roles, *seeded]))


def _undone_run(k: Any, extension: dict[str, Any]) -> list[dict[str, Any]]:
    """The run the after-check undid, from the Change it made."""
    if extension.get("id") != UNDONE_RUN["extensionId"]:
        return []
    change = next((c for c in k.state["changes"] if c["id"] == UNDONE_RUN["changeId"]), None)
    if change is None:
        return []
    return [
        {
            "id": UNDONE_RUN["id"],
            "at": change.get("decidedAt") or change["createdAt"],
            "commandName": UNDONE_RUN["commandName"],
            "projectName": UNDONE_RUN["projectName"],
            "outcome": "failed",
            "durationSec": UNDONE_RUN["durationSec"],
            "message": UNDONE_RUN["message"],
        }
    ]


def _run_detail(extension: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    if run["id"] == UNDONE_RUN["id"]:
        return {"error": run.get("message"), "afterCheck": "changed-more-than-declared", "changeId": UNDONE_RUN["changeId"], "undone": True}
    command = next((c for c in extension.get("commands", []) if c.get("id") == run.get("commandName")), None)
    failed = run.get("outcome") == "failed"
    message = run.get("message")
    out: dict[str, Any] = {
        "error": message if failed else None,
        "afterCheck": "matches" if command is not None and command.get("level") == "change" and run.get("outcome") == "succeeded" else None,
        "changeId": None,
        "undone": failed and re.search("undone", message if isinstance(message, str) else "", re.IGNORECASE) is not None,
    }
    if failed and "message" not in run:
        del out["error"]  # undefined in the sample: the key is not sent
    return out


def detail(k: Any, extension: dict[str, Any]) -> dict[str, Any]:
    extra = EXTENSION_EXTRAS.get(extension["id"])
    manifest = _manifest(k, extension["id"])
    recent = list(extension.get("recentRuns", []))
    undone = [run for run in _undone_run(k, extension) if not any(r.get("id") == run["id"] for r in recent)]
    runs = sorted([*recent, *undone], key=lambda r: js_string(r.get("at")), reverse=True)
    commands = {c.id: c for c in manifest.commands} if manifest is not None else {}
    command_detail: dict[str, Any] = {}
    for command in extension.get("commands", []):
        own = commands.get(command.get("id"))
        if own is not None:
            inputs = [_input(i.name, i.type, i.required) for i in own.inputs]
            command_detail[command["id"]] = _command(inputs, own.returns, own.long_running)
        elif extra is not None and command.get("id") in extra["commandDetail"]:
            command_detail[command["id"]] = copy.deepcopy(extra["commandDetail"][command["id"]])
        else:
            command_detail[command["id"]] = _command([], DEFAULT_RETURNS, False)
    if extra is not None:
        documentation = copy.deepcopy(extra["documentation"])
        key_kept_in = extra["keyKeptIn"]
    elif manifest is not None:
        documentation = _manifest_documentation(manifest)
        key_kept_in = _manifest_key(k, manifest)
    else:
        documentation = [_doc("What it does", js_string(extension.get("summary")))]
        key_kept_in = NO_KEY
    needs = _manifest_needs(k, manifest) if manifest is not None else (extra or {}).get("needs", [])
    prefix = f"{extension['id']}."
    return {
        **extension,
        "recentRuns": runs,
        "documentation": documentation,
        "settings": _area(k)["settings"].get(extension["id"], []),
        "needsDetail": [_need_detail(k, spec) for spec in needs],
        "roles": _roles_for(k, extension),
        "keyKeptIn": key_kept_in,
        "waitingChanges": [
            {"id": c["id"], "title": c["title"]}
            for c in k.state["changes"]
            if c["requestKind"] == "extension-command" and js_string(c["action"]).startswith(prefix) and c["state"] == "awaiting-approval"
        ],
        "runDetail": {run["id"]: _run_detail(extension, run) for run in runs},
        "commandDetail": command_detail,
    }


def connector_detail(k: Any, connector_id: Any) -> dict[str, Any]:
    connector = next((c for c in k.state["connectors"] if c["id"] == connector_id), None)
    if connector is None:
        k.fail("not-found", f"There is no Connector {js_string(connector_id)}.")
    key_id = next((name for name, id in KEY_CONNECTORS.items() if id == connector_id), None)
    key = next((x for x in k.state["keys"] if x["id"] == key_id), None) if key_id else None
    spend_lines = []
    for project in k.state["projects"]:
        lines = k.state["spendLines"].get(project["id"]) or []
        cents = sum(line["cents"] for line in lines if line.get("label") == connector["name"])
        if cents > 0:
            spend_lines.append({"label": project["name"], "cents": cents})
    extra = CONNECTOR_EXTRAS.get(connector_id) if isinstance(connector_id, str) else None
    return {
        **connector,
        "keyId": key_id,
        "keyPresent": bool(key.get("present")) if key is not None else False,
        "spendLines": spend_lines,
        "lastUsedAt": key.get("lastUsedAt") if key is not None else None,
        "writtenAnswer": copy.deepcopy(extra["writtenAnswer"]) if extra is not None else None,
    }


# ---------------------------------------------------------------- the methods
@rpc("hub.extension")
def hub_extension(k: Any, extension_id: Any) -> Any:
    return k.reply(lambda: detail(k, _extension_of(k, extension_id)))


@rpc("hub.setExtensionSetting")
def hub_set_extension_setting(k: Any, extension_id: Any, setting_id: Any, value: Any) -> Any:
    def answer() -> Any:
        extension = _extension_of(k, extension_id)
        setting = next((s for s in _area(k)["settings"].get(extension["id"], []) if s["id"] == setting_id), None)
        if setting is None:
            k.fail("not-found", f"{extension['name']} has no setting {js_string(setting_id)}.")
        label = setting["label"]
        if setting["kind"] == "switch" and not isinstance(value, bool):
            k.fail("invalid-input", f"{label} is on or off.")
        if setting["kind"] != "switch" and not isinstance(value, str):
            k.fail("invalid-input", f"{label} needs a value.")
        options = setting.get("options") or []
        if setting["kind"] == "choice" and value not in options:
            k.fail("invalid-input", f"{label} is one of {', '.join(options)}.")
        if setting["kind"] == "text" and js_trim(value) == "":
            k.fail("invalid-input", f"{label} cannot be empty.")
        setting["value"] = js_trim(value) if isinstance(value, str) else value
        k.store.emit(["hub"])
        return detail(k, extension)

    return k.reply(answer)


@rpc("hub.connector")
def hub_connector(k: Any, connector_id: Any) -> Any:
    return k.reply(lambda: connector_detail(k, connector_id))


@rpc("hub.sdk")
def hub_sdk(k: Any) -> Any:
    return k.reply(lambda: {"sections": [*SDK_SECTIONS, _contract_section()]})


def standin_extensions_dir(k: Any) -> Any:
    """The Extensions the stand-in for 3ds Max runs (max/sthyra_max/standin/extensions/), offered on its scene only."""
    return k.config.max_dir / "sthyra_max" / "standin" / "extensions"


@on_load(LOAD_ORDER["hubDetails"])
def the_full_extension_list(k: Any) -> None:
    """The Hub's list takes in every Extension the Guard can load: the installed ones (extensions/) and, with the
    stand-in, the ones its scene runs. An Extension already listed keeps its on or off and its recent runs; a new one
    is off until a person switches it on. Test worlds keep the sample's list as it is (the parity run reads it)."""
    if k.config.mode == "test":
        return
    from ..extensions.registry import ExtensionRegistry

    extra = [standin_extensions_dir(k)] if k.config.uses_stand_in else []
    try:
        ExtensionRegistry.for_config(k.config, extra).load().merge_into(k.state["extensions"])
    except OSError:
        # An Extensions folder that cannot be read leaves the list as it was.
        return


@on_load(LOAD_ORDER["hubDetails"])
def undone_run_in_the_list(k: Any) -> None:
    """The Hub's list reads recent runs from the Extension itself, so the undone run is put there too, once."""
    for extension in k.state["extensions"]:
        for run in _undone_run(k, extension):
            runs = extension.setdefault("recentRuns", [])
            if not any(r.get("id") == run["id"] for r in runs):
                runs.append(run)


__all__ = ["CONNECTOR_EXTRAS", "EXTENSION_EXTRAS", "SDK_SECTIONS", "UNDONE_RUN", "at_least", "connector_detail", "detail"]
