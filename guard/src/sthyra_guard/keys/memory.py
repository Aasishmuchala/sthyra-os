"""A key store in memory: for tests, the stand-in and the Mac. It forgets every key when the Guard stops."""

from __future__ import annotations

import threading


class MemoryKeyStore:
    """Keys by id, in this process only. Its text form names how many keys it holds, never a key."""

    def __init__(self) -> None:
        self._keys: dict[str, str] = {}
        self._lock = threading.Lock()

    def store(self, key_id: str, value: str) -> None:
        if not isinstance(key_id, str) or not isinstance(value, str):
            raise TypeError("a key id and a key are text")
        with self._lock:
            self._keys[key_id] = value

    def remove(self, key_id: str) -> None:
        with self._lock:
            self._keys.pop(key_id, None)

    def present(self, key_id: str) -> bool:
        with self._lock:
            return key_id in self._keys

    def read_for_use(self, key_id: str) -> str | None:
        with self._lock:
            return self._keys.get(key_id)

    def __repr__(self) -> str:
        with self._lock:
            count = len(self._keys)
        return f"MemoryKeyStore({count} stored)"

    __str__ = __repr__

    def __reduce__(self) -> tuple[type, tuple[()]]:
        # A copy or a pickle of the store carries no key.
        return (MemoryKeyStore, ())
