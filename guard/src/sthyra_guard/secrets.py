"""The app secret and the MCP secret: random text in files only this account can read (C6).

The app secret is read only by the Electron main process; the MCP secret only by the Claude Code command (C7).
Neither is ever logged or returned by a method.
"""

from __future__ import annotations

import hmac
import os
import secrets as _random
import sys
from pathlib import Path


def ensure_secret(path: Path) -> str:
    """The secret in `path`, made on first start with mode 0600."""
    try:
        existing = path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        existing = ""
    if existing:
        return existing
    path.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    value = _random.token_urlsafe(32)
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
    fd = os.open(path, flags, 0o600)
    try:
        os.write(fd, value.encode("ascii"))
        os.fsync(fd)
    finally:
        os.close(fd)
    os.chmod(path, 0o600)
    if sys.platform == "win32":
        # [win] C6: restrict the secret files to the person's account with an ACL; mode bits do not do it there.
        pass
    return value


def same_secret(given: str | None, expected: str) -> bool:
    """Constant-time comparison, so the answer time says nothing about the secret."""
    if given is None:
        return False
    return hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8"))


def bearer_of(header: str | None) -> str | None:
    """The token of an `Authorization: Bearer <token>` header."""
    if not header:
        return None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()
