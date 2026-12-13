"""PymxsSceneApi: the scene as 3ds Max holds it, through `pymxs.runtime`.

Every method has the same result shape as MemorySceneApi. Only the shape of each call can be tested on the Mac,
against tests/fake_pymxs. Each method carries a `[box]` marker saying what the Windows workstation must prove.
Handles are the object ids: `str(node.handle)`. Nothing here moves work onto Max's main thread; the carrier does that.
"""

from __future__ import annotations

import os
import time
from contextlib import contextmanager
from typing import Any, Callable, Iterator

from .events import EVENT_KINDS, EventEmitter
from .memory_scene import PRIMITIVES, SET_ASIDE_LAYER, fmt_num, fmt_vec
from .scene_api import ActionError

LIGHT_PROPS = ("multiplier", "intensity", "color", "temperature", "on")
ORIGIN_KEY = "sthyra_origin"
# The Max callback that carries each of the stand-in's event kinds.
MAX_CALLBACKS = {"selection-changed": "selectionSetChanged", "file-opened": "filePostOpen",
                 "file-saved": "filePostSave", "scene-reset": "systemPostReset"}
LIGHT_CLASSES = {"Free Area": "Free_Area", "Target Area": "Target_Area", "Free Light": "Free_Light",
                 "Target Light": "Target_Light", "Free Sun": "Free_Sun", "V-Ray Light": "VRayLight", "VRayLight": "VRayLight"}
CAMERA_CLASSES = {"Target": "Targetcamera", "Free": "Freecamera", "Physical": "Physical_Camera", "V-Ray Physical": "VRayPhysicalCamera"}

_listeners = EventEmitter()


def fire(kind: str, detail: dict[str, Any] | None = None) -> None:
    """Called from the MAXScript text of a Max callback."""
    _listeners.emit(kind, detail)


class _Group:
    def __init__(self, label: str) -> None:
        self.label = label
        self.writes = 0


def _coerce(old: Any, value: str) -> Any:
    """Turn the text of a value into the kind the property already holds."""
    if isinstance(old, bool):
        return value.strip().lower() in ("true", "on", "yes", "1")
    if isinstance(old, int):
        try:
            return int(float(value))
        except ValueError:
            raise ActionError("bad-values", f"{value} is not a whole number.") from None
    if isinstance(old, float):
        try:
            return float(value)
        except ValueError:
            raise ActionError("bad-values", f"{value} is not a number.") from None
    return value


def _guess(value: str) -> Any:
    """A value for a property that does not exist yet: a number, a switch or text."""
    text = value.strip()
    if text.lower() in ("true", "false"):
        return text.lower() == "true"
    try:
        return float(text)
    except ValueError:
        return value


