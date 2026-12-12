"""The Guard's error, its codes, and the sentinel for a method that answers nothing.

A GuardError is the only error that leaves the Guard with its own code; anything else is answered as
"The Guard could not finish this request." (C2).
"""

from __future__ import annotations

from typing import Any, Final

# The exact list of `GuardErrorCode` in app/src/guard/types.ts, in its order.
GUARD_ERROR_CODES: Final[tuple[str, ...]] = (
    "not-found",
    "invalid-state",
    "invalid-input",
    "standing-approval-unavailable",
    "locked-set",
    "objects-differ",
    "cap-exceeded",
    "nda",
    "concept-not-deliverable",
    "holding-checks-not-passed",
    "sign-in-unavailable",
    "connector-unavailable",
    "extension-off",
    "max-unavailable",
    "scene-not-in-project",
    "scene-open-elsewhere",
    "confirmation-needed",
    "project-archived",
    "licence-note-incomplete",
    "no-official-route",
    "unknown-source",
    "artist-must-be-present",
    "one-at-a-time",
    "generated-asset-not-promoted",
    "pre-render-check-needed",
    "no-machine-with-enough-memory",
    "app-not-found",
    "unknown-sources-in-pack",
)

NOT_BUILT: Final = "Not built yet."


class GuardError(Exception):
    """What the Guard refuses or cannot find, with one of GUARD_ERROR_CODES and a sentence a person can read."""

    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None) -> None:
        if code not in GUARD_ERROR_CODES:
            raise ValueError(f"{code!r} is not a Guard error code")
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details

    def to_wire(self) -> dict[str, Any]:
        """The `error` object of a C2 reply."""
        out: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details is not None:
            out["details"] = self.details
        return out

    def __repr__(self) -> str:
        return f"GuardError({self.code!r}, {self.message!r})"


def not_built() -> GuardError:
    """What a method answers until a later task builds it."""
    return GuardError("invalid-state", NOT_BUILT)


class _Undefined:
    """A method that returns nothing (TypeScript `undefined`): the reply carries no `value` key, unlike None (null)."""

    _instance: _Undefined | None = None

    def __new__(cls) -> _Undefined:
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    def __bool__(self) -> bool:
        return False

    def __repr__(self) -> str:
        return "UNDEFINED"

    def __copy__(self) -> _Undefined:
        return self

    def __deepcopy__(self, memo: dict[int, Any]) -> _Undefined:
        return self


UNDEFINED: Final = _Undefined()
