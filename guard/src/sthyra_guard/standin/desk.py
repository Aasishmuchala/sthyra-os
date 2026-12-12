"""Sthyra Desk on the world's data: deadlines and tasks for three of the four Projects, as the sample world holds them
(contract/sample-world.json, the projects area's `desk`), moved to this Guard's now. Nothing is ever written to it.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..jsonio import clone

if TYPE_CHECKING:
    from ..kernel import GuardKernel


class StandInDesk:
    """The world's Desk. A Project the world's Desk does not name is not linked."""

    def __init__(self, k: GuardKernel, known: dict[str, Any] | None = None) -> None:
        self._k = k
        self._known = known
        # How many times Desk was read, for a test to see that a read reached it.
        self.reads = 0

    def _data(self) -> dict[str, Any]:
        if self._known is None:
            from .film_apps import world_area

            self._known = dict((world_area(self._k, "projects") or {}).get("desk") or {})
        return self._known

    def read(self, project: dict[str, Any]) -> dict[str, Any] | None:
        self.reads += 1
        found = self._data().get(project.get("id"))
        return clone(found) if isinstance(found, dict) else None


__all__ = ["StandInDesk"]
