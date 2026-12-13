"""Stand-in for MaxDirector on the stand-in scene: the effects the sample gives its commands (see _effects.py)."""

from __future__ import annotations

from sthyra_max.standin.extensions._effects import rows

COMMANDS = {
    "propose-shots": rows("maxdirector.propose-shots"),
    "create-camera": rows("maxdirector.create-camera"),
}
