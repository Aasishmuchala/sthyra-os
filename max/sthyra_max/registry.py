"""The table of Typed Actions. Modules under sthyra_max/actions/ register theirs with @action; discover() imports them."""

from __future__ import annotations

import importlib
import pkgutil
from dataclasses import dataclass
from typing import Any, Callable

from .scene_api import ActionError, SceneApi

LEVELS = ("look", "add", "change", "internal")
# Add and Change actions run inside one undo group; Look and internal reads and file work do not.
GROUPED_LEVELS = ("add", "change")


@dataclass(frozen=True)
class ActionSpec:
    name: str
    level: str
    func: Callable[[SceneApi, dict[str, Any]], Any]
    internal: bool = False


ACTIONS: dict[str, ActionSpec] = {}


def action(name: str, level: str, *, internal: bool = False) -> Callable[[Callable[[SceneApi, dict[str, Any]], Any]], Callable[[SceneApi, dict[str, Any]], Any]]:
    if level not in LEVELS:
        raise ValueError(f"Unknown level {level}.")

    def register(func: Callable[[SceneApi, dict[str, Any]], Any]) -> Callable[[SceneApi, dict[str, Any]], Any]:
        if name in ACTIONS and ACTIONS[name].func is not func:
            raise ValueError(f"The action {name} is registered twice.")
        ACTIONS[name] = ActionSpec(name, level, func, internal)
        return func

    return register


def discover() -> None:
    from . import actions

    for module in pkgutil.iter_modules(actions.__path__):
        importlib.import_module(f"{actions.__name__}.{module.name}")


def _failure(code: str, message: str, undo: str) -> dict[str, Any]:
    return {"ok": False, "value": None, "error": {"code": code, "message": message}, "undo": undo}


def dispatch(name: str, values: dict[str, Any], scene: SceneApi, undo_label: str | None) -> dict[str, Any]:
    """Run one action. The result is {ok, value, error, undo}; nothing raises past here."""
    discover()
    spec = ACTIONS.get(name)
    if spec is None:
        return _failure("unknown-action", f"There is no action called {name}.", "none")
    if spec.level not in GROUPED_LEVELS:
        try:
            return {"ok": True, "value": spec.func(scene, values), "error": None, "undo": "none"}
        except ActionError as err:
            return _failure(err.code, err.message, "none")
        except Exception:
            return _failure("failed", "That action did not finish in Max.", "none")
    label = undo_label or f"Sthyra: {name}"
    try:
        with scene.undo_group(label) as group:
            value = spec.func(scene, values)
        return {"ok": True, "value": value, "error": None, "undo": "committed" if group.writes else "none"}
    except ActionError as err:
        return _failure(err.code, err.message, "cancelled")
    except Exception:
        return _failure("failed", "That action did not finish in Max, and its undo step was cancelled.", "cancelled")
