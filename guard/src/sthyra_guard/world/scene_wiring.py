"""The stand-in's part of a world: its scenes on disk, and the Max link the Guard reaches them through.

`scene_sink` is called once when a world is written. Each Max window of the world gets one scene file under the
stand-in folder (`<data>/stand-in/max/scenes/<window id>.json`, the `MemorySceneApi.to_dict` format): the world's scene
rows of the Project the window is attached to, the materials those rows and the studio name, and nothing else. A
manifest beside them lists the windows and the world's Free Scripts.

`max_link_for` is called every time a Guard is loaded in stand-in or test mode. It builds `StandInMaxLink` from the
manifest, with one instance per Max window under the window's own id, and answers it as C3 says (TypedDict results,
not the stand-in's dataclasses). Then, on the Guard just loaded:
- the scene is read once for every attached Project, so a window that starts busy still has a scene to show;
- each window's selection is the Guard's record of it;
- a locked object with no fingerprint gets one from the stand-in (`fingerprint_of` of its live row). A fingerprint
  the world recorded is kept, so a locked object the world records as moved still reads as moved;
- each window's state and whether 3ds Max runs are put on the stand-in, so a window the Guard calls busy answers busy;
- `demo.*` reaches the stand-in's faults through `core.max_area.StandInControls`;
- objects an area adds with `k.add_objects` are written into the stand-in's scene under the Guard's ids.

In stand-in mode (`serve`) the stand-in's scenes are written back to their files after every write, as if 3ds Max kept
running while the Guard restarted. Test worlds are never restarted, so they are not.

No world, no manifest: `max_link_for` answers None and the Guard has no Max link (the T3 worlds made with no sink).
"""

from __future__ import annotations

import dataclasses
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable

from ..config import GuardConfig
from ..core.max_area import STAND_IN
from ..core.rules import SET_ASIDE_LAYER, fingerprint_of
from ..jsonio import dumps, read_json, write_text_atomic
from ..storage import safe_name
from .loader import WorldScene, read_world

if TYPE_CHECKING:
    from ..kernel import GuardKernel

FOLDER = "max"
MANIFEST = "max.json"
MANIFEST_VERSION = 1
FIRST_PID = 41000
MATERIAL_CLASS = "VRayMtl"
STATES = ("connected", "busy", "dialog-waiting", "not-responding")


def _root(config: GuardConfig) -> Path:
    return config.stand_in_dir / FOLDER


# ---------------------------------------------------------------- the world's scene, onto disk
def _studio_materials(config: GuardConfig, rows: list[dict[str, Any]]) -> list[str]:
    """The materials a stand-in scene starts with: those its objects wear, those the world's Changes write, and the
    studio Library's. A material assign names one of these; 3ds Max refuses a material the scene does not have."""
    names: dict[str, None] = {}
    for row in rows:
        material = (row.get("props") or {}).get("Material")
        if isinstance(material, str) and material and material != "None":
            names[material] = None
    try:
        state = read_world(config.contract_dir)["state"]
    except (OSError, KeyError, ValueError):
        state = {}
    for change in state.get("changes") or []:
        for item in change.get("items") or []:
            if item.get("property") == "Material":
                for value in (item.get("before"), item.get("after")):
                    if isinstance(value, str) and value and value != "None":
                        names[value] = None
    for item in state.get("library") or []:
        if item.get("kind") == "material" and isinstance(item.get("name"), str):
            names[item["name"]] = None
    return list(names)


def _object_of(row: dict[str, Any]) -> dict[str, Any]:
    """A world scene row as a stand-in scene file object: props as text; vertices, faces, bbox and parent unknown."""
    props = {str(k): str(v) for k, v in (row.get("props") or {}).items()}
    return {
        "id": row["id"],
        "name": row.get("name") or row["id"],
        "layer": row.get("layer") or props.get("Layer") or "0",
        "kind": row.get("kind") or "geometry",
        "origin": row.get("origin") or "modelled",
        "props": props,
        "parent": None,
        "modifiers": [],
        "vertices": 0,
        "faces": 0,
        "bbox": [0.0] * 6,
        "data": {},
    }


def scene_file(window: dict[str, Any], rows: list[dict[str, Any]], materials: list[str], path: Path) -> dict[str, Any]:
    """One window's scene, in the `MemorySceneApi.to_dict` format. Its path is the file itself, so a save-as from 3ds
    Max lands beside it, never on the world's display path."""
    layers: dict[str, None] = {"0": None}
    for row in rows:
        layers[row.get("layer") or "0"] = None
    return {
        "v": 1,
        "file": {
            "fileName": window.get("fileName"),
            "path": str(path),
            "maxVersion": window.get("maxVersion") or "3ds Max 2026",
            "units": "Centimeters",
            "gamma": 2.2,
            "renderer": window.get("renderer") or "V-Ray 7",
        },
        "idCounter": 0,
        "layers": [
            {"name": name, "hidden": name == SET_ASIDE_LAYER, "frozen": name == SET_ASIDE_LAYER} for name in layers
        ],
        "materials": [{"name": name, "class": MATERIAL_CLASS, "values": {}, "maps": []} for name in materials],
        "objects": [_object_of(row) for row in rows],
        "renderSettings": {"renderer": window.get("renderer") or "V-Ray 7", "values": {}},
        "dependencies": [],
        "selection": [],
    }


