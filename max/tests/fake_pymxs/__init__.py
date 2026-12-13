"""A minimal stand-in for the `pymxs` module: it records every call and answers from a small table.

It is enough to run each PymxsSceneApi method once and check which calls were made. It proves nothing
about real Max; the `[box]` markers in sthyra_max/pymxs_scene.py say what the workstation must prove.
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Any

NODE_CLASSES = {"Box": "geometry", "Sphere": "geometry", "Cylinder": "geometry", "Cone": "geometry", "Plane": "geometry",
                "Torus": "geometry", "Free_Area": "light", "Target_Area": "light", "VRayLight": "light",
                "Targetcamera": "camera", "Freecamera": "camera", "Physical_Camera": "camera"}
MATERIAL_CLASSES = ("PhysicalMaterial", "VRayMtl")
MODIFIER_CLASSES = ("Bevel", "Turbosmooth", "Shell")
SUPER = {"geometry": "GeometryClass", "light": "light", "camera": "camera", "helper": "helper"}


class P3:
    def __init__(self, x: float = 0.0, y: float = 0.0, z: float = 0.0) -> None:
        self.x, self.y, self.z = x, y, z

    def __eq__(self, other: object) -> bool:
        return isinstance(other, P3) and (self.x, self.y, self.z) == (other.x, other.y, other.z)

    def __repr__(self) -> str:
        return f"P3({self.x}, {self.y}, {self.z})"


class Color:
    def __init__(self, r: float, g: float, b: float) -> None:
        self.r, self.g, self.b = r, g, b


class Thing:
    """A material, modifier, renderer or bitmap: a name, a class name and named properties."""

    def __init__(self, calls: list, cls: str, name: str = "", props: dict[str, Any] | None = None, **extra: Any) -> None:
        object.__setattr__(self, "_calls", calls)
        self.cls, self.name, self.props = cls, name, dict(props or {})
        for key, value in extra.items():
            setattr(self, key, value)


class Node:
    def __init__(self, calls: list, handle: int, name: str, kind: str, cls: str, layer: "Layer", **fields: Any) -> None:
        object.__setattr__(self, "_calls", calls)
        self.handle, self.name, self.kind, self.cls, self.layer = handle, name, kind, cls, layer
        self.position, self.rotation, self.scale = P3(), P3(), P3(1, 1, 1)
        self.parent, self.material, self.modifiers = None, None, []
        self.min, self.max = P3(-1, -1, -1), P3(1, 1, 1)
        self.verts, self.faces = 8, 12
        self.props: dict[str, Any] = {}
        self.userprops: dict[str, str] = {}
        self.on = True
        for key, value in fields.items():
            setattr(self, key, value)

    @property
    def baseObject(self) -> "Node":
        return self

    def __setattr__(self, key: str, value: Any) -> None:
        if key in ("position", "rotation", "scale", "material") and "_calls" in self.__dict__ and key in self.__dict__:
            self._calls.append(("set", self.name, key, value))
        object.__setattr__(self, key, value)


class Layer:
    def __init__(self, calls: list, name: str) -> None:
        self._calls, self.name, self.isHidden, self.isFrozen = calls, name, False, False

    def addNode(self, node: Node) -> None:
        self._calls.append(("layer.addNode", self.name, node.name))
        node.layer = self


class LayerManager:
    def __init__(self, calls: list) -> None:
        self._calls = calls
        self.layers = [Layer(calls, "0")]

    @property
    def count(self) -> int:
        return len(self.layers)

    def getLayer(self, i: int) -> Layer:
        return self.layers[i]

    def getLayerFromName(self, name: str) -> Layer | None:
        return next((layer for layer in self.layers if layer.name == name), None)

    def newLayerFromName(self, name: str) -> Layer:
        self._calls.append(("LayerManager.newLayerFromName", name))
        layer = Layer(self._calls, name)
        self.layers.append(layer)
        return layer


class Objects(list):
    @property
    def count(self) -> int:
        return len(self)


class Runtime:
    GeometryClass, Light, camera, undefined = "GeometryClass", "light", "camera", None

    def __init__(self, calls: list, pymxs: "FakePymxs") -> None:
        self._calls, self._pymxs = calls, pymxs
        self.LayerManager = LayerManager(calls)
        self.objects = Objects()
        self.selection: list[Node] = []
        self.currentMaterialLibrary: list[Thing] = []
        self.renderers = type("Renderers", (), {})()
        self.renderers.current = Thing(calls, "V_Ray_GPU", "renderer", {"max_depth": 5, "gi_on": True})
        self.maxFileName, self.maxFilePath, self.renderWidth, self.renderHeight = "town.max", "C:/work/", 1920, 1080
        self.units = type("Units", (), {"SystemType": "Centimeters"})()
        self.IDisplayGamma = type("Gamma", (), {"gamma": 2.2})()
        self.maxOps = type("MaxOps", (), {"getNodeByHandle": lambda _s, h: next((n for n in self.objects if n.handle == h), None)})()
        self.gw = type("Gw", (), {"getViewportDib": lambda _s: self._bitmap()})()
        self.callbacks = type("Callbacks", (), {"addScript": lambda _s, *a, **k: calls.append(("callbacks.addScript", a, k))})()
        self.ATSOps = ATS(calls, self)
        self.existing_files: set[str] = set()
        self.merge_result: list[Node] = []
        self.library_files: dict[str, list[Thing]] = {}
        self.save_required = False
        self._next_handle = 100

    # The scene's table: tests add objects with this.
    def add_node(self, name: str, kind: str = "geometry", cls: str = "Box", layer: str = "0", **fields: Any) -> Node:
        self._next_handle += 1
        lay = self.LayerManager.getLayerFromName(layer) or self.LayerManager.newLayerFromName(layer)
        node = Node(self._calls, self._next_handle, name, kind, cls, lay, **fields)
        self.objects.append(node)
        return node

    def _bitmap(self) -> Thing:
        return Thing(self._calls, "Bitmap", width=640, height=360, filename="")

    def __getattr__(self, name: str) -> Any:
        if name in NODE_CLASSES:
            def make_node(**kw: Any) -> Node:
                self._calls.append((name, dict(kw)))
                pos =kw.pop("pos", P3())
                node = self.add_node(kw.pop("name", name), NODE_CLASSES[name], name, "0", position=pos)
                node.props.update(kw)
                if NODE_CLASSES[name] == "light":
                    node.props.update({"multiplier": 1.0, "on": True})
                return node
            return make_node
        if name in MATERIAL_CLASSES:
            def make_material(**kw: Any) -> Thing:
                self._calls.append((name, kw))
                return Thing(self._calls, name, kw.get("name", ""), {"roughness": 0.5, "metalness": 0.0})
            return make_material
        if name in MODIFIER_CLASSES:
            def make_modifier(**kw: Any) -> Thing:
                self._calls.append((name, kw))
                return Thing(self._calls, name, name, {"amount": 1.0})
            return make_modifier
        raise AttributeError(name)

    # ----- the calls the adapter makes -----
    def _log(self, name: str, *args: Any, **kw: Any) -> None:
        self._calls.append((name, args, kw) if kw else (name, args))

    def maxVersion(self) -> list[int]:
        return [25000, 0, 0]

    def getSaveRequired(self) -> bool:
        return self.save_required

    def superClassOf(self, node: Node) -> str:
        return SUPER[node.kind]

    def classOf(self, thing: Any) -> str:
        return thing.cls

    @property
    def sceneMaterials(self) -> list[Thing]:
        return [m for m in {id(n.material): n.material for n in self.objects if n.material is not None}.values()]

    def quatToEuler(self, rotation: P3) -> P3:
        return rotation

    def eulerAngles(self, x: float, y: float, z: float) -> P3:
        return P3(x, y, z)

    def Point3(self, x: float, y: float, z: float) -> P3:
        return P3(x, y, z)

    def Array(self, *items: Any) -> list:
        return list(items)

    def Name(self, text: str) -> str:
        return "#" + text

    def getPolygonCount(self, node: Node) -> P3:
        return P3(node.faces, node.verts, 0)

    def getUserProp(self, node: Node, key: str) -> str | None:
        return node.userprops.get(key)

    def setUserProp(self, node: Node, key: str, value: str) -> None:
        self._log("setUserProp", node.name, key, value)
        node.userprops[key] = value

    def _props(self, thing: Any) -> dict[str, Any]:
        return thing.props

    def isProperty(self, thing: Any, key: str) -> bool:
        return thing is not None and key in thing.props

    def getProperty(self, thing: Any, key: str) -> Any:
        return thing.props[key]

    def getPropNames(self, thing: Any) -> list[str]:
        return list(thing.props)

    def setProperty(self, thing: Any, key: str, value: Any) -> None:
        self._log("setProperty", getattr(thing, "name", "?"), key, value)
        thing.props[key] = value

    def addModifier(self, node: Node, mod: Thing) -> None:
        self._log("addModifier", node.name, mod.name)
        node.modifiers.append(mod)

    def deleteModifier(self, node: Node, mod: Thing) -> None:
        self._log("deleteModifier", node.name, mod.name)
        node.modifiers.remove(mod)

    def doesFileExist(self, path: str) -> bool:
        return path in self.existing_files or os.path.exists(path)

    def select(self, nodes: list[Node]) -> None:
        self._log("select", [n.name for n in nodes])
        self.selection = list(nodes)

    def clearSelection(self) -> None:
        self._log("clearSelection")
        self.selection = []

    def mergeMaxFile(self, path: str, *options: str) -> bool:
        self._log("mergeMaxFile", path, *options)
        for node in self.merge_result:
            self.objects.append(node)
        self.selection = list(self.merge_result)
        return True

    def saveMaxFile(self, path: str, **kw: Any) -> bool:
        self._log("saveMaxFile", path, **kw)
        with open(path, "wb") as handle:
            handle.write(b"x" * 2048)
        return True

    def loadMaxFile(self, path: str, **kw: Any) -> bool:
        self._log("loadMaxFile", path, **kw)
        self.maxFileName = os.path.basename(path)
        return True

    def render(self, **kw: Any) -> None:
        self._log("render", **kw)

    def save(self, bitmap: Thing) -> None:
        self._log("save", bitmap.filename)

    def close(self, bitmap: Thing) -> None:
        self._log("close", bitmap.filename)

    def MaterialLibrary(self, *mats: Thing) -> list[Thing]:
        return list(mats)

    def saveTempMaterialLibrary(self, library: list[Thing], dest: str) -> None:
        self._log("saveTempMaterialLibrary", [m.name for m in library], dest)
        with open(dest, "wb") as handle:
            handle.write(b"lib")
        self.library_files[dest] = list(library)

    def loadTempMaterialLibrary(self, file: str) -> list[Thing]:
        self._log("loadTempMaterialLibrary", file)
        return self.library_files.get(file, [])

    def execute(self, text: str) -> None:
        self._log("execute", text)


class ATS:
    def __init__(self, calls: list, rt: Runtime) -> None:
        self._calls, self._rt = calls, rt
        self.files: dict[str, list[Node]] = {}

    def Refresh(self) -> None:
        self._calls.append(("ATSOps.Refresh",))

    def GetFiles(self, out: list) -> None:
        self._calls.append(("ATSOps.GetFiles",))
        out.extend(self.files)

    def GetDependentNodes(self, path: str) -> list[Node]:
        return list(self.files.get(path, []))

    def ClearSelection(self) -> None:
        self._calls.append(("ATSOps.ClearSelection",))

    def SelectFiles(self, pattern: str) -> None:
        self._calls.append(("ATSOps.SelectFiles", pattern))

    def SetPathOnSelection(self, folder: str) -> None:
        self._calls.append(("ATSOps.SetPathOnSelection", folder))


class FakePymxs:
    """What `import pymxs` gives: `.runtime` and `.undo`. Every call lands in `.calls`."""

    def __init__(self) -> None:
        self.calls: list[tuple] = []
        self.runtime = Runtime(self.calls, self)

    @contextmanager
    def undo(self, state: bool, label: str = ""):
        self.calls.append(("pymxs.undo", state, label))
        try:
            yield
        finally:
            self.calls.append(("pymxs.undo.exit", label))

    def names(self) -> list[str]:
        return [c[0] for c in self.calls]
