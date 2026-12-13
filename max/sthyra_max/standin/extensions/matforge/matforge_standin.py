"""Stand-in for MatForge on the stand-in scene: the effects the sample gives its commands (see _effects.py)."""

from __future__ import annotations

from sthyra_max.standin.extensions._effects import rows, writes

COMMANDS = {
    "build-from-photo": rows("matforge.build-from-photo"),
    "find-closest": rows("matforge.find-closest", [{"label": "Closest material", "value": "Travertine, honed"}, {"label": "Alike", "value": "92%"}]),
    "assign": writes("matforge.assign", "Material"),
}
