"""The Extension host: runs one Extension Command inside Max, where the scene is reached only through this package.

An Extension is a folder holding `extension.json` (the contract the Guard reads too) and a Python module. The host
finds the folder by the Extension's id, checks the command and its inputs against that manifest (never against the
request), imports the module from its own folder and calls `COMMANDS[<command id>](ctx, inputs)`.

`ctx` is the scene by object id (Appendix A, point 2). Every write made through it is recorded with its value before
and after (point 3), so the Change Record never rests on what an Extension says it did. A Look command cannot write
and an Add command can only make new things. An Extension's own code can still reach Max around `ctx`, which is why
the Guard compares the scene's fingerprints before and after every command (the after-check).

The answer is the common result of architecture 6: {succeeded, created, changeRecord, messages, filesCreated, value}.
A command that fails raises; the undo group around it is cancelled, so nothing partial remains.

The stand-ins for the world's six Extensions (standin/extensions/) are offered only on the in-memory stand-in scene,
so a workstation's Max never runs a stand-in in place of a real Extension.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import sys
import threading
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType
from typing import Any, Callable, Iterator

from .actions._args import as_text, is_number
from .memory_scene import PRIMITIVES, SET_ASIDE_LAYER, MemorySceneApi
from .scene_api import ActionError, SceneApi

MANIFEST = "extension.json"
LEVELS = ("look", "add", "change")
INPUT_TYPES = ("text", "number", "integer", "boolean", "object-id", "object-ids", "file")
# The codes an Extension may answer with; any other code it raises is reported as `failed`.
EXTENSION_CODES = ("bad-values", "unknown-object", "failed")
# The Change Record names the render settings by this, where an object id would stand.
RENDER_SETTINGS = "render-settings"
PAGE = 500
MAX_IDS = 10_000
MAX_TEXT = 10_000
MAX_MESSAGES = 100
MAX_MESSAGE = 2_000

REPO_EXTENSIONS = Path(__file__).resolve().parents[2] / "extensions"
STANDIN_EXTENSIONS = Path(__file__).resolve().parent / "standin" / "extensions"

_ID = re.compile(r"^[a-z][a-z0-9-]{0,39}$")
_MODULE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")

_lock = threading.RLock()
_folders: list[Path] | None = None
_modules: dict[str, ModuleType] = {}


def _bad(message: str) -> ActionError:
    return ActionError("bad-values", message)


def _reject_constant(name: str) -> Any:
    raise ValueError(f"{name} is not allowed in extension.json.")


# ----- where Extensions are -----


def configure(folders: list[str | Path] | None) -> None:
    """The folders holding this workstation's Extensions, one Extension per subfolder. None goes back to the default."""
    global _folders
    with _lock:
        _folders = None if folders is None else [Path(f) for f in folders]


def default_folders() -> list[Path]:
    # [box] Appendix A: Max's startup file names the folder the Extensions are installed in on the workstation;
    # until it does, the repository's extensions/ folder beside max/ is used.
    return [REPO_EXTENSIONS]


def folders_for(scene: SceneApi) -> list[Path]:
    with _lock:
        folders = list(_folders) if _folders is not None else default_folders()
    if isinstance(scene, MemorySceneApi):
        folders.append(STANDIN_EXTENSIONS)
    return folders


def _read_manifest(file: Path) -> Any:
    try:
        return json.loads(file.read_text(encoding="utf-8"), parse_constant=_reject_constant)
    except (OSError, UnicodeDecodeError, ValueError):
        return None


def find(extension_id: str, scene: SceneApi) -> tuple[Path, dict[str, Any]]:
    """The Extension's folder and its checked manifest. The first folder that holds the id wins."""
    for root in folders_for(scene):
        if not root.is_dir():
            continue
        for folder in sorted(p for p in root.iterdir() if p.is_dir()):
            raw = _read_manifest(folder / MANIFEST) if (folder / MANIFEST).is_file() else None
            if isinstance(raw, dict) and raw.get("id") == extension_id:
                return folder, _checked(raw)
    raise ActionError("unknown-action", f"There is no Extension called {extension_id} in Max.")


