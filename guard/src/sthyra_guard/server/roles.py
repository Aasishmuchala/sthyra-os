"""Role tokens (C7): who is calling on `/mcp/role/<roleId>`.

The Guard issues one token for one Project, one session and one Role (`ai.openTurn`), keeps it in memory only and
revokes every token of a session when the session ends. A token is never written to disk, logged or answered twice:
the registry keeps only its SHA-256 digest, so even the Guard's own memory does not hold the token after `issue`
returns it. A lookup by digest says nothing about the token through its timing.

One registry per Guard, in `k.runtime` (`registry_for(k)`), so `ai.openTurn` and the MCP routes share it.
"""

from __future__ import annotations

import hashlib
import secrets
import threading
from dataclasses import dataclass
from typing import TYPE_CHECKING

from ..core.rules import is_known_role

if TYPE_CHECKING:
    from ..kernel import GuardKernel

RUNTIME_KEY = "roleTokens"


@dataclass(frozen=True, eq=False)
class RoleToken:
    """What one token was issued for. Compared by identity: a revoked entry is never the same as a new one."""

    project_id: str
    session_id: str
    role: str


def _digest(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


class RoleTokenRegistry:
    """The Role tokens of one Guard, in memory only."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._by_digest: dict[bytes, RoleToken] = {}

    def issue(self, project_id: str, session_id: str, role: str) -> str:
        """A new token for this Project, session and Role. Only the ten Roles on the Guard's own list get one."""
        if not isinstance(project_id, str) or not project_id or not isinstance(session_id, str) or not session_id:
            raise ValueError("a Role token needs a Project and a session")
        if not is_known_role(role):
            raise ValueError("a Role token is issued only for a Role on the Guard's own list")
        token = secrets.token_urlsafe(32)
        with self._lock:
            self._by_digest[_digest(token)] = RoleToken(project_id, session_id, role)
        return token

    def validate(self, token: object) -> RoleToken | None:
        """What the token was issued for, or None when it is not one the Guard issued or its session has ended."""
        if not isinstance(token, str) or not token:
            return None
        with self._lock:
            return self._by_digest.get(_digest(token))

    def active(self, entry: RoleToken) -> bool:
        """Whether this entry is still issued: checked again at the moment a request is decided (P2)."""
        with self._lock:
            return any(held is entry for held in self._by_digest.values())

    def revoke_session(self, session_id: str) -> int:
        """Revokes every token of the session. Answers how many there were."""
        with self._lock:
            ended = [d for d, entry in self._by_digest.items() if entry.session_id == session_id]
            for digest in ended:
                del self._by_digest[digest]
        return len(ended)

    def __len__(self) -> int:
        with self._lock:
            return len(self._by_digest)


_made = threading.Lock()


def registry_for(k: GuardKernel) -> RoleTokenRegistry:
    """The Guard's one registry of Role tokens, made on first use. Never waits for the kernel's lock, so the server's
    event loop can check a token while a long request holds the kernel."""
    with _made:
        found = k.runtime.get(RUNTIME_KEY)
        if not isinstance(found, RoleTokenRegistry):
            found = RoleTokenRegistry()
            k.runtime[RUNTIME_KEY] = found
        return found


__all__ = ["RoleToken", "RoleTokenRegistry", "registry_for"]
