"""Shared fixtures, and the loopback-only socket guard for the whole suite (rule 4).

Every socket connect and every name lookup that is not this machine's loopback fails at once, so no test can reach
the network, even by mistake.
"""

from __future__ import annotations

import ipaddress
import socket
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig, default_contract_dir
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"

_real_connect = socket.socket.connect
_real_connect_ex = socket.socket.connect_ex
_real_getaddrinfo = socket.getaddrinfo


class OutsideCallBlocked(OSError):
    """A test tried to reach something that is not this machine."""


def _is_loopback_host(host: Any) -> bool:
    if host is None:
        return True
    if isinstance(host, bytes):
        host = host.decode("ascii", "replace")
    if host in ("localhost", ""):
        return True
    try:
        return ipaddress.ip_address(str(host).split("%", 1)[0]).is_loopback
    except ValueError:
        return False


def _allowed(sock: socket.socket, address: Any) -> bool:
    if sock.family not in (socket.AF_INET, socket.AF_INET6):
        return True
    return isinstance(address, tuple) and _is_loopback_host(address[0])


def _guarded_connect(self: socket.socket, address: Any) -> Any:
    if not _allowed(self, address):
        raise OutsideCallBlocked(f"blocked a connection to {address!r}: tests reach only 127.0.0.1")
    return _real_connect(self, address)


def _guarded_connect_ex(self: socket.socket, address: Any) -> Any:
    if not _allowed(self, address):
        raise OutsideCallBlocked(f"blocked a connection to {address!r}: tests reach only 127.0.0.1")
    return _real_connect_ex(self, address)


def _guarded_getaddrinfo(host: Any, *args: Any, **kwargs: Any) -> Any:
    if not _is_loopback_host(host):
        raise OutsideCallBlocked(f"blocked a name lookup of {host!r}: tests reach only 127.0.0.1")
    return _real_getaddrinfo(host, *args, **kwargs)


socket.socket.connect = _guarded_connect  # type: ignore[method-assign]
socket.socket.connect_ex = _guarded_connect_ex  # type: ignore[method-assign]
socket.getaddrinfo = _guarded_getaddrinfo  # type: ignore[assignment]


@pytest.fixture(scope="session")
def contract_dir() -> Path:
    return default_contract_dir()


@pytest.fixture
def config(tmp_path: Path, contract_dir: Path) -> GuardConfig:
    return GuardConfig(data_dir=tmp_path / "data", mode="test", contract_dir=contract_dir)


@pytest.fixture
def world(config: GuardConfig) -> GuardKernel:
    """A Guard on the sample world at NOW, with no scene sink (the scene goes nowhere)."""
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
