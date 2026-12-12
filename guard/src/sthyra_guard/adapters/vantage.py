"""Chaos Vantage beside 3ds Max: live review of the Attached Scene as it changes. Live review only; nothing is
rendered for delivery through it.

The render area keeps the rules (an Attached Scene, 3ds Max free, not on an archived Project) and reaches Vantage
through `Vantage`:
- `StandInVantage` (sthyra_guard.standin.render_manager) in stand-in and test modes, on the world's Vantage;
- `WorkstationVantage` with the carrier: not connected until the live link is proven by script.

`vantage_for(k)` gives the Guard's one Vantage, chosen by its mode; a test may put its own in `k.runtime[RUNTIME_KEY]`.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Protocol

from ..errors import GuardError

if TYPE_CHECKING:
    from ..kernel import GuardKernel

RUNTIME_KEY = "adapter.vantage"

NOT_CONNECTED = "Sthyra OS cannot start the Vantage live link yet. Start it with one click in 3ds Max."


class Vantage(Protocol):
    def installed(self) -> tuple[bool, str | None]:
        """Whether Vantage is on this workstation, and its version."""
        ...

    def start_live_link(self, instance_id: str) -> None:
        """Starts the live link to the 3ds Max window holding the Attached Scene, or raises a GuardError."""
        ...


class WorkstationVantage:
    """Vantage on the workstation. Nothing here reaches it yet."""

    def installed(self) -> tuple[bool, str | None]:
        # [box][win] question 7: find Vantage and its version on the workstation; until then it reads as not installed.
        return False, None

    def start_live_link(self, instance_id: str) -> None:
        # [box] question 7: whether the Vantage live link can be started by script for one Max window; the fallback is
        # one click in 3ds Max.
        raise GuardError("invalid-state", NOT_CONNECTED)


def vantage_for(k: GuardKernel) -> Vantage:
    """The Guard's Vantage: the stand-in on world data in stand-in and test modes, else the workstation's."""
    found = k.runtime.get(RUNTIME_KEY)
    if found is None:
        if k.config.uses_stand_in:
            from ..standin.render_manager import StandInVantage

            found = StandInVantage()
        else:
            found = WorkstationVantage()
        k.runtime[RUNTIME_KEY] = found
    return found


__all__ = ["NOT_CONNECTED", "RUNTIME_KEY", "Vantage", "WorkstationVantage", "vantage_for"]
