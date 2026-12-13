"""MemorySceneApi: a whole scene held in memory, loaded from and saved to a JSON scene file.

The undo group is a write journal: every write records how to put things back, and a cancelled group
runs those steps newest first, so nothing partial remains. Writes made outside a group (the stand-in's
`disturb`) are not journalled, the way an edit made by hand in Max is not part of a Typed Action.
"""

from __future__ import annotations

import hashlib
import json
import os
import struct
import time
import zlib
from contextlib import contextmanager
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from typing import Any, Callable, Iterator

from .events import EventEmitter
from .scene_api import ActionError
from .undo import UndoGroup, UndoStack

SET_ASIDE_LAYER = "Sthyra_Set_Aside"
SCENE_FILE_VERSION = 1

# Vertex and face counts of the simple objects the stand-in can create.
PRIMITIVES: dict[str, tuple[int, int]] = {
    "Box": (8, 12),
    "Sphere": (482, 960),
    "Cylinder": (74, 144),
    "Cone": (74, 144),
    "Plane": (4, 2),
    "Torus": (288, 576),
}

CORE_PROPS = ("Material", "Layer", "Position", "Rotation", "Scale")


class InjectedFailure(RuntimeError):
    """Raised by the stand-in's fault tools: a write that fails halfway."""


def fmt_num(value: float | int) -> str:
    """Shortest decimals, no trailing zeros, no exponent: 100.0 -> '100', 0.30 -> '0.3'."""
    text = format(Decimal(repr(float(value))), "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def fmt_vec(values: list[float] | tuple[float, ...]) -> str:
    return ", ".join(fmt_num(v) for v in values)


def parse_vec(text: str) -> list[float]:
    try:
        parts = [float(p) for p in text.split(",")]
    except ValueError:
        return [0.0, 0.0, 0.0]
    return parts if len(parts) == 3 else [0.0, 0.0, 0.0]


def write_png(path: Path, width: int, height: int, pixel: Callable[[int, int], tuple[int, int, int]]) -> None:
    """A small PNG with the standard library only."""
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            rows.extend(pixel(x, y))

    def chunk(tag: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)

    data = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(rows), 6))
        + chunk(b"IEND", b"")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


@dataclass
class ObjectRec:
    id: str
    name: str
    layer: str
    kind: str = "geometry"
    origin: str = "modelled"
    props: dict[str, str] = field(default_factory=dict)
    parent: str | None = None
    modifiers: list[dict[str, Any]] = field(default_factory=list)
    vertices: int = 0
    faces: int = 0
    bbox: list[float] = field(default_factory=lambda: [0.0] * 6)
    data: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id, "name": self.name, "layer": self.layer, "kind": self.kind, "origin": self.origin,
            "props": dict(self.props), "parent": self.parent,
            "modifiers": [dict(m) for m in self.modifiers], "vertices": self.vertices, "faces": self.faces,
            "bbox": list(self.bbox), "data": dict(self.data),
        }

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "ObjectRec":
        props = {str(k): str(v) for k, v in (raw.get("props") or {}).items()}
        layer = str(raw.get("layer") or props.get("Layer") or "0")
        props["Layer"] = layer
        props.setdefault("Material", "None")
        props.setdefault("Position", "0, 0, 0")
        props.setdefault("Rotation", "0, 0, 0")
        props.setdefault("Scale", "100, 100, 100")
        return cls(
            id=str(raw["id"]), name=str(raw.get("name", raw["id"])), layer=layer,
            kind=str(raw.get("kind", "geometry")), origin=str(raw.get("origin", "modelled")), props=props,
            parent=raw.get("parent"),
            modifiers=[{"name": str(m["name"]), "class": str(m.get("class", m["name"])), "values": dict(m.get("values") or {})}
                       for m in raw.get("modifiers") or []],
            vertices=int(raw.get("vertices", 0)), faces=int(raw.get("faces", 0)),
            bbox=[float(v) for v in raw.get("bbox") or [0.0] * 6], data=dict(raw.get("data") or {}),
        )


