"""The render manager: the outside program that runs the Pool's queue (Pulze RenderFlow on the workstation).

The render area keeps the Guard's rules (the pre-render check, the memory rule, a frozen copy and a new folder per job)
and hands each job to the render manager only once they pass. The manager is reached through `RenderManager`:
- `StandInRenderManager` (sthyra_guard.standin.render_manager) in stand-in and test modes: the world's Pool, and the
  attempts and V-Ray messages the world recorded for its jobs;
- `PulzeRenderManager` with the carrier: not connected until the trial is done and its calls are written.

`render_manager_for(k)` gives the Guard's one manager, chosen by its mode; a test may put its own in
`k.runtime[RUNTIME_KEY]`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

from ..errors import GuardError

if TYPE_CHECKING:
    from ..kernel import GuardKernel

RUNTIME_KEY = "adapter.render-manager"

NOT_CONNECTED = "The render manager is not connected to Sthyra OS yet, so nothing was sent to the Pool."
POOL_NOT_CONNECTED = "The render manager is not connected to Sthyra OS yet, so the Pool cannot be read."


@dataclass(frozen=True)
class RenderOrder:
    """One camera to render, as the Guard hands it over once every rule passed."""

    job_id: str
    project_id: str
    camera: str
    resolution: str
    when: str
    # The frozen copy the job renders from, saved by 3ds Max for this send only.
    scene_file: Path
    # The job's own new folder.
    output_folder: Path
    memory_need_gb: int


class RenderManager(Protocol):
    def connected(self) -> bool:
        """Whether the manager can be asked at all. Reads ask only when it is."""
        ...

    def pool(self) -> list[dict[str, Any]]:
        """The Pool's workstations as PoolWorkstation rows, as the manager reports them now."""
        ...

    def send(self, orders: list[RenderOrder]) -> None:
        """Queues every order, or none: raises a GuardError and queues nothing when one cannot be taken."""
        ...

    def attempts(self, job_id: str) -> list[dict[str, Any]]:
        """The attempts the manager recorded for a job, oldest first: {n, workstation, outcome, reason}."""
        ...

    def messages(self, job_id: str) -> list[tuple[int, str]] | None:
        """V-Ray's messages for a job, as (minutes after it was sent, line); None when the manager has none."""
        ...


class PulzeRenderManager:
    """Pulze RenderFlow, the render manager the studio trials. Nothing here reaches it yet."""

    def connected(self) -> bool:
        # [vendor] Pulze RenderFlow trial: its job, queue and Pool calls are written here once the trial confirms them.
        return False

    def pool(self) -> list[dict[str, Any]]:
        raise GuardError("invalid-state", POOL_NOT_CONNECTED)

    def send(self, orders: list[RenderOrder]) -> None:
        # [box] Pool: whether a Pool workstation renders the frozen .max as it is or needs a V-Ray scene exported from
        # it first; prove one job from a frozen copy on the workstation before this sends anything.
        raise GuardError("invalid-state", NOT_CONNECTED)

    def attempts(self, job_id: str) -> list[dict[str, Any]]:
        return []

    def messages(self, job_id: str) -> list[tuple[int, str]] | None:
        return None


def render_manager_for(k: GuardKernel) -> RenderManager:
    """The Guard's render manager: the stand-in on world data in stand-in and test modes, else Pulze RenderFlow."""
    found = k.runtime.get(RUNTIME_KEY)
    if found is None:
        if k.config.uses_stand_in:
            from ..standin.render_manager import StandInRenderManager

            found = StandInRenderManager(k)
        else:
            found = PulzeRenderManager()
        k.runtime[RUNTIME_KEY] = found
    return found


__all__ = ["NOT_CONNECTED", "POOL_NOT_CONNECTED", "RUNTIME_KEY", "PulzeRenderManager", "RenderManager", "RenderOrder", "render_manager_for"]
