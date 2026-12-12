"""A stub answering "Not built yet." for every method of the contract, until a real handler is bound for it."""

from __future__ import annotations

from pathlib import Path

from ..registry import client_methods, internal_methods, stub


def register_stubs(contract_dir: Path) -> int:
    """Binds a stub to each method that has no handler yet. Answers how many methods the contract names."""
    names = client_methods(contract_dir) + internal_methods(contract_dir)
    for name in names:
        stub(name)
    return len(names)
