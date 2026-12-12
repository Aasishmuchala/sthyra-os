"""The two doors into the Max-side package. JSON text in, JSON text out, because the carrier carries text.

`run_action` runs a Typed Action and never runs code. `run_free_script` is separate: it looks the exact
code text up in the table of scripts this package knows and applies that script's writes in one undo group.
"""

from __future__ import annotations

import json
from typing import Any, Callable

from . import events, registry
from .scene_api import ActionError, SceneApi

PROTOCOL = 1
LANGUAGES = ("python", "maxscript")


def _reject_constant(name: str) -> Any:
    raise ValueError(f"{name} is not allowed.")


def _reply(result: dict[str, Any]) -> str:
    try:
        return json.dumps({"v": PROTOCOL, **result}, allow_nan=False)
    except (TypeError, ValueError):
        return json.dumps({"v": PROTOCOL, "ok": False, "value": None, "undo": "none",
                           "error": {"code": "failed", "message": "Max could not put the answer into words."}})


def _refuse(code: str, message: str) -> str:
    return _reply({"ok": False, "value": None, "error": {"code": code, "message": message}, "undo": "none"})


def _parse(request_json: str) -> dict[str, Any] | None:
    try:
        request = json.loads(request_json, parse_constant=_reject_constant)
    except (TypeError, ValueError):
        return None
    if not isinstance(request, dict) or request.get("v") != PROTOCOL or isinstance(request.get("v"), bool):
        return None
    return request


class MaxSide:
    """The entry points bound to one scene and its table of known Free Scripts."""

    def __init__(self, scene: SceneApi, free_scripts: dict[str, list[dict[str, Any]]] | None = None) -> None:
        self.scene = scene
        self.free_scripts = dict(free_scripts or {})

    def run_action(self, request_json: str) -> str:
        request = _parse(request_json)
        if request is None:
            return _refuse("bad-values", "That request is not one Max understands.")
        name, values, label = request.get("action"), request.get("values", {}), request.get("undoLabel")
        if not isinstance(name, str) or not name:
            return _refuse("bad-values", "The request names no action.")
        if values is None:
            values = {}
        if not isinstance(values, dict) or not (label is None or isinstance(label, str)):
            return _refuse("bad-values", "The request's values are not in the shape Max expects.")
        return _reply(registry.dispatch(name, values, self.scene, label))

    def run_free_script(self, request_json: str) -> str:
        request = _parse(request_json)
        if request is None:
            return _refuse("bad-values", "That request is not one Max understands.")
        language, code, label = request.get("language"), request.get("code"), request.get("undoLabel")
        if language not in LANGUAGES or not isinstance(code, str) or not isinstance(label, str) or not label:
            return _refuse("bad-values", "A Free Script needs a language, its code and an undo label.")
        effects = self.free_scripts.get(code)
        if effects is None:
            return _reply({"ok": True, "value": {"ran": True}, "error": None, "undo": "none"})
        try:
            with self.scene.undo_group(label) as group:
                for effect in effects:
                    self.scene.set_property([str(effect["objectId"])], str(effect["property"]), str(effect["after"]))
            return _reply({"ok": True, "value": {"ran": True}, "error": None, "undo": "committed" if group.writes else "none"})
        except ActionError as err:
            return _reply({"ok": False, "value": None, "error": {"code": err.code, "message": err.message}, "undo": "cancelled"})
        except Exception:
            return _reply({"ok": False, "value": None, "undo": "cancelled",
                           "error": {"code": "failed", "message": "The Free Script did not finish, and its undo step was cancelled."}})


_bound: MaxSide | None = None
_stop_listening: Callable[[], None] | None = None


def bind(scene: SceneApi, free_scripts: dict[str, list[dict[str, Any]]] | None = None) -> MaxSide:
    """Point the module-level entry points at a scene. Max's startup file calls this once with the pymxs scene.

    The scene's events go to `events.drain()` from now on; a scene bound before stops sending them."""
    global _bound, _stop_listening
    if _stop_listening is not None:
        _stop_listening()
    _bound = MaxSide(scene, free_scripts)
    _stop_listening = events.listen(scene)
    return _bound


def _need_bound() -> MaxSide:
    if _bound is None:
        raise RuntimeError("No scene is bound. Call sthyra_max.entry.bind(scene) first.")
    return _bound


def run_action(request_json: str) -> str:
    return _need_bound().run_action(request_json)


def run_free_script(request_json: str) -> str:
    return _need_bound().run_free_script(request_json)
