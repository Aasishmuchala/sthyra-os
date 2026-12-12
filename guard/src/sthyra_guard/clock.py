"""Clocks, and ISO timestamps written exactly as JavaScript's `Date.prototype.toISOString` writes them.

Times are kept as integer milliseconds since the epoch, so arithmetic matches the sample Guard's.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
ISO_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")


def iso_from_ms(ms: int) -> str:
    """`new Date(ms).toISOString()` for years 0 to 9999."""
    moment = _EPOCH + timedelta(milliseconds=ms)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def ms_from_iso(text: str) -> int:
    """Milliseconds since the epoch of an ISO timestamp (`Z` or an offset; milliseconds optional)."""
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    moment = datetime.fromisoformat(text)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    delta = moment - _EPOCH
    return (delta.days * 86_400 + delta.seconds) * 1000 + delta.microseconds // 1000


def is_iso(value: object) -> bool:
    """A string written by `toISOString`, the only timestamp form the Guard stores."""
    return isinstance(value, str) and ISO_PATTERN.match(value) is not None


def month_of(iso: str) -> tuple[str, str]:
    """(YYYY, MM) of an ISO timestamp, in UTC."""
    return iso[0:4], iso[5:7]


class Clock(Protocol):
    def now_ms(self) -> int: ...

    def describe(self) -> dict[str, object]:
        """The `clock` of `/rpc/_describe`: `{fixedAt, offsetMs}`."""
        ...


@dataclass(frozen=True)
class SystemClock:
    """The workstation's clock, moved by `offset_ms`."""

    offset_ms: int = 0

    def now_ms(self) -> int:
        return time.time_ns() // 1_000_000 + self.offset_ms

    def describe(self) -> dict[str, object]:
        return {"fixedAt": None, "offsetMs": self.offset_ms}


@dataclass(frozen=True)
class FixedClock:
    """A clock that stands still, as the vectors' `now: () => new Date(...)`."""

    at_ms: int

    @classmethod
    def at(cls, iso: str) -> FixedClock:
        return cls(ms_from_iso(iso))

    def now_ms(self) -> int:
        return self.at_ms

    def describe(self) -> dict[str, object]:
        return {"fixedAt": iso_from_ms(self.at_ms), "offsetMs": 0}


def now_iso(clock: Clock) -> str:
    return iso_from_ms(clock.now_ms())
