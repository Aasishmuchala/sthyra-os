"""Ids in the sample Guard's formats. Ids are counters: the same calls consume them in the same order (rule 6)."""

from __future__ import annotations

from typing import MutableMapping

# The counters of `State.counters` in app/src/guard/sample/store.ts.
COUNTERS = ("change", "quote", "message", "history", "other", "sequence")


def pad_id(prefix: str, n: int) -> str:
    """`padId` of rules.ts: `${prefix}-${String(n).padStart(4, '0')}`."""
    return f"{prefix}-{str(n).rjust(4, '0')}"


def next_id(counters: MutableMapping[str, int], counter: str, prefix: str) -> str:
    """`Store.nextId`: answers the counter's present number and moves it on by one."""
    if counter not in COUNTERS:
        raise ValueError(f"{counter!r} is not a counter")
    n = counters[counter]
    counters[counter] = n + 1
    return pad_id(prefix, n)