def _checked(raw: dict[str, Any]) -> dict[str, Any]:
    """What the host relies on in a manifest. The Guard checks the whole contract when it loads the manifest."""
    unreadable = ActionError("failed", f"Max cannot read the extension.json of {raw.get('id')}.")
    commands, python = raw.get("commands"), raw.get("python")
    if not isinstance(commands, list) or not isinstance(python, dict):
        raise unreadable
    if not isinstance(python.get("module"), str) or not _MODULE.match(python["module"]) or not isinstance(python.get("folder"), str):
        raise unreadable
    for command in commands:
        if not isinstance(command, dict) or not isinstance(command.get("id"), str) or command.get("level") not in LEVELS:
            raise unreadable
        inputs = command.get("inputs", [])
        if not isinstance(inputs, list):
            raise unreadable
        for spec in inputs:
            if (not isinstance(spec, dict) or not isinstance(spec.get("name"), str) or spec.get("type") not in INPUT_TYPES
                    or not isinstance(spec.get("required"), bool)):
                raise unreadable
    return raw


def _command(manifest: dict[str, Any], command_id: str) -> dict[str, Any]:
    for command in manifest["commands"]:
        if command["id"] == command_id:
            return command
    raise ActionError("unknown-action", f"The Extension {manifest['id']} has no command called {command_id}.")


# ----- inputs, checked against the manifest -----


def _typed(value: Any, kind: str, name: str) -> Any:
    if kind in ("text", "file", "object-id"):
        if not isinstance(value, str) or not value.strip():
            raise _bad(f"{name} must be some text.")
        if len(value) > MAX_TEXT:
            raise _bad(f"{name} is too long.")
        return value
    if kind == "number":
        if not is_number(value):
            raise _bad(f"{name} must be a number.")
        return value
    if kind == "integer":
        if isinstance(value, bool) or not isinstance(value, int):
            raise _bad(f"{name} must be a whole number.")
        return value
    if kind == "boolean":
        if not isinstance(value, bool):
            raise _bad(f"{name} must be true or false.")
        return value
    # object-ids
    if not isinstance(value, list) or not value:
        raise _bad(f"{name} must be a list with at least one object id.")
    if len(value) > MAX_IDS:
        raise _bad(f"{name} may hold at most {MAX_IDS} ids.")
    if not all(isinstance(i, str) and i for i in value):
        raise _bad(f"{name} must hold object ids as text.")
    return list(dict.fromkeys(value))


def check_inputs(command: dict[str, Any], inputs: Any, action: str) -> dict[str, Any]:
    """The inputs as the manifest names them: none missing, none extra, each of its declared type."""
    if inputs is None:
        inputs = {}
    if not isinstance(inputs, dict):
        raise _bad("inputs must be a list of names with values.")
    specs = {spec["name"]: spec for spec in command.get("inputs", [])}
    for name in inputs:
        if name not in specs:
            raise _bad(f"{name} is not an input of {action}.")
    checked: dict[str, Any] = {}
    for name, spec in specs.items():
        value = inputs.get(name)
        if value is None:
            if spec["required"]:
                raise _bad(f"{action} needs {name}.")
            continue
        checked[name] = _typed(value, spec["type"], name)
    return checked


# ----- the Extension's module -----


def _module_file(folder: Path, manifest: dict[str, Any]) -> tuple[Path, bool]:
    python = manifest["python"]
    root = folder.resolve()
    base = (folder / python["folder"]).resolve()
    if base != root and root not in base.parents:
        raise ActionError("failed", f"The Python folder of {manifest['id']} is outside its own folder.")
    package = base / python["module"] / "__init__.py"
    if package.is_file():
        return package, True
    single = base / f"{python['module']}.py"
    if single.is_file():
        return single, False
    raise ActionError("failed", f"The Extension {manifest['id']} has no Python module called {python['module']}.")


def _import(folder: Path, manifest: dict[str, Any]) -> ModuleType:
    file, is_package = _module_file(folder, manifest)
    path_text = str(file)
    with _lock:
        module = _modules.get(path_text)
        if module is not None:
            return module
        name = f"sthyra_extension_{manifest['id'].replace('-', '_')}_{hashlib.sha256(path_text.encode('utf-8')).hexdigest()[:12]}"
        spec = importlib.util.spec_from_file_location(
            name, file, submodule_search_locations=[str(file.parent)] if is_package else None)
        if spec is None or spec.loader is None:
            raise ActionError("failed", f"The Extension {manifest['id']} could not be loaded in Max.")
        # An Extension that wraps a studio script imports that script's own package from beside it.
        home = str(file.parent.parent if is_package else file.parent)
        if home not in sys.path:
            sys.path.append(home)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        try:
            spec.loader.exec_module(module)
        except Exception:
            sys.modules.pop(name, None)
            raise ActionError("failed", f"The Extension {manifest['id']} could not be loaded in Max.") from None
        _modules[path_text] = module
        return module


