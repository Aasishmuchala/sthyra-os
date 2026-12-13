"""Stand-in for MaxRescue on the stand-in scene: the effects the sample gives its commands (see _effects.py)."""

from __future__ import annotations

from sthyra_max.standin.extensions._effects import rows, writes

COMMANDS = {
    "memory-report": rows("maxrescue.memory-report"),
    "reduce-memory": writes("maxrescue.reduce-memory", "Shape"),
}
