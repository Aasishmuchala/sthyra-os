"""Where the Guard keeps the studio's keys, and which key store a Guard uses.

A key goes one way: `settings.storeKey` hands the entered text to the key store and keeps only that a key is present.
No RPC method and no MCP tool reads a key back: `read_for_use` is for the Guard's own code (the Anthropic proxy, the
Connectors), never for an answer, a log line, History or a file of the Guard's own (architecture 11).

Each Guard has one key store, made on first use: the Windows credential store in carrier mode on Windows, else a
key store in memory (tests, the stand-in, the Mac), which forgets every key when the Guard stops.
"""

from __future__ import annotations

import sys
from typing import TYPE_CHECKING, Protocol, runtime_checkable

from .memory import MemoryKeyStore

if TYPE_CHECKING:
    from ..config import GuardConfig
    from ..kernel import GuardKernel

# Where a Guard keeps its key store among its per-Guard values (`k.runtime`).
RUNTIME_KEY = "keyStore"


@runtime_checkable
class KeyStore(Protocol):
    """The studio's keys, by key id (`key-anthropic`, `key-higgsfield`, …)."""

    def store(self, key_id: str, value: str) -> None:
        """Keeps the key, replacing any key stored under this id."""
        ...

    def remove(self, key_id: str) -> None:
        """Forgets the key. Removing a key that is not there does nothing."""
        ...

    def present(self, key_id: str) -> bool:
        """Whether a key is stored under this id. Never says anything about the key itself."""
        ...

    def read_for_use(self, key_id: str) -> str | None:
        """The key, for the Guard's own code to use at once, or None. Never put it in an answer, a log or a file."""
        ...


def default_key_store(config: GuardConfig) -> KeyStore:
    """The key store a Guard in this mode uses on this machine."""
    if config.mode == "carrier" and sys.platform == "win32":
        # [win] architecture 11: the Guard with the carrier on the workstation keeps the studio's keys in the credential store.
        from .windows import WindowsCredentialStore

        return WindowsCredentialStore()
    return MemoryKeyStore()


def key_store(k: GuardKernel) -> KeyStore:
    """This Guard's key store, made on first use."""
    store = k.runtime.get(RUNTIME_KEY)
    if store is None:
        store = default_key_store(k.config)
        k.runtime[RUNTIME_KEY] = store
    return store


def install_key_store(k: GuardKernel, store: KeyStore) -> None:
    """Gives this Guard a key store of the caller's choosing (tests)."""
    k.runtime[RUNTIME_KEY] = store