def _function(folder: Path, manifest: dict[str, Any], command_id: str) -> Callable[..., Any]:
    table = getattr(_import(folder, manifest), "COMMANDS", None)
    func = table.get(command_id) if isinstance(table, dict) else None
    if not callable(func):
        raise ActionError("unknown-action", f"The Extension {manifest['id']} does not offer {command_id} in Max.")
    return func


# ----- what a command reaches the scene through -----


def value_of(row: dict[str, Any], prop: str) -> str | None:
    """A property of an object row as text. The name and the layer are the row's own unless a write set them as props."""
    props = row.get("props") or {}
    if prop == "Name":
        return str(props.get("Name", row.get("name")))
    if prop == "Layer":
        return str(row.get("layer"))
    value = props.get(prop)
    return None if value is None else str(value)


def _vec(value: Any, name: str) -> list[float] | None:
    if value is None:
        return None
    if not isinstance(value, (list, tuple)) or len(value) != 3 or not all(is_number(v) for v in value):
        raise _bad(f"{name} must be three numbers: x, y, z.")
    return [float(v) for v in value]


class ExtensionContext:
    """The scene as an Extension Command sees it: by object id, with a Change Record of every write it makes."""

    def __init__(self, scene: SceneApi, action: str, level: str) -> None:
        self._scene = scene
        self.action = action
        self.level = level
        self.change_record: list[dict[str, Any]] = []
        self.created: list[dict[str, str]] = []
        self.messages: list[str] = []
        self.files_created: list[str] = []
        self._made: set[str] = set()

    # reads

    def summary(self) -> dict[str, Any]:
        return self._scene.summary()

    def objects(self, ids: list[str] | str) -> list[dict[str, Any]]:
        return self._scene.get_objects(self._ids(ids))

    def object(self, object_id: str) -> dict[str, Any]:
        return self.objects([object_id])[0]

    def list_objects(self, offset: int = 0, limit: int = PAGE, search: str | None = None,
                     layer: str | None = None) -> dict[str, Any]:
        return self._scene.list_objects(max(0, int(offset)), max(0, min(PAGE, int(limit))), search, layer)

    def all_objects(self, search: str | None = None, layer: str | None = None) -> list[dict[str, Any]]:
        """Every matching object, read a page at a time, never the whole scene in one call."""
        rows: list[dict[str, Any]] = []
        while True:
            page = self._scene.list_objects(len(rows), PAGE, search, layer)
            rows.extend(page["rows"])
            if not page["rows"] or len(rows) >= page["total"]:
                return rows

    def layers(self) -> list[dict[str, Any]]:
        """Each layer with its number of objects."""
        return list(self._scene.list_objects(0, 1, None, None)["layers"])

    def value(self, object_id: str, prop: str) -> str | None:
        return value_of(self.object(object_id), prop)

    def material(self, name: str) -> dict[str, Any]:
        return self._scene.material_details(name)

    def cameras(self) -> list[dict[str, Any]]:
        return self._scene.cameras()

    def lights(self) -> list[dict[str, Any]]:
        return self._scene.lights()

    def render_settings(self) -> dict[str, Any]:
        return self._scene.render_settings()

    def dependencies(self) -> list[dict[str, Any]]:
        return self._scene.dependencies()

    def selection(self) -> list[str]:
        return self._scene.selection()

    @contextmanager
    def selected(self, ids: list[str] | str) -> Iterator[list[str]]:
        """For a studio script that acts on the selection: select exactly these objects, then put the artist's back."""
        targets = self._ids(ids)
        self._scene.get_objects(targets)
        select = getattr(self._scene, "select", None)
        if not callable(select):
            # [box] Appendix A point 2: PymxsSceneApi needs select(ids) (rt.select of the nodes by handle) before an
            # Extension that reads the selection can run in real Max.
            raise ActionError("failed", f"{self.action} needs the selection set for it, and this scene cannot do that.")
        before = self._scene.selection()
        select(targets)
        try:
            yield list(targets)
        finally:
            select(before)

    # writes, each recorded with its value before and after

    def set_property(self, ids: list[str] | str, prop: str, value: Any) -> None:
        targets, text = self._ids(ids), as_text(value, "value")
        if not isinstance(prop, str) or not prop.strip():
            raise _bad("The property must be named.")
        self._may_change(targets)
        before = {r["id"]: value_of(r, prop) for r in self._scene.get_objects(targets)}
        self._scene.set_property(targets, prop, text)
        for row in self._scene.get_objects(targets):
            self._record(row["id"], prop, before[row["id"]], value_of(row, prop))

    def assign_material(self, ids: list[str] | str, material: str) -> None:
        targets = self._ids(ids)
        self._may_change(targets)
        before = self._scene.assign_material(targets, str(material))
        for object_id in targets:
            self._record(object_id, "Material", before.get(object_id), str(material))

    def transform(self, ids: list[str] | str, position: Any = None, rotation: Any = None, scale: Any = None) -> None:
        targets = self._ids(ids)
        given = {"Position": _vec(position, "position"), "Rotation": _vec(rotation, "rotation"), "Scale": _vec(scale, "scale")}
        if all(v is None for v in given.values()):
            raise _bad("A move needs a position, a rotation or a scale.")
        self._may_change(targets)
        before = self._scene.set_transform(targets, given["Position"], given["Rotation"], given["Scale"])
        for row in self._scene.get_objects(targets):
            for prop, vector in given.items():
                if vector is not None:
                    self._record(row["id"], prop, before[row["id"]].get(prop), value_of(row, prop))

    def add_modifier(self, ids: list[str] | str, modifier_class: str, values: dict[str, Any] | None = None) -> dict[str, str]:
        targets = self._ids(ids)
        self._may_change(targets)
        before = {r["id"]: ", ".join(r.get("modifiers") or []) for r in self._scene.get_objects(targets)}
        added = self._scene.add_modifier(targets, str(modifier_class), {str(k): as_text(v, k) for k, v in (values or {}).items()})
        for row in self._scene.get_objects(targets):
            self._record(row["id"], "Modifiers", before[row["id"]], ", ".join(row.get("modifiers") or []))
        return added

    def set_layer(self, ids: list[str] | str, layer: str) -> None:
        targets = self._ids(ids)
        self._may_change(targets)
        existed = self._has_layer(layer)
        before = self._scene.set_layer(targets, str(layer))
        if not existed:
            self._made_one("layer", str(layer), str(layer))
        for object_id in targets:
            self._record(object_id, "Layer", before.get(object_id), str(layer))

    def set_aside(self, ids: list[str] | str) -> None:
        """Out of the working view onto the hidden, frozen Sthyra layer. Nothing is deleted."""
        self.set_layer(ids, SET_ASIDE_LAYER)

    def set_render_setting(self, prop: str, value: Any) -> None:
        if self.level != "change":
            self._refuse_write()
        text = as_text(value, "value")
        old = self._scene.set_render_setting(str(prop), text)
        self.change_record.append({"object": RENDER_SETTINGS, "property": str(prop), "before": old, "after": text})

    # new things: allowed for Add and Change

    def create_layer(self, name: str) -> str:
        self._may_create()
        made = self._scene.create_layer(str(name))
        self._made_one("layer", made, made)
        return made

    def create_object(self, name: str, shape: str, position: Any, size: Any = None, layer: str | None = None) -> str:
        self._may_create()
        if shape not in PRIMITIVES:
            raise _bad(f"shape must be one of: {', '.join(PRIMITIVES)}.")
        new_layer = layer is not None and not self._has_layer(layer)
        object_id = self._scene.create_object(str(name), str(shape), _vec(position, "position") or [0.0] * 3,
                                              _vec(size, "size") or [100.0, 100.0, 100.0], layer)
        if new_layer and layer is not None:
            self._made_one("layer", layer, layer)
        self._made_one("object", object_id, str(name))
        return object_id

    def create_light(self, name: str, light_type: str, position: Any, props: dict[str, Any] | None = None) -> str:
        self._may_create()
        object_id = self._scene.create_light(str(name), str(light_type), _vec(position, "position") or [0.0] * 3,
                                             {str(k): as_text(v, k) for k, v in (props or {}).items()})
        self._made_one("object", object_id, str(name))
        return object_id

    def create_camera(self, name: str, camera_type: str, position: Any, props: dict[str, Any] | None = None) -> str:
        self._may_create()
        object_id = self._scene.create_camera(str(name), str(camera_type), _vec(position, "position") or [0.0] * 3,
                                              {str(k): as_text(v, k) for k, v in (props or {}).items()})
        self._made_one("object", object_id, str(name))
        return object_id

    def create_material(self, name: str, material_class: str = "Physical Material", values: dict[str, Any] | None = None) -> str:
        self._may_create()
        made = self._scene.create_material(str(name), str(material_class), {str(k): as_text(v, k) for k, v in (values or {}).items()})
        self._made_one("material", made, made)
        return made

    # words for the artist, files, failure

    def say(self, text: str) -> None:
        if len(self.messages) < MAX_MESSAGES:
            self.messages.append(str(text)[:MAX_MESSAGE])

    def file_created(self, path: str) -> None:
        self.files_created.append(str(path))

    def fail(self, message: str) -> None:
        """Stop the command: its undo group is cancelled and the message reaches the artist."""
        raise ActionError("failed", str(message)[:MAX_MESSAGE])

    # inside

    def _ids(self, ids: list[str] | str) -> list[str]:
        items = [ids] if isinstance(ids, str) else ids
        if not isinstance(items, (list, tuple)) or not items or not all(isinstance(i, str) and i for i in items):
            raise _bad("Objects are named by their ids, as text.")
        if len(items) > MAX_IDS:
            raise _bad(f"A command may name at most {MAX_IDS} objects at once.")
        return list(dict.fromkeys(items))

    def _has_layer(self, name: str) -> bool:
        return any(layer["name"] == name for layer in self.layers())

    def _refuse_write(self) -> None:
        if self.level == "look":
            raise ActionError("failed", f"{self.action} is a Look command, so it cannot change the scene.")
        raise ActionError("failed", f"{self.action} is an Add command, so it cannot change what was already in the scene.")

    def _may_change(self, ids: list[str]) -> None:
        if self.level == "look" or (self.level == "add" and any(i not in self._made for i in ids)):
            self._refuse_write()

    def _may_create(self) -> None:
        if self.level == "look":
            self._refuse_write()

    def _made_one(self, kind: str, ident: str, name: str) -> None:
        if kind == "object":
            self._made.add(ident)
        self.created.append({"kind": kind, "id": ident, "name": name})

    def _record(self, object_id: str, prop: str, before: str | None, after: str | None) -> None:
        # A value set on something this command made is part of making it, not a Change to what was there.
        if object_id not in self._made:
            self.change_record.append({"object": object_id, "property": prop, "before": before, "after": after})

    def result(self, value: Any) -> dict[str, Any]:
        return {"succeeded": True, "created": list(self.created), "changeRecord": list(self.change_record),
                "messages": list(self.messages), "filesCreated": list(self.files_created), "value": value}


