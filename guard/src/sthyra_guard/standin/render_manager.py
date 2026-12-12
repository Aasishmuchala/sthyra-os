"""The render area's stand-ins, on the world's data: the render manager with the world's Pool, and Vantage.

`StandInRenderManager` answers the Pool as the world holds it (`k.state["pool"]`, which `render.cancel` and
`render.retry` keep up to date), and the attempts and V-Ray messages the world recorded for its seeded jobs. It takes an
order only when the frozen copy it renders from and its own folder exist on disk, as the real manager would; the queue
itself stays the Guard's (`k.state["renderJobs"]`), as in the sample, so nothing is queued twice.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..adapters.render_manager import RenderOrder
from ..errors import GuardError

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The attempts of the world's jobs that had more than one, or whose one attempt had a reason.
SEEDED_ATTEMPTS: dict[str, list[dict[str, Any]]] = {
    "job-0439": [
        {"n": 1, "workstation": "WS-02", "outcome": "failed", "reason": "Taken back by Dev at 12%. The job went back to the queue."},
        {"n": 2, "workstation": "WS-04", "outcome": "failed", "reason": "Out of memory at 37%. This camera needs about 160 GB; WS-04 has 128 GB."},
    ],
}

# V-Ray's messages for the world's jobs, as read from its log: minutes after the job was submitted, then the line.
SEEDED_MESSAGES: dict[str, list[tuple[int, str]]] = {
    "job-0439": [
        (2, "Attempt 1 on WS-02: loading the frozen copy"),
        (9, "Building the light cache"),
        (31, "Stopped: WS-02 was taken back by its artist"),
        (34, "Attempt 2 on WS-04: loading the frozen copy"),
        (41, "Building the light cache: 100%"),
        (77, "Rendering bucket 412 of 1110"),
        (77, "error: Not enough memory to allocate 3.8 GB for the frame buffer"),
        (77, "error: The render stopped at 37%"),
    ],
    "job-0441": [
        (2, "Loading the frozen copy"),
        (8, "Building the light cache: 100%"),
        (74, "Rendering bucket 710 of 1110"),
    ],
    "job-0442": [
        (3, "Loading the frozen copy"),
        (11, "Building the light cache: 64%"),
    ],
    "job-0436": [
        (2, "Loading the frozen copy"),
        (9, "Building the light cache: 100%"),
        (148, "Frame saved"),
        (148, "Render finished in 2 h 26 min"),
    ],
    "job-0437": [
        (2, "Loading the frozen copy"),
        (10, "Building the light cache: 100%"),
        (152, "Frame saved"),
        (152, "Render finished in 2 h 30 min"),
    ],
    "job-0438": [
        (2, "Loading the frozen copy"),
        (8, "Building the light cache: 100%"),
        (141, "warning: 3 textures were loaded at reduced size"),
        (143, "Frame saved"),
        (143, "Render finished in 2 h 21 min"),
    ],
}

# Vantage on the stand-in's workstation.
VANTAGE_VERSION = "3.5"

ORDER_REFUSED = "The render manager did not take the render: its frozen copy or its folder is missing. Nothing was sent."


class StandInRenderManager:
    """The render manager on the world's data. The Pool is the world's; nothing leaves this machine."""

    def __init__(self, k: GuardKernel) -> None:
        self._k = k
        # Every order taken, in order, for a test to read. Kept in memory only, as the manager's own queue would be.
        self.taken: list[RenderOrder] = []

    def connected(self) -> bool:
        return True

    def pool(self) -> list[dict[str, Any]]:
        return self._k.state["pool"]

    def send(self, orders: list[RenderOrder]) -> None:
        if any(not order.scene_file.is_file() or not order.output_folder.is_dir() for order in orders):
            raise GuardError("invalid-state", ORDER_REFUSED)
        self.taken.extend(orders)

    def attempts(self, job_id: str) -> list[dict[str, Any]]:
        return [dict(a) for a in SEEDED_ATTEMPTS.get(job_id, [])]

    def messages(self, job_id: str) -> list[tuple[int, str]] | None:
        found = SEEDED_MESSAGES.get(job_id)
        return list(found) if found is not None else None


class StandInVantage:
    """Vantage on the stand-in's workstation: installed, and its live link starts at once."""

    def __init__(self) -> None:
        # The Max windows whose live link was started, for a test to read.
        self.started: list[str] = []

    def installed(self) -> tuple[bool, str | None]:
        return True, VANTAGE_VERSION

    def start_live_link(self, instance_id: str) -> None:
        self.started.append(instance_id)


__all__ = ["ORDER_REFUSED", "SEEDED_ATTEMPTS", "SEEDED_MESSAGES", "VANTAGE_VERSION", "StandInRenderManager", "StandInVantage"]
