"""Sthyra Desk: the studio's one place for clients, people, tasks and deadlines, read for a Project. Read only: the
Guard never writes to Desk and never keeps its own copy of what Desk owns, apart from the last read.

The projects area keeps the rules (the Project must exist; a Project Desk does not know reads as not linked; reading
writes no History) and reaches Desk through `Desk`:
- `StandInDesk` (sthyra_guard.standin.desk) in stand-in and test modes, on the world's Desk data;
- `StudioDesk` with the carrier: it needs Desk's address and the key the owner stores; until both exist and reading
  Desk is written, no Project reads as linked.

`desk_for(k)` gives the Guard's one Desk, chosen by its mode; a test may put its own in `k.runtime[RUNTIME_KEY]`.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Protocol

if TYPE_CHECKING:
    from ..kernel import GuardKernel

RUNTIME_KEY = "adapter.desk"

DEADLINE_STATES = ("ahead", "due-soon", "late", "done")
TASK_STATES = ("to-do", "doing", "done")


class DeskUnreachable(Exception):
    """Desk could not be read just now (its address did not answer, or it refused the key). The last read stands."""


class Desk(Protocol):
    def read(self, project: dict[str, Any]) -> dict[str, Any] | None:
        """What Desk says about the Project now, `{deskProjectName, readAt, deadlines, tasks}`, or None when Desk does
        not link it. Raises DeskUnreachable when Desk cannot be read."""
        ...


class StudioDesk:
    """Desk on the studio's network. Nothing here reaches it yet."""

    def read(self, project: dict[str, Any]) -> dict[str, Any] | None:
        # [key] Desk: read the Project's deadlines and tasks from Sthyra Desk at its address, with the key the owner
        # stores, and find which Desk project links this one (a Project is linked from Desk); until then none is linked.
        return None


def _text(value: Any) -> str | None:
    return value if isinstance(value, str) else None


def desk_read(value: Any) -> dict[str, Any] | None:
    """What a Desk read may say, and nothing else: the fields of a DeskView without `linked`. Rows that do not have
    the shape are left out. None when the read is not an object."""
    if not isinstance(value, dict):
        return None
    deadlines = []
    for row in value.get("deadlines") or []:
        if not isinstance(row, dict) or row.get("state") not in DEADLINE_STATES:
            continue
        if _text(row.get("id")) is None or _text(row.get("title")) is None or _text(row.get("dueAt")) is None:
            continue
        deadlines.append({"id": row["id"], "title": row["title"], "dueAt": row["dueAt"], "state": row["state"]})
    tasks = []
    for row in value.get("tasks") or []:
        if not isinstance(row, dict) or row.get("state") not in TASK_STATES:
            continue
        if _text(row.get("id")) is None or _text(row.get("title")) is None or _text(row.get("assignee")) is None:
            continue
        tasks.append({"id": row["id"], "title": row["title"], "assignee": row["assignee"], "state": row["state"], "dueAt": _text(row.get("dueAt"))})
    return {
        "deskProjectName": _text(value.get("deskProjectName")),
        "readAt": _text(value.get("readAt")) or "",
        "deadlines": deadlines,
        "tasks": tasks,
    }


def desk_for(k: GuardKernel) -> Desk:
    """The Guard's Desk: the stand-in on world data in stand-in and test modes, else the studio's."""
    found = k.runtime.get(RUNTIME_KEY)
    if found is None:
        if k.config.uses_stand_in:
            from ..standin.desk import StandInDesk

            found = StandInDesk(k)
        else:
            found = StudioDesk()
        k.runtime[RUNTIME_KEY] = found
    return found


__all__ = ["RUNTIME_KEY", "Desk", "DeskUnreachable", "StudioDesk", "desk_for", "desk_read"]
