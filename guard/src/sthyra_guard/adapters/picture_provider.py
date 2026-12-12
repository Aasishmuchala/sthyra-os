"""The outside services that make a Finish or a Concept from a render or a viewport grab (Higgsfield, Runway).

The pictures area keeps the rules (a Finish only from a real render, NDA, a Quote before every paid picture, the Concept
mark, the preservation check) and only asks the service for the picture itself, once its Quote is accepted, through
`PictureProvider`:
- `StandInPictureProvider` (sthyra_guard.standin.picture_provider) in stand-in and test modes: it draws the world's
  sources as stand-in renders and makes each picture from them here, on this machine;
- `ConnectorPictureProvider` with the carrier: not connected until each service's calls are written with its key.

`picture_provider_for(k)` gives the Guard's one provider, chosen by its mode; a test may put its own in
`k.runtime[RUNTIME_KEY]`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

from ..errors import GuardError

if TYPE_CHECKING:
    from ..kernel import GuardKernel

RUNTIME_KEY = "adapter.picture-provider"

# What each service calls the model it makes a Finish and a Concept with.
MODELS: dict[str, dict[str, str]] = {"higgsfield": {"finish": "Relight", "concept": "Sketch"}}


def not_connected(connector_name: str) -> str:
    return f"{connector_name} cannot make pictures for Sthyra OS yet, so nothing was made or spent."


@dataclass(frozen=True)
class PictureOrder:
    """One picture to make, as the Guard hands it over once its Quote was accepted."""

    connector_id: str
    connector_name: str
    label: str
    instruction: str
    # The source as the pictures area keeps it (its id, kind, camera, file name).
    source: dict[str, Any]
    # The source picture on disk; the only picture that leaves the studio for this order.
    source_path: Path
    # Where the service's picture is written. The Guard names it; the service never chooses a path.
    dest: Path


@dataclass(frozen=True)
class PictureMade:
    file: Path
    model: str | None


class PictureProvider(Protocol):
    def ready(self, connector_id: str) -> bool:
        """Whether a picture can be asked of this Connector's service at all. Asked before any Quote is made."""
        ...

    def source_file(self, source: dict[str, Any]) -> Path | None:
        """The source picture on disk, when this provider supplies it (the stand-in's sources); else None."""
        ...

    def make(self, order: PictureOrder) -> PictureMade:
        """Makes the picture at `order.dest`, or raises a GuardError and leaves nothing there."""
        ...


class ConnectorPictureProvider:
    """Higgsfield and Runway through their Connectors. Nothing here reaches them yet."""

    def ready(self, connector_id: str) -> bool:
        # [key] Stage 9: Higgsfield and Runway are asked here once the studio stores each key and their calls are
        # written; until then no Quote is made for a picture.
        return False

    def source_file(self, source: dict[str, Any]) -> Path | None:
        return None

    def make(self, order: PictureOrder) -> PictureMade:
        # [key] Stage 9: send the source picture and the instruction to the service, write its answer at order.dest.
        raise GuardError("connector-unavailable", not_connected(order.connector_name))


def picture_provider_for(k: GuardKernel) -> PictureProvider:
    """The Guard's picture provider: the stand-in in stand-in and test modes, else the Connectors' services."""
    found = k.runtime.get(RUNTIME_KEY)
    if found is None:
        if k.config.uses_stand_in:
            from ..standin.picture_provider import StandInPictureProvider

            found = StandInPictureProvider(k.config.media_dir)
        else:
            found = ConnectorPictureProvider()
        k.runtime[RUNTIME_KEY] = found
    return found


__all__ = ["MODELS", "RUNTIME_KEY", "ConnectorPictureProvider", "PictureMade", "PictureOrder", "PictureProvider", "not_connected", "picture_provider_for"]