def scene_sink(scene: WorldScene) -> None:
    """Writes the world's scene as the stand-in's scene files, one per Max window, and the manifest."""
    root = _root(scene.config)
    by_project: dict[str, list[dict[str, Any]]] = {}
    for row in scene.scene:
        by_project.setdefault(row.get("projectId"), []).append(row)
    materials = _studio_materials(scene.config, scene.scene)
    instances = []
    for n, window in enumerate(scene.max_windows):
        project_id = window.get("attachedToProjectId")
        rows = by_project.get(project_id, []) if project_id else []
        path = root / "scenes" / f"{safe_name(window['id'])}.json"
        write_text_atomic(path, dumps(scene_file(window, rows, materials, path)))
        instances.append({"id": window["id"], "pid": FIRST_PID + n, "scene_file": str(path)})
    free_scripts = [
        {"code": s["code"], "language": s.get("language", "maxscript"), "effects": list(s.get("effects") or [])}
        for s in scene.free_scripts
        if isinstance(s.get("code"), str)
    ]
    write_text_atomic(root / MANIFEST, dumps({"v": MANIFEST_VERSION, "instances": instances, "freeScripts": free_scripts}))


# ---------------------------------------------------------------- the Max link, as C3 says
def _plain(value: Any) -> Any:
    """The stand-in answers dataclasses; C3 answers plain dicts. One level down only: a call's value is already a
    fresh parse of the reply, so it is not copied again."""
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {f.name: _plain(getattr(value, f.name)) if f.name == "error" else getattr(value, f.name) for f in dataclasses.fields(value)}
    return value


