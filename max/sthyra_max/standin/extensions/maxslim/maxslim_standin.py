"""Stand-in for MaxSlim on the stand-in scene: the effects the sample gives its commands (see _effects.py)."""

from __future__ import annotations

from sthyra_max.standin.extensions._effects import rows, writes

COMMANDS = {
    "report": rows("maxslim.report"),
    "slim-scene": writes("maxslim.slim-scene", "Shape"),
}
