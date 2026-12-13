"""Stand-in for MaxGaffer on the stand-in scene: the effects the sample gives its commands (see _effects.py)."""

from __future__ import annotations

from sthyra_max.standin.extensions._effects import rows, writes

COMMANDS = {
    "scenario-board": rows("maxgaffer.scenario-board"),
    "seed-dome": rows("maxgaffer.seed-dome"),
    "match-camera": writes("maxgaffer.match-camera", "Value"),
}
