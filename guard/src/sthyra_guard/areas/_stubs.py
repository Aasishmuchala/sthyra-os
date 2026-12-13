"""A stub for every method of the contract that has no handler yet, and what a stub answers.

Every method of the contract now has a real handler, and `registry.check` refuses to start a Guard while any method is
still bound to a stub, so no request can reach this answer: it is kept for a method added to the contract before its
handler exists, which then stops the start instead of answering.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Final

from ..errors import GuardError
from ..registry import bind, client_methods, internal_methods

NOT_BUILT: Final = "Not built yet."


def not_built() -> GuardError:
    """What a stub answers."""
    return GuardError("invalid-state", NOT_BUILT)


def not_built_handler(k: Any, *args: Any) -> Any:
    """The handler every stub is bound to."""
    raise not_built()


def stub(name: str) -> None:
    """Binds the stub to `name` unless a real handler is bound already."""
    bind(name, not_built_handler, stub=True)


def register_stubs(contract_dir: Path) -> int:
    """Binds a stub to each method that has no handler yet. Answers how many methods the contract names."""
    names = client_methods(contract_dir) + internal_methods(contract_dir)
    for name in names:
        stub(name)
    return len(names)