def _text(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return fmt_num(value)
    if hasattr(value, "r") and hasattr(value, "g") and hasattr(value, "b"):
        return fmt_vec([value.r, value.g, value.b])
    return str(value)


class PymxsSceneApi:
    def __init__(self, pymxs_module: Any = None) -> None:
        self._pymxs = pymxs_module
        self._group: _Group | None = None
        self._labels: list[str] = []
        self._hooked: dict[str, str] = {}

    # ----- plumbing -----

    @property
    def pymxs(self) -> Any:
        if self._pymxs is None:
            import pymxs  # only inside Max
            self._pymxs = pymxs
        return self._pymxs

    @property
    def rt(self) -> Any:
        return self.pymxs.runtime

    @property
    def pid(self) -> int:
        return os.getpid()

    def _wrote(self, count: int = 1) -> None:
        if self._group is not None:
            self._group.writes += count

    def _node(self, object_id: str) -> Any:
        try:
            node = self.rt.maxOps.getNodeByHandle(int(object_id))
        except (TypeError, ValueError):
            node = None
        if node is None:
            raise ActionError("unknown-object", f"There is no object with the id {object_id} in this scene.")
        return node

    def _nodes(self, ids: list[str]) -> list[Any]:
        return [self._node(i) for i in ids]

    def _layer(self, name: str, create: bool = False) -> Any:
        layer = self.rt.LayerManager.getLayerFromName(name)
        if layer is None and create:
            layer = self.rt.LayerManager.newLayerFromName(name)
            if name == SET_ASIDE_LAYER:
                layer.isHidden = True
                layer.isFrozen = True
            self._wrote()
        return layer

    def _material(self, name: str) -> Any:
        for mat in self.rt.sceneMaterials:
            if mat.name == name:
                return mat
        for mat in self.rt.currentMaterialLibrary:
            if mat.name == name:
                return mat
        return None

    def _kind(self, node: Any) -> str:
        rt = self.rt
        sup = rt.superClassOf(node)
        if sup == rt.GeometryClass:
            return "geometry"
        if sup == rt.Light:
            return "light"
        if sup == rt.camera:
            return "camera"
        return "helper"

    def _vec(self, point: Any) -> str:
        return fmt_vec([point.x, point.y, point.z])

    def _props(self, node: Any) -> dict[str, str]:
        rt = self.rt
        mat = node.material
        euler = rt.quatToEuler(node.rotation)
        props = {"Material": mat.name if mat is not None else "None", "Layer": node.layer.name,
                 "Position": self._vec(node.position), "Rotation": self._vec(euler),
                 "Scale": fmt_vec([node.scale.x * 100, node.scale.y * 100, node.scale.z * 100])}
        if self._kind(node) == "light":
            for key in LIGHT_PROPS:
                if rt.isProperty(node, key):
                    props[key] = _text(rt.getProperty(node, key))
        return props

    def _row(self, node: Any) -> dict[str, Any]:
        origin = self.rt.getUserProp(node, ORIGIN_KEY)
        parent = node.parent
        return {"id": str(node.handle), "name": node.name, "layer": node.layer.name, "kind": self._kind(node),
                "origin": str(origin) if origin is not None else "modelled", "props": self._props(node),
                "parent": str(parent.handle) if parent is not None else None,
                "modifiers": [m.name for m in node.modifiers]}

    def _mark_added(self, node: Any, origin: str = "added") -> str:
        self.rt.setUserProp(node, ORIGIN_KEY, origin)
        self._wrote()
        return str(node.handle)

    def _target(self, node: Any, prop: str) -> Any:
        """The thing that holds a named property: the object, its base object or its material."""
        rt = self.rt
        for holder in (node, node.baseObject, node.material):
            if holder is not None and rt.isProperty(holder, prop):
                return holder
        return None

    # ----- reads -----

    def summary(self) -> dict[str, Any]:
        # [box] 4.5: the summary's fields (units text, gamma, version number) read the way Stage 0's Max reports them.
        rt = self.rt
        version = rt.maxVersion()
        return {"fileName": rt.maxFileName or None, "path": (rt.maxFilePath + rt.maxFileName) if rt.maxFileName else None,
                "objectCount": rt.objects.count, "renderer": str(rt.classOf(rt.renderers.current)),
                "maxVersion": str(version[0]), "units": str(rt.units.SystemType), "gamma": fmt_num(rt.IDisplayGamma.gamma)}

    def list_objects(self, offset: int, limit: int, search: str | None, layer: str | None) -> dict[str, Any]:
        # [box] 4.5 / question 3: paging over thousands of objects stays fast; layer counts match Max's layer manager.
        needle = search.lower() if search else None
        counts: dict[str, int] = {}
        for i in range(self.rt.LayerManager.count):
            counts[self.rt.LayerManager.getLayer(i).name] = 0
        matched = []
        for node in self.rt.objects:
            name = node.layer.name
            counts[name] = counts.get(name, 0) + 1
            if (layer is None or name == layer) and (needle is None or needle in node.name.lower()):
                matched.append(node)
        return {"rows": [self._row(n) for n in matched[offset: offset + limit]], "total": len(matched),
                "layers": [{"name": n, "total": t} for n, t in counts.items()]}

    def get_objects(self, ids: list[str]) -> list[dict[str, Any]]:
        # [box] 4.5: handles from a saved Locked Set still find their objects after the scene is saved and reopened.
        return [self._row(n) for n in self._nodes(ids)]

    def selection(self) -> list[str]:
        # [box] 4.5: the selection read is the artist's current selection, in Max's order.
        return [str(n.handle) for n in self.rt.selection]

    def select(self, ids: list[str]) -> None:
        """Selects exactly these objects, for an Extension Command that acts on the selection (`ctx.selected`)."""
        nodes = self._nodes(ids)
        # [box] Appendix A point 2: `select` of the nodes found by handle replaces the selection with exactly them, and `clearSelection` empties it.
        if nodes:
            self.rt.select(nodes)
        else:
            self.rt.clearSelection()

    def material_details(self, name: str) -> dict[str, Any]:
        # [box] question 4: maps found through the material's texture slots match what Max's asset tracker lists.
        rt = self.rt
        mat = self._material(name)
        if mat is None:
            raise ActionError("unknown-object", f"There is no material called {name} in this scene.")
        values: dict[str, str] = {}
        for prop in rt.getPropNames(mat):
            key = str(prop)
            value = rt.getProperty(mat, key)
            if isinstance(value, (bool, int, float, str)) or hasattr(value, "r"):
                values[key] = _text(value)
        maps = []
        for prop in rt.getPropNames(mat):
            key = str(prop)
            texture = rt.getProperty(mat, key)
            path = getattr(texture, "filename", None)
            if isinstance(path, str) and path:
                maps.append({"slot": key, "path": path, "missing": not rt.doesFileExist(path)})
        return {"name": name, "class": str(rt.classOf(mat)), "values": values, "maps": maps}

    def cameras(self) -> list[dict[str, Any]]:
        # [box] 4.5: camera type names read the same as the Add action's type names.
        return [{"id": str(n.handle), "name": n.name, "type": str(self.rt.classOf(n))}
                for n in self.rt.objects if self._kind(n) == "camera"]

    def lights(self) -> list[dict[str, Any]]:
        # [box] 4.5: light properties vary by light class; Stage 0 lists which ones V-Ray and Physical lights expose.
        out = []
        for n in self.rt.objects:
            if self._kind(n) != "light":
                continue
            props = {k: v for k, v in self._props(n).items() if k in LIGHT_PROPS}
            out.append({"id": str(n.handle), "name": n.name, "type": str(self.rt.classOf(n)),
                        "on": bool(getattr(n, "on", True)), "props": props})
        return out

    def render_settings(self) -> dict[str, Any]:
        # [box] 4.5 / question 11: the settings listed for the installed V-Ray version.
        rt = self.rt
        current = rt.renderers.current
        values = {str(p): _text(rt.getProperty(current, str(p))) for p in rt.getPropNames(current)}
        return {"renderer": str(rt.classOf(current)), "values": values}

    def dependencies(self) -> list[dict[str, Any]]:
        # [box] question 8: the asset tracker's file list is complete on a heavy scene, including closed-scene reads.
        rt = self.rt
        rt.ATSOps.Refresh()
        files = rt.Array()
        rt.ATSOps.GetFiles(files)
        out = []
        for path in files:
            path = str(path)
            used = rt.ATSOps.GetDependentNodes(path)
            out.append({"path": path, "kind": "bitmap", "missing": not rt.doesFileExist(path),
                        "usedBy": [str(n.handle) for n in used or []]})
        return out

    def viewport_grab(self, dest: str) -> dict[str, Any]:
        # [box] 4.5: the viewport grab keeps the artist's viewport as it was and writes a picture of the active view.
        rt = self.rt
        bitmap = rt.gw.getViewportDib()
        bitmap.filename = dest
        rt.save(bitmap)
        rt.close(bitmap)
        return {"file": dest, "width": int(bitmap.width), "height": int(bitmap.height)}

    def region_render(self, dest: str, camera: str | None, region: list[float] | None, time_limit_s: float) -> dict[str, Any]:
        # [box] question 6: a region render of the camera's view can be started, timed and saved by script with V-Ray GPU,
        # and a render that passes the time limit can be stopped.
        rt = self.rt
        cam = None
        if camera is not None:
            cam = next((n for n in rt.objects if self._kind(n) == "camera" and camera in (str(n.handle), n.name)), None)
            if cam is None:
                raise ActionError("unknown-object", f"There is no camera called {camera} in this scene.")
        x0, y0, x1, y1 = region or [0.0, 0.0, 1.0, 1.0]
        width, height = rt.renderWidth, rt.renderHeight
        pixels = [round(x0 * width), round(y0 * height), round(x1 * width), round(y1 * height)]
        started = time.monotonic()
        rt.render(camera=cam, outputfile=dest, vfb=False, region=rt.Array(*pixels))
        seconds = round(time.monotonic() - started, 3)
        return {"file": dest, "seconds": seconds, "timedOut": seconds > time_limit_s}

    def fingerprints(self, ids: list[str] | None) -> dict[str, Any]:
        # [box] question 3: the fingerprint list (position, rotation, scale, counts, box, modifiers, parent) is stable
        # across a save and reopen, and the check is fast with thousands of objects.
        import hashlib
        import json
        rt = self.rt
        nodes = list(rt.objects) if ids is None else self._nodes(ids)
        prints: dict[str, str] = {}
        assignments: dict[str, str] = {}
        for node in nodes:
            counts = rt.getPolygonCount(node)
            props = self._props(node)
            parent = node.parent
            parts = [props["Position"], props["Rotation"], props["Scale"], int(counts.y), int(counts.x),
                     [fmt_num(v) for v in (node.min.x, node.min.y, node.min.z, node.max.x, node.max.y, node.max.z)],
                     [m.name for m in node.modifiers], str(parent.handle) if parent is not None else None]
            key = str(node.handle)
            prints[key] = hashlib.sha256(json.dumps(parts, separators=(",", ":")).encode("utf-8")).hexdigest()
            assignments[key] = props["Material"]
        return {"fingerprints": prints, "objectCount": rt.objects.count, "materialAssignments": assignments}

    def dirty(self) -> bool:
        # [box] 4.7: the scene's unsaved-changes flag is right after edits made by scripts or other add-ons in Max.
        return bool(self.rt.getSaveRequired())

    # ----- writes -----

    def create_material(self, name: str, material_class: str, values: dict[str, str]) -> str:
        # [box] question 4: a new material that no object uses stays alive until saved to a library file.
        rt = self.rt
        if self._material(name) is not None:
            raise ActionError("bad-values", f"A material called {name} is already in this scene.")
        factory = getattr(rt, material_class.replace(" ", "").replace("-", ""), None)
        if factory is None:
            raise ActionError("bad-values", f"Max has no material class called {material_class}.")
        mat = factory(name=name)
        for key, value in values.items():
            current = rt.getProperty(mat, key) if rt.isProperty(mat, key) else None
            rt.setProperty(mat, key, _coerce(current, value) if current is not None else _guess(value))
        rt.currentMaterialLibrary.append(mat)
        self._wrote()
        return name

    def create_light(self, name: str, light_type: str, position: list[float], props: dict[str, str]) -> str:
        # [box] 4.5: the light classes named by the Add action exist in the installed Max and V-Ray.
        rt = self.rt
        factory = getattr(rt, LIGHT_CLASSES.get(light_type, light_type.replace(" ", "_")), None)
        if factory is None:
            raise ActionError("bad-values", f"Max has no light type called {light_type}.")
        node = factory(name=name, pos=rt.Point3(*position))
        for key, value in props.items():
            if rt.isProperty(node, key):
                rt.setProperty(node, key, _coerce(rt.getProperty(node, key), value))
        return self._mark_added(node)

    def create_camera(self, name: str, camera_type: str, position: list[float], props: dict[str, str]) -> str:
        # [box] 4.5: the camera classes named by the Add action exist in the installed Max and V-Ray.
        rt = self.rt
        factory = getattr(rt, CAMERA_CLASSES.get(camera_type, camera_type.replace(" ", "_")), None)
        if factory is None:
            raise ActionError("bad-values", f"Max has no camera type called {camera_type}.")
        node = factory(name=name, pos=rt.Point3(*position))
        for key, value in props.items():
            if rt.isProperty(node, key):
                rt.setProperty(node, key, _coerce(rt.getProperty(node, key), value))
        return self._mark_added(node)

    def create_object(self, name: str, shape: str, position: list[float], size: list[float], layer: str | None) -> str:
        # [box] 4.5: each simple shape takes its size from the size list the way the stand-in's counts assume.
        rt = self.rt
        if shape not in PRIMITIVES:
            raise ActionError("bad-values", f"Max has no simple shape called {shape}.")
        target = self._layer(layer or "0", create=True)
        factory = getattr(rt, shape)
        sx, sy, sz = size
        sizes = {"Box": {"width": sx, "length": sy, "height": sz}, "Sphere": {"radius": sx / 2},
                 "Cylinder": {"radius": sx / 2, "height": sz}, "Cone": {"radius1": sx / 2, "radius2": 0, "height": sz},
                 "Plane": {"width": sx, "length": sy}, "Torus": {"radius1": sx / 2, "radius2": sx / 8}}
        node = factory(name=name, pos=rt.Point3(*position), **sizes[shape])
        target.addNode(node)
        return self._mark_added(node)

    def create_layer(self, name: str) -> str:
        # [box] 4.5: a layer made by script shows in the layer manager and survives a save.
        if self._layer(name) is not None:
            raise ActionError("bad-values", f"A layer called {name} is already in this scene.")
        self._layer(name, create=True)
        return name

    def merge_asset(self, path: str, layer: str) -> list[str]:
        # [box] 4.5: a merge brings in the file's objects, selects exactly those, and names that clash are renamed.
        rt = self.rt
        if not rt.doesFileExist(path):
            raise ActionError("bad-values", "That asset file does not exist.")
        target = self._layer(layer, create=True)
        before = [n for n in rt.selection]
        ok = rt.mergeMaxFile(path, rt.Name("select"), rt.Name("autoRenameDups"), rt.Name("renameMtlDups"))
        if not ok:
            raise ActionError("bad-values", "Max could not merge that asset file.")
        merged = [n for n in rt.selection]
        ids = []
        for node in merged:
            target.addNode(node)
            ids.append(self._mark_added(node, "merged"))
        rt.select(before)
        return ids

    def save_as(self, path: str) -> str:
        # [box] 4.5: Save As renames the open scene and clears its unsaved flag.
        self.rt.saveMaxFile(path, clearNeedSaveFlag=True, useNewFile=True)
        self._wrote()
        return path

    def save_copy(self, dest: str) -> dict[str, Any]:
        # [box] question 2: a copy saved without renaming the open scene, and how long it takes on a heavy scene.
        started = time.monotonic()
        self.rt.saveMaxFile(dest, clearNeedSaveFlag=False, useNewFile=False)
        seconds = round(time.monotonic() - started, 3)
        return {"file": dest, "bytes": os.path.getsize(dest) if os.path.exists(dest) else 0, "seconds": seconds}

    def open(self, path: str) -> str:
        # [box] question 1: opening a scene by script with no dialogs, on a scene that needs 170 GB or more.
        if not self.rt.doesFileExist(path):
            raise ActionError("bad-values", "That scene file does not exist.")
        self.rt.loadMaxFile(path, quiet=True)
        return str(self.rt.maxFileName)

    def assign_material(self, ids: list[str], material: str) -> dict[str, str]:
        # [box] 4.6: assigning keeps the old material alive long enough for the Change Record to save it to a file.
        rt = self.rt
        mat = None
        if material != "None":
            mat = self._material(material)
            if mat is None:
                raise ActionError("bad-values", f"There is no material called {material} in this scene.")
        nodes = self._nodes(ids)
        for node in nodes:
            if self._kind(node) != "geometry":
                raise ActionError("bad-values", f"{node.name} is not a shape, so it cannot take a material.")
        before: dict[str, str] = {}
        for node in nodes:
            old = node.material
            before[str(node.handle)] = old.name if old is not None else "None"
            node.material = mat if mat is not None else rt.undefined
            self._wrote()
        return before

    def set_property(self, ids: list[str], prop: str, value: str) -> dict[str, str | None]:
        # [box] 4.6: a property set by name reaches the same value the panel shows, for lights, materials and objects.
        if prop == "Layer":
            return dict(self.set_layer(ids, value))
        if prop == "Material":
            return dict(self.assign_material(ids, value))
        rt = self.rt
        nodes = self._nodes(ids)
        holders = []
        for node in nodes:
            holder = self._target(node, prop)
            if holder is None:
                raise ActionError("bad-values", f"{node.name} has no property called {prop}.")
            holders.append(holder)
        before: dict[str, str | None] = {}
        for node, holder in zip(nodes, holders):
            old = rt.getProperty(holder, prop)
            before[str(node.handle)] = _text(old)
            rt.setProperty(holder, prop, _coerce(old, value))
            self._wrote()
        return before

    def set_transform(self, ids: list[str], position: list[float] | None, rotation: list[float] | None,
                      scale: list[float] | None) -> dict[str, dict[str, str]]:
        # [box] 4.6: moving, turning and scaling by script use world units and degrees, and a parent's move carries children.
        rt = self.rt
        before: dict[str, dict[str, str]] = {}
        for node in self._nodes(ids):
            props = self._props(node)
            before[str(node.handle)] = {k: props[k] for k in ("Position", "Rotation", "Scale")}
            if position is not None:
                node.position = rt.Point3(*position)
            if rotation is not None:
                node.rotation = rt.eulerAngles(*rotation)
            if scale is not None:
                node.scale = rt.Point3(*[v / 100 for v in scale])
            self._wrote()
        return before

    def add_modifier(self, ids: list[str], modifier_class: str, values: dict[str, str]) -> dict[str, str]:
        # [box] 4.6: a modifier added on top of the stack, never collapsed, with a name that does not clash.
        rt = self.rt
        factory = getattr(rt, modifier_class.replace(" ", "_"), None)
        if factory is None:
            raise ActionError("bad-values", f"Max has no modifier called {modifier_class}.")
        added: dict[str, str] = {}
        for node in self._nodes(ids):
            taken = {m.name for m in node.modifiers}
            name, n = modifier_class, 1
            while name in taken:
                n += 1
                name = f"{modifier_class} {n}"
            mod = factory()
            mod.name = name
            for key, value in values.items():
                current = rt.getProperty(mod, key) if rt.isProperty(mod, key) else None
                rt.setProperty(mod, key, _coerce(current, value) if current is not None else _guess(value))
            rt.addModifier(node, mod)
            added[str(node.handle)] = name
            self._wrote()
        return added

    def remove_modifier(self, object_id: str, modifier_name: str) -> None:
        # [box] 4.6: removing a modifier by name puts the stack back exactly as it was before the Change.
        node = self._node(object_id)
        for mod in node.modifiers:
            if mod.name == modifier_name:
                self.rt.deleteModifier(node, mod)
                self._wrote()
                return
        raise ActionError("bad-values", f"{node.name} has no modifier called {modifier_name}.")

    def set_layer(self, ids: list[str], layer: str) -> dict[str, str]:
        # [box] 4.6: an object moved to the hidden, frozen Sthyra layer is still found by its handle and returns whole.
        nodes = self._nodes(ids)
        target = self._layer(layer, create=True)
        before: dict[str, str] = {}
        for node in nodes:
            before[str(node.handle)] = node.layer.name
            target.addNode(node)
            self._wrote()
        return before

    def relink(self, items: list[dict[str, str]]) -> list[dict[str, Any]]:
        # [box] question 10: a file path can be relinked by script and reversed, including a change of file name.
        rt = self.rt
        known = {d["path"]: d for d in self.dependencies()}
        for item in items:
            if item["from"] not in known:
                raise ActionError("bad-values", f"No file in this scene uses the path {item['from']}.")
            if os.path.basename(item["from"]) != os.path.basename(item["to"]):
                raise ActionError("bad-values", "A path can be relinked to another folder, but the file keeps its name.")
        changed = []
        for item in items:
            src, dst = item["from"], item["to"]
            rt.ATSOps.ClearSelection()
            rt.ATSOps.SelectFiles(src)
            rt.ATSOps.SetPathOnSelection(os.path.dirname(dst))
            rt.ATSOps.Refresh()
            self._wrote()
            changed.append({"from": src, "to": dst, "count": max(1, len(known[src]["usedBy"]))})
        return changed

    def set_render_setting(self, prop: str, value: str) -> str:
        # [box] 4.6 / question 11: a render setting written by name reads back the same on the installed V-Ray.
        rt = self.rt
        current = rt.renderers.current
        if not rt.isProperty(current, prop):
            raise ActionError("bad-values", f"There is no render setting called {prop}.")
        old = rt.getProperty(current, prop)
        rt.setProperty(current, prop, _coerce(old, value))
        self._wrote()
        return _text(old)

    def save_material_to_file(self, name: str, dest: str) -> str:
        # [box] question 4: a material saved to a library file comes back identical, maps included.
        rt = self.rt
        mat = self._material(name)
        if mat is None:
            raise ActionError("unknown-object", f"There is no material called {name} in this scene.")
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        library = rt.MaterialLibrary(mat)
        rt.saveTempMaterialLibrary(library, dest)
        return dest

    def load_material_from_file(self, file: str) -> str:
        # [box] question 4: the loaded material equals the one that was saved and keeps its name.
        rt = self.rt
        if not rt.doesFileExist(file):
            raise ActionError("bad-values", "That material file does not exist.")
        library = rt.loadTempMaterialLibrary(file)
        loaded = [m for m in library]
        if not loaded:
            raise ActionError("bad-values", "That file does not hold a material.")
        rt.currentMaterialLibrary.append(loaded[0])
        self._wrote()
        return str(loaded[0].name)

    # ----- undo and events -----

    @contextmanager
    def undo_group(self, label: str) -> Iterator[_Group]:
        # [box] question 9: one `pymxs.undo(True, label)` step, and a failed action cancelled with `max undo`
        # leaves the scene exactly as it was. Two sources describe this differently.
        if self._group is not None:
            yield self._group
            return
        group = _Group(label)
        self._group = group
        try:
            with self.pymxs.undo(True, label):
                yield group
        except BaseException:
            self._group = None
            if group.writes:
                self.rt.execute("max undo")
            raise
        self._group = None
        if group.writes:
            self._labels.append(label)
            del self._labels[: max(0, len(self._labels) - 100)]

    def undo_last(self) -> str | None:
        # [box] question 9: `max undo` takes back exactly the newest Sthyra step, and Max's list is not cleared under it.
        if not self._labels:
            return None
        label = self._labels.pop()
        self.rt.execute("max undo")
        return label

    def on(self, kind: str, callback: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        # [box] 4.8: the four Max callbacks fire on the artist's own actions and on Sthyra's, and are removed on exit.
        if kind not in EVENT_KINDS:
            raise ValueError(f"There is no event called {kind}.")
        if kind not in self._hooked:
            ident = f"sthyra_{kind.replace('-', '_')}"
            self.rt.callbacks.addScript(self.rt.Name(MAX_CALLBACKS[kind]),
                                        f'python.Execute "import sthyra_max.pymxs_scene as p; p.fire(\'{kind}\')"',
                                        id=self.rt.Name(ident))
            self._hooked[kind] = ident
        return _listeners.on(kind, callback)
