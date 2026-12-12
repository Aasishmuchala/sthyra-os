"""StandInMaxLink: the Max link of contract C3 over in-memory scenes.

It matches the contract structurally and imports nothing from the Guard. Each call goes through the
same JSON text entry points the carrier will use, so the Guard meets the real shapes.
"""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from ..entry import MaxSide
from ..memory_scene import MemorySceneApi
from . import faults

STATE_ERRORS = {
    "busy": ("busy", "Max is busy with a long job."),
    "dialog-waiting": ("dialog", "A dialog is waiting in Max."),
    "not-responding": ("not-responding", "Max is not responding."),
}
STATE_EVENTS = {"connected": "free", "busy": "busy", "dialog-waiting": "dialog", "not-responding": "busy"}


@dataclass
class MaxInstanceInfo:
    id: str
    pid: int
    fileName: str | None
    path: str | None
    maxVersion: str
    renderer: str
    state: str


@dataclass
class MaxCallError:
    code: str
    message: str


@dataclass
class MaxCallResult:
    ok: bool
    value: Any = None
    error: MaxCallError | None = None
    undo: str = "none"


@dataclass
class MaxEvent:
    instanceId: str
    kind: str
    detail: dict[str, Any] = field(default_factory=dict)


@dataclass
class _Instance:
    id: str
    pid: int
    scene: MemorySceneApi
    side: MaxSide
    state: str = "connected"
    lock: threading.RLock = field(default_factory=threading.RLock)


def _free_script_table(free_scripts: Any) -> dict[str, list[dict[str, Any]]]:
    if isinstance(free_scripts, dict):
        return {str(k): list(v) for k, v in free_scripts.items()}
    return {str(s["code"]): list(s.get("effects") or []) for s in free_scripts or []}


