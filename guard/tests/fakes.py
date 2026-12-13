"""A fake Max link (C3) for the foundation's tests: windows with scene rows, `objects.list` and `object.details`."""

from __future__ import annotations

import threading
from typing import Any, Callable

from sthyra_guard.maxlink.protocol import MaxCallResult, MaxEvent, MaxInstanceInfo


def ok(value: Any) -> MaxCallResult:
    return {"ok": True, "value": value, "error": None, "undo": "none"}


def failed(code: str, message: str) -> MaxCallResult:
    return {"ok": False, "value": None, "error": {"code": code, "message": message}, "undo": "none"}  # type: ignore[typeddict-item]


def row(id: str, name: str, layer: str = "Layer", **props: str) -> dict[str, Any]:
    return {
        "id": id,
        "name": name,
        "layer": layer,
        "kind": "geometry",
        "origin": "modelled",
        "props": {"Material": "None", "Layer": layer, "Position": "0, 0, 0", **props},
        "parent": None,
        "modifiers": [],
    }


class FakeMaxLink:
    def __init__(self) -> None:
        self.windows: dict[str, dict[str, Any]] = {}
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self.gone = False
        self._listeners: list[Callable[[MaxEvent], None]] = []
        self._lock = threading.Lock()

    def add_window(self, instance_id: str, rows: list[dict[str, Any]], *, file_name: str = "Scene.max") -> None:
        self.windows[instance_id] = {
            "info": {
                "id": instance_id,
                "pid": 1000 + len(self.windows),
                "fileName": file_name,
                "path": f"C:\\Scenes\\{file_name}",
                "maxVersion": "3ds Max 2026",
                "renderer": "V-Ray 7",
                "state": "connected",
            },
            "rows": rows,
        }

    def instances(self) -> list[MaxInstanceInfo]:
        return [] if self.gone else [dict(w["info"]) for w in self.windows.values()]  # type: ignore[misc]

    def call(self, instance_id: str, action: str, values: dict[str, Any], *, undo_label: str | None = None, timeout_s: float = 130) -> MaxCallResult:
        with self._lock:
            self.calls.append((instance_id, action, dict(values)))
        if self.gone or instance_id not in self.windows:
            return failed("gone", "3ds Max is not running.")
        rows = self.windows[instance_id]["rows"]
        if action == "objects.list":
            offset, limit = int(values.get("offset", 0)), int(values.get("limit", 500))
            if limit > 500:
                return failed("bad-values", "limit is at most 500.")
            return ok({"rows": [dict(r) for r in rows[offset : offset + limit]], "total": len(rows), "layers": []})
        if action == "object.details":
            by_id = {r["id"]: r for r in rows}
            missing = [i for i in values.get("ids", []) if i not in by_id]
            if missing:
                return failed("unknown-object", f"There is no object {missing[0]}.")
            return ok({"rows": [dict(by_id[i]) for i in values["ids"]]})
        return failed("unknown-action", f"{action} is not a Typed Action.")

    def run_free_script(self, instance_id: str, language: str, code: str, *, undo_label: str, timeout_s: float = 600) -> MaxCallResult:
        return ok(None)

    def subscribe(self, listener: Callable[[MaxEvent], None]) -> Callable[[], None]:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    def launch(self, scene_path: str) -> MaxInstanceInfo:
        instance_id = f"mw-{len(self.windows) + 1:02d}"
        self.add_window(instance_id, [], file_name=scene_path.replace("\\", "/").rsplit("/", 1)[-1])
        return dict(self.windows[instance_id]["info"])  # type: ignore[return-value]

    def count(self, action: str) -> int:
        return sum(1 for _, a, _ in self.calls if a == action)
