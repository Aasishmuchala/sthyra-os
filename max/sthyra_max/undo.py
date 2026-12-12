"""Undo groups: a list of inverse steps, run newest first to cancel or undo the whole group."""

from __future__ import annotations

from typing import Callable


class UndoGroup:
    """One labelled undo step. Every write inside it records how to put things back."""

    def __init__(self, label: str) -> None:
        self.label = label
        self._inverse: list[Callable[[], None]] = []

    @property
    def writes(self) -> int:
        return len(self._inverse)

    def record(self, inverse: Callable[[], None]) -> None:
        self._inverse.append(inverse)

    def rollback(self) -> None:
        while self._inverse:
            self._inverse.pop()()


class UndoStack:
    """The committed groups, newest last. Max keeps a bounded list; so does this."""

    def __init__(self, depth: int = 100) -> None:
        self._depth = depth
        self._groups: list[UndoGroup] = []

    def push(self, group: UndoGroup) -> None:
        self._groups.append(group)
        del self._groups[: max(0, len(self._groups) - self._depth)]

    def pop(self) -> UndoGroup | None:
        return self._groups.pop() if self._groups else None

    def clear(self) -> None:
        self._groups.clear()

    def __len__(self) -> int:
        return len(self._groups)
