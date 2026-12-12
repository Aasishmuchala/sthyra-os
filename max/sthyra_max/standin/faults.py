"""Ways to make the stand-in misbehave on purpose. Each is a plain function on a StandInMaxLink."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .maxlink import StandInMaxLink

STATES = ("connected", "busy", "dialog-waiting", "not-responding")


def set_state(link: "StandInMaxLink", instance_id: str, state: str) -> None:
    """Put one Max window in a state: connected, busy, dialog-waiting or not-responding."""
    if state not in STATES:
        raise ValueError(f"state must be one of: {', '.join(STATES)}.")
    link._set_state(instance_id, state)


def set_running(link: "StandInMaxLink", running: bool) -> None:
    """False: every window is gone. True: they are back."""
    link._set_running(running)


def fail_next(link: "StandInMaxLink", action: str, after_writes: int = 0) -> None:
    """The next call of `action` raises after `after_writes` writes inside its undo group."""
    link._fail_next[action] = after_writes


def lose_reply_next(link: "StandInMaxLink", action: str) -> None:
    """The next call of `action` does its work, then the reply is lost: outcome-unknown."""
    link._lose_reply.add(action)


def disturb(link: "StandInMaxLink", object_id: str, instance_id: str | None = None) -> None:
    """Move a locked object a little, outside any undo group, as a hand edit in Max would."""
    link._disturb(object_id, instance_id)
