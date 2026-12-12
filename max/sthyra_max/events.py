"""Events from the scene to whoever listens: selection, open, save, reset.

Inside Max nobody outside can listen directly, so the bound scene's events also wait in a bounded queue here, and the
Guard collects them by calling `drain()` through the carrier. `entry.bind` points the queue at the bound scene.
"""

from __future__ import annotations

import json
import threading
from collections import deque
from typing import Any, Callable, Protocol

EVENT_KINDS = ("selection-changed", "file-opened", "file-saved", "scene-reset")
# The first item of a drain when older events had to make room for newer ones: {"kind": DROPPED, "detail": {"count": n}}.
DROPPED = "dropped"
QUEUE_LIMIT = 1000

Callback = Callable[[dict[str, Any]], None]


class _Listenable(Protocol):
    def on(self, kind: str, callback: Callback) -> Callable[[], None]: ...


class EventEmitter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subs: dict[str, list[Callback]] = {kind: [] for kind in EVENT_KINDS}

    def on(self, kind: str, callback: Callback) -> Callable[[], None]:
        if kind not in self._subs:
            raise ValueError(f"There is no event called {kind}.")
        with self._lock:
            self._subs[kind].append(callback)

        def off() -> None:
            with self._lock:
                if callback in self._subs[kind]:
                    self._subs[kind].remove(callback)

        return off

    def emit(self, kind: str, detail: dict[str, Any] | None = None) -> None:
        with self._lock:
            callbacks = list(self._subs.get(kind, ()))
        for callback in callbacks:
            try:
                callback(dict(detail or {}))
            except Exception:
                # A listener that fails must not stop the scene's own work.
                pass


def _plain(detail: Any) -> dict[str, Any]:
    """The detail as plain JSON values, so a drain can always be put into words. Anything else becomes {}."""
    if not isinstance(detail, dict):
        return {}
    try:
        plain = json.loads(json.dumps(detail, allow_nan=False, default=str))
    except (TypeError, ValueError):
        return {}
    return plain if isinstance(plain, dict) else {}


class EventQueue:
    """Scene events waiting to be collected, oldest first. Thread-safe and bounded: when it is full the oldest event
    makes room, and the next drain starts with how many were dropped."""

    def __init__(self, limit: int = QUEUE_LIMIT) -> None:
        if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1:
            raise ValueError("The queue needs room for at least one event.")
        self.limit = limit
        self._lock = threading.Lock()
        self._items: deque[dict[str, Any]] = deque()
        self._dropped = 0

    def push(self, kind: str, detail: dict[str, Any] | None = None) -> None:
        item = {"kind": str(kind), "detail": _plain(detail or {})}
        with self._lock:
            if len(self._items) >= self.limit:
                self._items.popleft()
                self._dropped += 1
            self._items.append(item)

    def drain(self) -> list[dict[str, Any]]:
        """Everything queued, oldest first, and an empty queue after."""
        with self._lock:
            items = list(self._items)
            self._items.clear()
            dropped, self._dropped = self._dropped, 0
        if dropped:
            items.insert(0, {"kind": DROPPED, "detail": {"count": dropped}})
        return items

    def listen(self, scene: _Listenable) -> Callable[[], None]:
        """Queue every event the scene reports. Returns the function that stops it."""
        offs: list[Callable[[], None]] = []
        for kind in EVENT_KINDS:
            try:
                offs.append(scene.on(kind, lambda detail, k=kind: self.push(k, detail)))
            except Exception:
                # A scene that cannot report one kind still reports the others, and the entry points still work.
                continue

        def off() -> None:
            for stop in offs:
                try:
                    stop()
                except Exception:
                    pass
            offs.clear()

        return off


_queue = EventQueue()


def listen(scene: _Listenable) -> Callable[[], None]:
    """Queue the scene's events for `drain()`. `entry.bind` calls this for the bound scene."""
    return _queue.listen(scene)


def drain() -> list[dict[str, Any]]:
    """What the Guard collects through the carrier: [{kind, detail}], oldest first; the queue is empty after."""
    return _queue.drain()