# ----- one run -----


def _json_value(answer: Any, action: str) -> Any:
    try:
        return json.loads(json.dumps(answer, allow_nan=False))
    except (TypeError, ValueError, RecursionError):
        raise ActionError("failed", f"{action} answered with something Max cannot put into words.") from None


def run(scene: SceneApi, values: dict[str, Any]) -> dict[str, Any]:
    """`extension.run`: {extension, command, inputs} -> the common result. Called inside one undo group."""
    for key in values:
        if key not in ("extension", "command", "inputs"):
            raise _bad(f"{key} is not a value of extension.run.")
    extension_id, command_id = values.get("extension"), values.get("command")
    if not isinstance(extension_id, str) or not _ID.match(extension_id):
        raise _bad("extension must be the id of an Extension.")
    if not isinstance(command_id, str) or not _ID.match(command_id):
        raise _bad("command must be the id of one of its commands.")
    folder, manifest = find(extension_id, scene)
    command = _command(manifest, command_id)
    action = f"{extension_id}.{command_id}"
    inputs = check_inputs(command, values.get("inputs"), action)
    func = _function(folder, manifest, command_id)
    ctx = ExtensionContext(scene, action, command["level"])
    try:
        answer = func(ctx, inputs)
    except ActionError as err:
        raise ActionError(err.code if err.code in EXTENSION_CODES else "failed", err.message) from None
    except Exception:
        raise ActionError("failed", f"{action} did not finish in Max, and its undo step was cancelled.") from None
    return ctx.result(_json_value(answer, action))
