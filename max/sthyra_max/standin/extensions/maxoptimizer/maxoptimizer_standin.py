"""Stand-in for MaxOptimizer on the stand-in scene: the effects the sample gives its commands (see _effects.py)."""

from __future__ import annotations

from sthyra_max.standin.extensions._effects import rows, writes

COMMANDS = {
    "audit": rows("maxoptimizer.audit"),
    "make-proxies": writes("maxoptimizer.make-proxies", "Shape"),
}