class MemorySceneApi:
    def __init__(self, data: dict[str, Any] | None = None, *, pid: int | None = None) -> None:
        self.pid = pid if pid is not None else os.getpid()
        self.events = EventEmitter()
        self._stack = UndoStack()
        self._group: UndoGroup | None = None
        self._fail_after: int | None = None
        self._load(data or {})

    # ----- loading and saving the JSON scene file -----

    @classmethod
    def from_file(cls, path: str | os.PathLike[str], *, pid: int | None = None) -> "MemorySceneApi":
        scene = cls(pid=pid)
        scene._read_file(Path(path))
        return scene

    def _read_file(self, path: Path) -> None:
        raw = json.loads(path.read_text(encoding="utf-8"), parse_constant=_reject_constant)
        if not isinstance(raw, dict):
            raise ActionError("bad-values", "That file is not a scene file.")
        self._load(raw)
        if not self._file["path"]:
            self._file["path"] = str(path)
        if not self._file["fileName"]:
            self._file["fileName"] = path.name

    def _load(self, raw: dict[str, Any]) -> None:
        f = raw.get("file") or {}
        self._file: dict[str, Any] = {
            "fileName": f.get("fileName"), "path": f.get("path"),
            "maxVersion": f.get("maxVersion", "2026"), "units": f.get("units", "Centimeters"),
            "gamma": f.get("gamma", 2.2),
        }
        rs = raw.get("renderSettings") or {}
        self._renderer: str = str(rs.get("renderer") or f.get("renderer") or "V-Ray 7")
        self._render_values: dict[str, str] = {str(k): str(v) for k, v in (rs.get("values") or {}).items()}
        self._layers: dict[str, dict[str, bool]] = {}
        for layer in raw.get("layers") or [{"name": "0"}]:
            self._layers[str(layer["name"])] = {"hidden": bool(layer.get("hidden")), "frozen": bool(layer.get("frozen"))}
        self._objects: dict[str, ObjectRec] = {}
        for item in raw.get("objects") or []:
            rec = ObjectRec.from_dict(item)
            self._objects[rec.id] = rec
            self._layers.setdefault(rec.layer, {"hidden": False, "frozen": False})
        self._materials: dict[str, dict[str, Any]] = {}
        for m in raw.get("materials") or []:
            self._materials[str(m["name"])] = {
                "class": str(m.get("class", "Physical Material")),
                "values": {str(k): str(v) for k, v in (m.get("values") or {}).items()},
                "maps": [{"slot": str(x["slot"]), "path": str(x["path"])} for x in m.get("maps") or []],
            }
        self._deps: dict[str, dict[str, Any]] = {}
        for d in raw.get("dependencies") or []:
            self._deps[str(d["path"])] = {"kind": str(d.get("kind", "texture")), "missing": bool(d.get("missing")),
                                          "usedBy": [str(i) for i in d.get("usedBy") or []]}
        self._selection: list[str] = [str(i) for i in raw.get("selection") or [] if str(i) in self._objects]
        self._counter: int = int(raw.get("idCounter", 0))
        self._dirty: bool = bool(raw.get("dirty", False))
        self._stack.clear()

    def to_dict(self, *, drop_unused_materials: bool = False) -> dict[str, Any]:
        used = {o.props.get("Material") for o in self._objects.values()}
        materials = [
            {"name": n, "class": m["class"], "values": dict(m["values"]), "maps": [dict(x) for x in m["maps"]]}
            for n, m in self._materials.items() if not drop_unused_materials or n in used
        ]
        return {
            "v": SCENE_FILE_VERSION,
            "file": {**self._file, "renderer": self._renderer},
            "idCounter": self._counter,
            "layers": [{"name": n, **flags} for n, flags in self._layers.items()],
            "materials": materials,
            "objects": [o.to_dict() for o in self._objects.values()],
            "renderSettings": {"renderer": self._renderer, "values": dict(self._render_values)},
            "dependencies": [{"path": p, **{**d, "usedBy": list(d["usedBy"])}} for p, d in self._deps.items()],
            "selection": list(self._selection),
        }

    def _write_file(self, path: Path) -> int:
        # Max throws away a material no object uses once the scene is saved and reopened; so does this.
        text = json.dumps(self.to_dict(drop_unused_materials=True), allow_nan=False)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return len(text.encode("utf-8"))

    # ----- journal -----

    def _commit(self, inverse: Callable[[], None]) -> None:
        """Called after every write. Marks the scene changed and records the way back."""
        old_dirty = self._dirty
        self._dirty = True

        def back() -> None:
            inverse()
            self._dirty = old_dirty

        group = self._group
        if group is not None:
            group.record(back)
            if self._fail_after is not None and group.writes >= self._fail_after:
                self._fail_after = None
                raise InjectedFailure("A write failed halfway.")

    def arm_failure(self, after_writes: int) -> None:
        self._fail_after = max(0, int(after_writes))

    def disarm_failure(self) -> None:
        self._fail_after = None

    @contextmanager
    def undo_group(self, label: str) -> Iterator[UndoGroup]:
        if self._group is not None:
            yield self._group
            return
        group = UndoGroup(label)
        self._group = group
        try:
            if self._fail_after == 0:
                self._fail_after = None
                raise InjectedFailure("A write failed before it began.")
            yield group
        except BaseException:
            self._group = None
            group.rollback()
            raise
        self._group = None
        if group.writes:
            self._stack.push(group)

    def undo_last(self) -> str | None:
        group = self._stack.pop()
        if group is None:
            return None
        group.rollback()
        return group.label

    def on(self, kind: str, callback: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        return self.events.on(kind, callback)

    # ----- helpers -----

    def _obj(self, object_id: str) -> ObjectRec:
        rec = self._objects.get(object_id)
        if rec is None:
            raise ActionError("unknown-object", f"There is no object with the id {object_id} in this scene.")
        return rec

    def _objs(self, ids: list[str]) -> list[ObjectRec]:
        return [self._obj(i) for i in ids]

    def _row(self, rec: ObjectRec) -> dict[str, Any]:
        props = dict(rec.props)
        props["Layer"] = rec.layer
        return {"id": rec.id, "name": rec.name, "layer": rec.layer, "kind": rec.kind, "origin": rec.origin,
                "props": props, "parent": rec.parent, "modifiers": [m["name"] for m in rec.modifiers]}

    def _ensure_layer(self, name: str) -> None:
        if name in self._layers:
            return
        self._layers[name] = {"hidden": name == SET_ASIDE_LAYER, "frozen": name == SET_ASIDE_LAYER}
        self._commit(lambda: self._layers.pop(name, None))

    def _add_object(self, rec: ObjectRec) -> str:
        previous = self._counter
        self._counter += 1
        rec.id = f"obj-new-{self._counter:04d}"
        self._objects[rec.id] = rec

        def back() -> None:
            self._objects.pop(rec.id, None)
            self._counter = previous

        self._commit(back)
        return rec.id

    # ----- reads -----

    def summary(self) -> dict[str, Any]:
        return {"fileName": self._file["fileName"], "path": self._file["path"], "objectCount": len(self._objects),
                "renderer": self._renderer, "maxVersion": self._file["maxVersion"], "units": self._file["units"],
                "gamma": self._file["gamma"]}

    def list_objects(self, offset: int, limit: int, search: str | None, layer: str | None) -> dict[str, Any]:
        needle = search.lower() if search else None
        matched = [
            r for r in self._objects.values()
            if (layer is None or r.layer == layer) and (needle is None or needle in r.name.lower())
        ]
        counts: dict[str, int] = {n: 0 for n in self._layers}
        for r in self._objects.values():
            counts[r.layer] = counts.get(r.layer, 0) + 1
        return {"rows": [self._row(r) for r in matched[offset: offset + limit]], "total": len(matched),
                "layers": [{"name": n, "total": t} for n, t in counts.items()]}

    def get_objects(self, ids: list[str]) -> list[dict[str, Any]]:
        return [self._row(r) for r in self._objs(ids)]

    def selection(self) -> list[str]:
        return list(self._selection)

    def _dep_missing(self, path: str) -> bool:
        return bool(self._deps.get(path, {}).get("missing", False))

    def material_details(self, name: str) -> dict[str, Any]:
        m = self._materials.get(name)
        if m is None:
            raise ActionError("unknown-object", f"There is no material called {name} in this scene.")
        return {"name": name, "class": m["class"], "values": dict(m["values"]),
                "maps": [{"slot": x["slot"], "path": x["path"], "missing": self._dep_missing(x["path"])} for x in m["maps"]]}

    def cameras(self) -> list[dict[str, Any]]:
        return [{"id": r.id, "name": r.name, "type": r.data.get("type", "Target")}
                for r in self._objects.values() if r.kind == "camera"]

    def lights(self) -> list[dict[str, Any]]:
        out = []
        for r in self._objects.values():
            if r.kind != "light":
                continue
            props = {k: v for k, v in r.props.items() if k not in CORE_PROPS}
            out.append({"id": r.id, "name": r.name, "type": r.data.get("type", "Free Area"),
                        "on": bool(r.data.get("on", True)), "props": props})
        return out

    def render_settings(self) -> dict[str, Any]:
        return {"renderer": self._renderer, "values": dict(self._render_values)}

    def dependencies(self) -> list[dict[str, Any]]:
        return [{"path": p, "kind": d["kind"], "missing": d["missing"], "usedBy": list(d["usedBy"])} for p, d in self._deps.items()]

    def viewport_grab(self, dest: str) -> dict[str, Any]:
        w, h = 320, 180
        write_png(Path(dest), w, h, lambda x, y: (40 + x * 80 // w, 60 + y * 90 // h, 110))
        return {"file": str(Path(dest)), "width": w, "height": h}

    def region_render(self, dest: str, camera: str | None, region: list[float] | None, time_limit_s: float) -> dict[str, Any]:
        if camera is not None and not any(camera in (c["id"], c["name"]) for c in self.cameras()):
            raise ActionError("unknown-object", f"There is no camera called {camera} in this scene.")
        x0, y0, x1, y1 = region or [0.0, 0.0, 1.0, 1.0]
        w, h = max(1, round(320 * (x1 - x0))), max(1, round(180 * (y1 - y0)))
        write_png(Path(dest), w, h, lambda x, y: (200 - x * 100 // w, 120 + y * 80 // h, 90))
        return {"file": str(Path(dest)), "seconds": round(0.01 + w * h / 1_000_000, 3), "timedOut": False}

    def _fingerprint(self, rec: ObjectRec) -> str:
        parts = [rec.props.get("Position"), rec.props.get("Rotation"), rec.props.get("Scale"), rec.vertices, rec.faces,
                 [fmt_num(v) for v in rec.bbox], [m["name"] for m in rec.modifiers], rec.parent]
        return hashlib.sha256(json.dumps(parts, separators=(",", ":")).encode("utf-8")).hexdigest()

    def fingerprints(self, ids: list[str] | None) -> dict[str, Any]:
        recs = list(self._objects.values()) if ids is None else self._objs(ids)
        return {"fingerprints": {r.id: self._fingerprint(r) for r in recs}, "objectCount": len(self._objects),
                "materialAssignments": {r.id: r.props.get("Material", "None") for r in recs}}

    def dirty(self) -> bool:
        return self._dirty

    # ----- writes -----

    def create_material(self, name: str, material_class: str, values: dict[str, str]) -> str:
        if name in self._materials:
            raise ActionError("bad-values", f"A material called {name} is already in this scene.")
        self._materials[name] = {"class": material_class, "values": dict(values), "maps": []}
        self._commit(lambda: self._materials.pop(name, None))
        return name

    def create_light(self, name: str, light_type: str, position: list[float], props: dict[str, str]) -> str:
        rec = ObjectRec(id="", name=name, layer="LIGHTS" if "LIGHTS" in self._layers else "0", kind="light", origin="added",
                        props={"Material": "None", "Layer": "", "Position": fmt_vec(position), "Rotation": "0, 0, 0",
                               "Scale": "100, 100, 100", **props},
                        data={"type": light_type, "on": True}, bbox=[*position, *position])
        rec.props["Layer"] = rec.layer
        return self._add_object(rec)

    def create_camera(self, name: str, camera_type: str, position: list[float], props: dict[str, str]) -> str:
        rec = ObjectRec(id="", name=name, layer="0", kind="camera", origin="added",
                        props={"Material": "None", "Layer": "0", "Position": fmt_vec(position), "Rotation": "0, 0, 0",
                               "Scale": "100, 100, 100", **props},
                        data={"type": camera_type}, bbox=[*position, *position])
        return self._add_object(rec)

    def create_object(self, name: str, shape: str, position: list[float], size: list[float], layer: str | None) -> str:
        target = layer or "0"
        self._ensure_layer(target)
        verts, faces = PRIMITIVES[shape]
        half = [s / 2 for s in size]
        bbox = [position[0] - half[0], position[1] - half[1], position[2] - half[2],
                position[0] + half[0], position[1] + half[1], position[2] + half[2]]
        rec = ObjectRec(id="", name=name, layer=target, kind="geometry", origin="added",
                        props={"Material": "None", "Layer": target, "Position": fmt_vec(position), "Rotation": "0, 0, 0",
                               "Scale": "100, 100, 100"},
                        vertices=verts, faces=faces, bbox=bbox, data={"shape": shape, "size": list(size)})
        return self._add_object(rec)

    def create_layer(self, name: str) -> str:
        if name in self._layers:
            raise ActionError("bad-values", f"A layer called {name} is already in this scene.")
        self._ensure_layer(name)
        return name

    def merge_asset(self, path: str, layer: str) -> list[str]:
        file = Path(path)
        if not file.is_file():
            raise ActionError("bad-values", "That asset file does not exist.")
        try:
            raw = json.loads(file.read_text(encoding="utf-8"), parse_constant=_reject_constant)
            items = raw["objects"] if isinstance(raw, dict) and isinstance(raw.get("objects"), list) else None
        except (ValueError, UnicodeDecodeError):
            items = None
        if items is None:
            # A file the stand-in cannot read is merged as one simple object named after the file.
            items = [{"name": file.stem, "kind": "geometry", "vertices": 8, "faces": 12}]
        self._ensure_layer(layer)
        ids = []
        for item in items:
            rec = ObjectRec.from_dict({"id": "x", "name": item.get("name", file.stem), "layer": layer,
                                       "kind": item.get("kind", "geometry"), "origin": "merged",
                                       "props": item.get("props"), "vertices": item.get("vertices", 0),
                                       "faces": item.get("faces", 0), "bbox": item.get("bbox")})
            ids.append(self._add_object(rec))
        return ids

    def save_as(self, path: str) -> str:
        target = Path(path)
        old = dict(self._file)
        self._file["fileName"], self._file["path"] = target.name, str(target)
        self._commit(lambda: self._file.update(old))
        self._write_file(target)
        self._dirty = False
        self.events.emit("file-saved", {"fileName": target.name, "path": str(target)})
        return str(target)

    def save_copy(self, dest: str) -> dict[str, Any]:
        started = time.monotonic()
        size = self._write_file(Path(dest))
        return {"file": str(Path(dest)), "bytes": size, "seconds": round(time.monotonic() - started, 3)}

    def open(self, path: str) -> str:
        file = Path(path)
        if not file.is_file():
            raise ActionError("bad-values", "That scene file does not exist.")
        self._read_file(file)
        self._file["fileName"], self._file["path"] = file.name, str(file)
        self._dirty = False
        self.events.emit("file-opened", {"fileName": file.name, "path": str(file)})
        return file.name

    def assign_material(self, ids: list[str], material: str) -> dict[str, str]:
        if material != "None" and material not in self._materials:
            raise ActionError("bad-values", f"There is no material called {material} in this scene.")
        before: dict[str, str] = {}
        for rec in self._objs(ids):
            if rec.kind != "geometry":
                raise ActionError("bad-values", f"{rec.name} is not a shape, so it cannot take a material.")
        for rec in self._objs(ids):
            old = rec.props.get("Material", "None")
            before[rec.id] = old
            rec.props["Material"] = material
            self._commit(lambda r=rec, o=old: r.props.__setitem__("Material", o))
        return before

    def set_property(self, ids: list[str], prop: str, value: str) -> dict[str, str | None]:
        if prop == "Layer":
            return dict(self.set_layer(ids, value))
        recs = self._objs(ids)
        before: dict[str, str | None] = {}
        for rec in recs:
            old = rec.props.get(prop)
            before[rec.id] = old
            rec.props[prop] = value

            def back(r: ObjectRec = rec, o: str | None = old) -> None:
                if o is None:
                    r.props.pop(prop, None)
                else:
                    r.props[prop] = o

            self._commit(back)
        return before

    def set_transform(self, ids: list[str], position: list[float] | None, rotation: list[float] | None,
                      scale: list[float] | None) -> dict[str, dict[str, str]]:
        before: dict[str, dict[str, str]] = {}
        for rec in self._objs(ids):
            old_props = {k: rec.props.get(k, "") for k in ("Position", "Rotation", "Scale")}
            old_bbox = list(rec.bbox)
            before[rec.id] = dict(old_props)
            if position is not None:
                delta = [n - o for n, o in zip(position, parse_vec(old_props["Position"]))]
                rec.bbox = [rec.bbox[i] + delta[i % 3] for i in range(6)]
                rec.props["Position"] = fmt_vec(position)
            if rotation is not None:
                rec.props["Rotation"] = fmt_vec(rotation)
            if scale is not None:
                rec.props["Scale"] = fmt_vec(scale)

            def back(r: ObjectRec = rec, p: dict[str, str] = old_props, b: list[float] = old_bbox) -> None:
                r.props.update(p)
                r.bbox = b

            self._commit(back)
        return before

    def add_modifier(self, ids: list[str], modifier_class: str, values: dict[str, str]) -> dict[str, str]:
        added: dict[str, str] = {}
        for rec in self._objs(ids):
            taken = {m["name"] for m in rec.modifiers}
            name, n = modifier_class, 1
            while name in taken:
                n += 1
                name = f"{modifier_class} {n}"
            rec.modifiers.append({"name": name, "class": modifier_class, "values": dict(values)})
            added[rec.id] = name
            self._commit(lambda r=rec: r.modifiers.pop())
        return added

    def remove_modifier(self, object_id: str, modifier_name: str) -> None:
        rec = self._obj(object_id)
        for index, m in enumerate(rec.modifiers):
            if m["name"] == modifier_name:
                rec.modifiers.pop(index)
                self._commit(lambda r=rec, i=index, mod=m: r.modifiers.insert(i, mod))
                return
        raise ActionError("bad-values", f"{rec.name} has no modifier called {modifier_name}.")

    def set_layer(self, ids: list[str], layer: str) -> dict[str, str]:
        recs = self._objs(ids)
        self._ensure_layer(layer)
        before: dict[str, str] = {}
        for rec in recs:
            old = rec.layer
            before[rec.id] = old
            rec.layer = layer
            rec.props["Layer"] = layer

            def back(r: ObjectRec = rec, o: str = old) -> None:
                r.layer = o
                r.props["Layer"] = o

            self._commit(back)
        return before

    def relink(self, items: list[dict[str, str]]) -> list[dict[str, Any]]:
        for item in items:
            if item["from"] not in self._deps and not any(x["path"] == item["from"] for m in self._materials.values() for x in m["maps"]):
                raise ActionError("bad-values", f"No file in this scene uses the path {item['from']}.")
        changed = []
        for item in items:
            src, dst = item["from"], item["to"]
            dep = self._deps.pop(src, None)
            count = max(1, len(dep["usedBy"])) if dep else 1
            snapshot_maps = [(m, [dict(x) for x in m["maps"]]) for m in self._materials.values()]
            for m in self._materials.values():
                for x in m["maps"]:
                    if x["path"] == src:
                        x["path"] = dst
            if dep is not None:
                # The new location is taken to be there; the scene reads the disk again when Max does.
                self._deps[dst] = {**dep, "missing": False}

            def back(s: str = src, d: str = dst, old: dict[str, Any] | None = dep, saved: Any = snapshot_maps) -> None:
                self._deps.pop(d, None)
                if old is not None:
                    self._deps[s] = old
                for mat, maps in saved:
                    mat["maps"] = maps

            self._commit(back)
            changed.append({"from": src, "to": dst, "count": count})
        return changed

    def set_render_setting(self, prop: str, value: str) -> str:
        if prop not in self._render_values:
            raise ActionError("bad-values", f"There is no render setting called {prop}.")
        old = self._render_values[prop]
        self._render_values[prop] = value
        self._commit(lambda: self._render_values.__setitem__(prop, old))
        return old

    def save_material_to_file(self, name: str, dest: str) -> str:
        m = self._materials.get(name)
        if m is None:
            raise ActionError("unknown-object", f"There is no material called {name} in this scene.")
        target = Path(dest)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps({"v": 1, "materials": [{"name": name, **m}]}, allow_nan=False), encoding="utf-8")
        return str(target)

    def load_material_from_file(self, file: str) -> str:
        path = Path(file)
        if not path.is_file():
            raise ActionError("bad-values", "That material file does not exist.")
        try:
            raw = json.loads(path.read_text(encoding="utf-8"), parse_constant=_reject_constant)
            m = raw["materials"][0]
            name = str(m["name"])
            rec = {"class": str(m.get("class", "Physical Material")),
                   "values": {str(k): str(v) for k, v in (m.get("values") or {}).items()},
                   "maps": [{"slot": str(x["slot"]), "path": str(x["path"])} for x in m.get("maps") or []]}
        except (ValueError, KeyError, IndexError, TypeError):
            raise ActionError("bad-values", "That file does not hold a material.") from None
        old = self._materials.get(name)
        self._materials[name] = rec

        def back() -> None:
            if old is None:
                self._materials.pop(name, None)
            else:
                self._materials[name] = old

        self._commit(back)
        return name

    # ----- what the person does in Max, and what the stand-in does to the scene -----

    def select(self, ids: list[str]) -> None:
        self._selection = [i for i in ids if i in self._objects]
        self.events.emit("selection-changed", {"ids": list(self._selection)})

    def reset(self) -> None:
        self._load({"file": {"maxVersion": self._file["maxVersion"], "units": self._file["units"], "gamma": self._file["gamma"]},
                    "renderSettings": {"renderer": self._renderer}})
        self.events.emit("scene-reset", {})

    def disturb(self, object_id: str) -> None:
        """Move an object a little, outside any undo group, the way a hand edit in Max would."""
        rec = self._obj(object_id)
        pos = parse_vec(rec.props.get("Position", "0, 0, 0"))
        pos[0] += 0.01
        rec.props["Position"] = fmt_vec(pos)
        rec.bbox[0] += 0.01
        rec.bbox[3] += 0.01
        self._dirty = True


def _reject_constant(name: str) -> Any:
    raise ValueError(f"{name} is not allowed in a scene file.")