class StandInLink:
    """C3 over `StandInMaxLink`: dict results, and the Guard's window ids for every instance."""

    def __init__(self, link: Any, root: Path, files: dict[str, str], *, persist: bool) -> None:
        self.standin = link
        self._root = root
        self._files = dict(files)
        self._persist = persist
        # A window launched after load answers under the stand-in's own id; the Guard knows it by its window id.
        self._to_standin: dict[str, str] = {}
        self._lock = threading.RLock()

    # ----- ids
    def standin_id(self, window_id: str) -> str:
        with self._lock:
            return self._to_standin.get(window_id, window_id)

    def _window_id(self, standin_id: str) -> str:
        with self._lock:
            for window_id, own in self._to_standin.items():
                if own == standin_id:
                    return window_id
        return standin_id

    def adopt(self, window_id: str, standin_id: str) -> None:
        with self._lock:
            self._to_standin[window_id] = standin_id

    def has(self, window_id: str) -> bool:
        try:
            self.standin.scene(self.standin_id(window_id))
        except KeyError:
            return False
        return True

    # ----- C3
    def instances(self) -> list[dict[str, Any]]:
        out = []
        for info in self.standin.instances():
            plain = _plain(info)
            plain["id"] = self._window_id(plain["id"])
            out.append(plain)
        return out

    def call(
        self,
        instance_id: str,
        action: str,
        values: dict[str, Any],
        *,
        undo_label: str | None = None,
        timeout_s: float = 130,
    ) -> dict[str, Any]:
        result = _plain(self.standin.call(self.standin_id(instance_id), action, values, undo_label=undo_label, timeout_s=timeout_s))
        if result.get("undo") == "committed":
            self.save(instance_id)
        return result

    def run_free_script(
        self, instance_id: str, language: str, code: str, *, undo_label: str, timeout_s: float = 600
    ) -> dict[str, Any]:
        result = _plain(
            self.standin.run_free_script(self.standin_id(instance_id), language, code, undo_label=undo_label, timeout_s=timeout_s)
        )
        if result.get("undo") == "committed":
            self.save(instance_id)
        return result

    def subscribe(self, listener: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        def forward(event: Any) -> None:
            plain = _plain(event)
            plain["instanceId"] = self._window_id(plain["instanceId"])
            listener(plain)

        return self.standin.subscribe(forward)

    def launch(self, scene_path: str) -> dict[str, Any]:
        return _plain(self.standin.launch(scene_path))

    # ----- the stand-in's scene files
    def save(self, window_id: str) -> None:
        """Stand-in mode only: the window's scene back to its file, as 3ds Max would still hold it after a restart."""
        if not self._persist:
            return
        path = self._files.get(window_id)
        if path is None:
            return
        scene = self.standin.scene(self.standin_id(window_id))
        write_text_atomic(Path(path), dumps(scene.to_dict()))


# ---------------------------------------------------------------- what the Guard asks of the stand-in
class _Controls:
    """`core.max_area.StandInControls` on the stand-in: `demo.*`, attaching, launching."""

    def __init__(self, k: GuardKernel, link: StandInLink) -> None:
        self._k = k
        self._link = link

    def attached(self, window_id: str) -> None:
        if self._link.has(window_id):
            self._link.standin.scene(self._link.standin_id(window_id)).select([])

    def set_connection(self, project_id: str, window_id: str, state: str) -> None:
        if self._link.has(window_id):
            self._link.standin.set_state(self._link.standin_id(window_id), state)

    def set_running(self, running: bool) -> None:
        self._link.standin.set_running(running)
        if running:
            # 3ds Max starts again: its windows come back connected.
            for window in self._k.state["maxWindows"]:
                if self._link.has(window["id"]):
                    self._link.standin.set_state(self._link.standin_id(window["id"]), "connected")

    def launched(self, window: dict[str, Any]) -> None:
        info = self._link.launch(window.get("path") or window.get("fileName") or "")
        self._link.adopt(window["id"], info["id"])

    def disturb(self, project_id: str, window_id: str | None, object_id: str) -> None:
        self._link.standin.disturb(object_id, self._link.standin_id(window_id) if window_id else None)
        if window_id:
            self._link.save(window_id)


def _scene_writer(link: StandInLink) -> Callable[[GuardKernel, str, list[dict[str, Any]]], list[dict[str, Any]]]:
    """`k.add_objects`' objects into the attached window's scene, under the Guard's own ids, as one undo step."""
    from sthyra_max.memory_scene import ObjectRec

    def write(k: GuardKernel, project_id: str, added: list[dict[str, Any]]) -> list[dict[str, Any]]:
        window_id = k.attached_instance(project_id)
        if window_id is None or not link.has(window_id):
            k._scene_cache.setdefault(project_id, []).extend(_object_of(o) for o in added)
            return added
        scene = link.standin.scene(link.standin_id(window_id))
        with scene.undo_group("Sthyra: add objects"):
            for o in added:
                rec = ObjectRec.from_dict(_object_of(o))
                scene._ensure_layer(rec.layer)
                scene._objects[rec.id] = rec
                scene._commit(lambda i=rec.id: scene._objects.pop(i, None))
        link.save(window_id)
        cached = k._scene_cache.get(project_id)
        if cached is not None:
            cached.extend(_object_of(o) for o in added)
        return added

    return write


# ---------------------------------------------------------------- at every load
def _warm(k: GuardKernel) -> None:
    for project in k.state["projects"]:
        if project.get("attachedScene") and k.attached_instance(project["id"]):
            k.objects(project["id"])


def _select_recorded(k: GuardKernel, link: StandInLink) -> None:
    for project_id, status in k.state["maxStatus"].items():
        window_id = k.attached_instance(project_id)
        if window_id is None or not link.has(window_id):
            continue
        names = set(((status or {}).get("selection") or {}).get("names") or [])
        ids = [o["id"] for o in k._scene_cache.get(project_id, []) if o.get("name") in names]
        link.standin.scene(link.standin_id(window_id)).select(ids)


def _fill_fingerprints(k: GuardKernel) -> None:
    for project_id, locked in k.state["lockedObjects"].items():
        missing = [object_id for object_id, entry in locked.items() if not (entry or {}).get("fingerprint")]
        if not missing:
            continue
        rows = {o["id"]: o for o in k._scene_cache.get(project_id, [])}
        for object_id in missing:
            row = rows.get(object_id)
            if row is not None:
                locked[object_id] = {"name": row.get("name"), "fingerprint": fingerprint_of(row)}


def _put_states(k: GuardKernel, link: StandInLink) -> None:
    for window in k.state["maxWindows"]:
        state = window.get("state")
        if state in STATES and state != "connected" and link.has(window["id"]):
            link.standin.set_state(link.standin_id(window["id"]), state)
    if not k.state["maxRunning"]:
        link.standin.set_running(False)


def max_link_for(config: GuardConfig, kernel: GuardKernel) -> StandInLink | None:
    """The stand-in for 3ds Max of this world, wired into the Guard just loaded. None when the world wrote no scene."""
    root = _root(config)
    manifest = read_json(root / MANIFEST, None)
    if not isinstance(manifest, dict) or manifest.get("v") != MANIFEST_VERSION:
        return None
    from sthyra_max.standin import StandInMaxLink

    specs = [
        {"id": i["id"], "pid": i.get("pid", FIRST_PID), "scene_file": i["scene_file"]}
        for i in manifest.get("instances") or []
        if Path(i.get("scene_file") or "").is_file()
    ]
    standin = StandInMaxLink(instances=specs, free_scripts=manifest.get("freeScripts") or [])
    link = StandInLink(standin, root, {s["id"]: s["scene_file"] for s in specs}, persist=config.mode == "stand-in")
    kernel.max_link = link  # type: ignore[assignment]
    kernel.runtime[STAND_IN] = _Controls(kernel, link)
    kernel.scene_writer = _scene_writer(link)
    _warm(kernel)
    _select_recorded(kernel, link)
    _fill_fingerprints(kernel)
    _put_states(kernel, link)
    return link


__all__ = ["StandInLink", "max_link_for", "scene_file", "scene_sink"]
