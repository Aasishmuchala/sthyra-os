"""The four separate film apps (Render to Film, MaxFarm, PLATE, STAFFAGE), each opened with a Project loaded.

The film area keeps the rules (not on an archived Project, an app that was not found is refused) and reaches the apps
through `FilmApps`:
- `StandInFilmApps` (sthyra_guard.standin.film_apps) in stand-in and test modes, on the world's apps;
- `WorkstationFilmApps` with the carrier: it knows the four apps by name and finds none of them until finding and
  opening them on the workstation is written.

`film_apps_for(k)` gives the Guard's one set, chosen by its mode; a test may put its own in `k.runtime[RUNTIME_KEY]`.
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

from ..errors import GuardError

if TYPE_CHECKING:
    from ..kernel import GuardKernel

RUNTIME_KEY = "adapter.film-apps"

NOT_LOOKED_FOR = "Sthyra OS does not look for it on this workstation yet."

# The four separate apps: what each is and does. Whether each is on the workstation is the adapter's to say.
KNOWN_APPS: tuple[dict[str, str], ...] = (
    {"id": "render-to-film", "name": "Render to Film", "does": "Turns a rendered sequence into a graded clip with titles and sound."},
    {"id": "maxfarm", "name": "MaxFarm", "does": "Splits an animation across the Pool, frame range by frame range."},
    {"id": "plate", "name": "PLATE", "does": "Lays a rendered camera move over filmed site footage, matched by its tracking points."},
    {"id": "staffage", "name": "STAFFAGE", "does": "Places people, cars and trees into a clip as cut-outs that follow the camera."},
)


def cannot_open(name: str) -> str:
    return f"Sthyra OS cannot open {name} on this workstation yet."


class FilmApps(Protocol):
    def apps(self) -> list[dict[str, Any]]:
        """The four apps as FilmApp rows: found or not, with their version."""
        ...

    def open(self, app: dict[str, Any], project: dict[str, Any], folder: Path) -> None:
        """Opens the app with the Project loaded (its real folder), or raises a GuardError."""
        ...


class WorkstationFilmApps:
    """The four apps on the workstation. Nothing here finds or opens them yet."""

    def apps(self) -> list[dict[str, Any]]:
        # [box][win] film apps: find each of the four apps and its version on the workstation; until then none is found.
        return [{**app, "state": "not-found", "version": None, "note": NOT_LOOKED_FOR, "lastOpenedAt": None} for app in KNOWN_APPS]

    def open(self, app: dict[str, Any], project: dict[str, Any], folder: Path) -> None:
        # [box][win] film apps: open each app with the Project's folder loaded, as its own command line or file allows.
        raise GuardError("app-not-found", cannot_open(app["name"]))


def film_apps_for(k: GuardKernel) -> FilmApps:
    """The Guard's film apps: the stand-in on world data in stand-in and test modes, else the workstation's."""
    found = k.runtime.get(RUNTIME_KEY)
    if found is None:
        if k.config.uses_stand_in:
            from ..standin.film_apps import StandInFilmApps

            found = StandInFilmApps(k)
        else:
            found = WorkstationFilmApps()
        k.runtime[RUNTIME_KEY] = found
    return found


__all__ = ["KNOWN_APPS", "NOT_LOOKED_FOR", "RUNTIME_KEY", "FilmApps", "WorkstationFilmApps", "cannot_open", "film_apps_for"]
