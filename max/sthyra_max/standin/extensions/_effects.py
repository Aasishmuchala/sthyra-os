"""What the sample gives each of the six Extensions' commands, made on the stand-in scene.

Every stand-in command takes the same inputs, all optional: `ids` (the targets), `property` and `value` (what the
Guard worked out the Change writes). A Look or Add command answers the sample's rows and touches nothing, as the
sample does. A Change command writes `value` to `property` (else the property its kind fixes) on each target, the way
the sample's apply writes a Change's items; with no targets it writes nothing.
"""

from __future__ import annotations

from typing import Any, Callable

from ...scene_api import ActionError

DONE = "Done on sample data"

Command = Callable[[Any, dict[str, Any]], Any]


def rows(action: str, answer: list[dict[str, str]] | None = None) -> Command:
    """A Look or Add command: the sample's rows, nothing written."""

    def command(ctx: Any, inputs: dict[str, Any]) -> Any:
        return {"rows": [dict(r) for r in answer] if answer is not None else [{"label": action, "value": DONE}]}

    return command


def writes(action: str, kind_property: str) -> Command:
    """A Change command: the value written to the property on every target."""

    def command(ctx: Any, inputs: dict[str, Any]) -> Any:
        ids = inputs.get("ids")
        if not ids:
            return None
        value = inputs.get("value")
        if value is None:
            raise ActionError("bad-values", f"{action} needs a value to write when it names objects.")
        ctx.set_property(ids, inputs.get("property") or kind_property, value)
        return None

    return command