class StandInMaxLink:
    def __init__(self, instances: list[dict[str, Any]] | None = None, free_scripts: Any = None) -> None:
        self._lock = threading.RLock()
        self._scripts = _free_script_table(free_scripts)
        self._listeners: list[Callable[[MaxEvent], None]] = []
        self._instances: dict[str, _Instance] = {}
        self._running = True
        self._launched = 0
        self._fail_next: dict[str, int] = {}
        self._lose_reply: set[str] = set()
        for spec in instances or []:
            self._add(spec)

    # ----- the contract -----

    def instances(self) -> list[MaxInstanceInfo]:
        with self._lock:
            if not self._running:
                return []
            return [self._info(i) for i in self._instances.values()]

    def call(self, instance_id: str, action: str, values: dict[str, Any], *, undo_label: str | None = None,
             timeout_s: float = 130) -> MaxCallResult:
        request = json.dumps({"v": 1, "action": action, "values": values, "undoLabel": undo_label}, allow_nan=False)
        return self._run(instance_id, action, lambda inst: inst.side.run_action(request))

    def run_free_script(self, instance_id: str, language: str, code: str, *, undo_label: str,
                        timeout_s: float = 600) -> MaxCallResult:
        request = json.dumps({"v": 1, "language": language, "code": code, "undoLabel": undo_label}, allow_nan=False)
        return self._run(instance_id, "free-script", lambda inst: inst.side.run_free_script(request))

    def subscribe(self, listener: Callable[[MaxEvent], None]) -> Callable[[], None]:
        with self._lock:
            self._listeners.append(listener)

        def off() -> None:
            with self._lock:
                if listener in self._listeners:
                    self._listeners.remove(listener)

        return off

    def launch(self, scene_path: str) -> MaxInstanceInfo:
        with self._lock:
            self._launched += 1
            path = Path(scene_path)
            spec: dict[str, Any] = {"id": f"max-launched-{self._launched}", "pid": 40000 + self._launched,
                                    "scene_file": str(path) if path.is_file() else None}
            inst = self._add(spec)
            if not path.is_file():
                inst.scene._file.update({"fileName": path.name, "path": str(path)})
            info = self._info(inst)
        self._emit(inst.id, "started", {"fileName": info.fileName})
        return info

    def scene(self, instance_id: str) -> MemorySceneApi:
        """For tests and the stand-in's own tools: the scene behind one window."""
        return self._get(instance_id).scene

    # ----- internals -----

    def _add(self, spec: dict[str, Any]) -> _Instance:
        scene = spec.get("scene")
        if scene is None:
            if spec.get("scene_file"):
                scene = MemorySceneApi.from_file(spec["scene_file"], pid=spec.get("pid"))
            else:
                scene = MemorySceneApi(spec.get("scene_data"), pid=spec.get("pid"))
        if spec.get("maxVersion"):
            scene._file["maxVersion"] = spec["maxVersion"]
        if spec.get("renderer"):
            scene._renderer = spec["renderer"]
        inst = _Instance(id=str(spec["id"]), pid=int(spec.get("pid", 40000)), scene=scene, side=MaxSide(scene, self._scripts))
        for kind in ("selection-changed", "file-opened", "file-saved", "scene-reset"):
            scene.on(kind, lambda detail, k=kind, i=inst.id: self._emit(i, k, detail))
        with self._lock:
            self._instances[inst.id] = inst
        return inst

    def _get(self, instance_id: str) -> _Instance:
        with self._lock:
            inst = self._instances.get(instance_id)
        if inst is None:
            raise KeyError(f"There is no Max window with the id {instance_id}.")
        return inst

    def _info(self, inst: _Instance) -> MaxInstanceInfo:
        s = inst.scene.summary()
        return MaxInstanceInfo(id=inst.id, pid=inst.pid, fileName=s["fileName"], path=s["path"],
                               maxVersion=s["maxVersion"], renderer=s["renderer"], state=inst.state)

    def _emit(self, instance_id: str, kind: str, detail: dict[str, Any]) -> None:
        with self._lock:
            listeners = list(self._listeners)
        for listener in listeners:
            try:
                listener(MaxEvent(instance_id, kind, detail))
            except Exception:
                pass

    def _error(self, code: str, message: str, undo: str = "none") -> MaxCallResult:
        return MaxCallResult(ok=False, value=None, error=MaxCallError(code, message), undo=undo)

    def _run(self, instance_id: str, action: str, send: Callable[[_Instance], str]) -> MaxCallResult:
        with self._lock:
            running = self._running
            inst = self._instances.get(instance_id)
        if not running or inst is None:
            return self._error("gone", "That Max window is not there any more.")
        if inst.state in STATE_ERRORS:
            code, message = STATE_ERRORS[inst.state]
            return self._error(code, message)
        with inst.lock:
            with self._lock:
                fail_after = self._fail_next.pop(action, None)
                lose = action in self._lose_reply
                self._lose_reply.discard(action)
            if fail_after is not None:
                inst.scene.arm_failure(fail_after)
            try:
                reply = json.loads(send(inst))
            finally:
                inst.scene.disarm_failure()
        if lose:
            return self._error("outcome-unknown", "Max did the work, but its answer did not arrive.")
        err = reply.get("error")
        return MaxCallResult(ok=bool(reply["ok"]), value=reply.get("value"),
                             error=MaxCallError(err["code"], err["message"]) if err else None,
                             undo=reply.get("undo", "none"))

    # ----- fault tools (also reachable as sthyra_max.standin.faults functions) -----

    def _set_state(self, instance_id: str, state: str) -> None:
        inst = self._get(instance_id)
        inst.state = state
        self._emit(inst.id, STATE_EVENTS[state], {"state": state})

    def _set_running(self, running: bool) -> None:
        with self._lock:
            self._running = running
            ids = list(self._instances)
        for instance_id in ids:
            self._emit(instance_id, "started" if running else "gone", {})

    def _disturb(self, object_id: str, instance_id: str | None) -> None:
        with self._lock:
            candidates = [self._get(instance_id)] if instance_id else list(self._instances.values())
        for inst in candidates:
            if object_id in inst.scene._objects:
                with inst.lock:
                    inst.scene.disturb(object_id)
                return
        raise KeyError(f"There is no object with the id {object_id} in any Max window.")

    def set_state(self, instance_id: str, state: str) -> None:
        faults.set_state(self, instance_id, state)

    def set_running(self, running: bool) -> None:
        faults.set_running(self, running)

    def fail_next(self, action: str, after_writes: int = 0) -> None:
        faults.fail_next(self, action, after_writes)

    def lose_reply_next(self, action: str) -> None:
        faults.lose_reply_next(self, action)

    def disturb(self, object_id: str, instance_id: str | None = None) -> None:
        faults.disturb(self, object_id, instance_id)
