"""The sample Extension: one command at each level, written against the Extension contract.

Max imports this module from its own folder and calls `COMMANDS[<command id>](ctx, inputs)`. The inputs arrive
checked against extension.json. `ctx` is the scene by object id; every write made through it is recorded with its
value before, which becomes the command's Change Record. What a command returns is its answer (`value` in the result);
`ctx.say` adds a message for the artist. Runs on Python 3.11, Max's embedded Python.
"""

from __future__ import annotations

from typing import Any

MARKER_LAYER = "Sthyra_Markers"
MARKER_SIZE = [10.0, 10.0, 10.0]
LONGEST_PREFIX = 40


def _position(text: str | None) -> list[float]:
    try:
        parts = [float(p) for p in (text or "").split(",")]
    except ValueError:
        return [0.0, 0.0, 0.0]
    return parts if len(parts) == 3 else [0.0, 0.0, 0.0]


def count_by_layer(ctx: Any, inputs: dict[str, Any]) -> dict[str, Any]:
    """Look: each layer and how many objects are on it, from the scene's own layer totals."""
    wanted = inputs.get("layer")
    layers = [{"name": layer["name"], "objects": int(layer["total"])} for layer in ctx.layers()
              if wanted is None or layer["name"] == wanted]
    if wanted is not None and not layers:
        ctx.fail(f"There is no layer called {wanted} in this scene.")
    total = sum(layer["objects"] for layer in layers)
    ctx.say(f"{total} objects on {len(layers)} layer{'s' if len(layers) != 1 else ''}.")
    return {"layers": layers}


def add_marker(ctx: Any, inputs: dict[str, Any]) -> dict[str, Any]:
    """Add: a small marker on the Sthyra_Markers layer. It touches nothing that was already in the scene."""
    position = _position(ctx.value(inputs["at"], "Position")) if "at" in inputs else [0.0, 0.0, 0.0]
    marker = ctx.create_object(inputs.get("name") or "Sthyra_Marker", "Box", position, MARKER_SIZE, MARKER_LAYER)
    # [box] 6: the scene API has no helper object, so the marker is a small box; writing Renderable false keeps it
    # out of renders in real Max.
    ctx.set_property(marker, "Renderable", "false")
    ctx.say(f"Added a marker on {MARKER_LAYER}.")
    return {"id": marker}


def prefix_names(ctx: Any, inputs: dict[str, Any]) -> dict[str, Any]:
    """Change: the prefix in front of each name. It declares one property, Name, and writes nothing else."""
    prefix = inputs["prefix"]
    if len(prefix) > LONGEST_PREFIX:
        ctx.fail(f"The prefix may be at most {LONGEST_PREFIX} characters long.")
    renamed = 0
    for object_id in inputs["ids"]:
        name = ctx.value(object_id, "Name") or ""
        if name.startswith(prefix):
            continue
        ctx.set_property(object_id, "Name", prefix + name)
        renamed += 1
    ctx.say(f"Renamed {renamed} object{'s' if renamed != 1 else ''}.")
    return {"renamed": renamed}


COMMANDS = {
    "count-by-layer": count_by_layer,
    "add-marker": add_marker,
    "prefix-names": prefix_names,
}
