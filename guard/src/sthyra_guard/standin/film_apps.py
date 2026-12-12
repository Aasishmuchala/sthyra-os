"""The four separate film apps on the world's data, and the world's own area data for the stand-in areas.

`StandInFilmApps` lists the apps as the world has them (two found, two whose code is not yet recovered) and opens a
found one at once; nothing starts on this machine. `world_area(k, name)` gives an area's data as the sample world holds
it (contract/sample-world.json), every time moved to this Guard's now, for an area that has none yet in stand-in mode.
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..clock import ms_from_iso

if TYPE_CHECKING:
    from ..kernel import GuardKernel


def world_area(k: GuardKernel, name: str) -> Any:
    """`state.areas[name]` of the sample world, its times moved to now as the world loader moves them. None if absent."""
    from ..world.loader import read_world, shift_timestamps

    world = read_world(k.config.contract_dir)
    found = (world.get("state") or {}).get("areas", {}).get(name)
    if found is None:
        return None
    return shift_timestamps(found, k.now_ms() - ms_from_iso(world["exportedAt"]))


class StandInFilmApps:
    """The world's film apps. Opening one is recorded by the film area; nothing starts on this machine."""

    def __init__(self, k: GuardKernel) -> None:
        self._k = k
        # Every app opened, with the Project and its real folder, for a test to read.
        self.opened: list[tuple[str, str, Path]] = []

    def apps(self) -> list[dict[str, Any]]:
        film = world_area(self._k, "film") or {}
        return list(film.get("apps") or [])

    def open(self, app: dict[str, Any], project: dict[str, Any], folder: Path) -> None:
        self.opened.append((app["id"], project["id"], folder))


__all__ = ["StandInFilmApps", "world_area"]
