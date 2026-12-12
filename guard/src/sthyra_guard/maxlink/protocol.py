"""The Max link (C3): how the Guard reaches a 3ds Max window. Only the Guard talks to Max (P3).

Synchronous; the Guard calls it from worker threads. Implementations: `sthyra_max.standin.StandInMaxLink` (the
stand-in, in-process) and `sthyra_guard.maxlink.carrier.CarrierMaxLink` (through the carrier).
"""

from __future__ import annotations

from typing import Any, Callable, Literal, Protocol, TypedDict, runtime_checkable

MaxInstanceState = Literal["connected", "busy", "dialog-waiting", "not-responding"]
MaxCallErrorCode = Literal[
    "busy",
    "dialog",
    "not-responding",
    "gone",
    "target-mismatch",
    "outcome-unknown",
    "unknown-action",
    "bad-values",
    "unknown-object",
    "failed",
]
UndoOutcome = Literal["committed", "cancelled", "none"]
MaxEventKind = Literal[
    "selection-changed", "file-opened", "file-saved", "scene-reset", "busy", "free", "dialog", "gone", "started"
]

MAX_CALL_ERROR_CODES: tuple[str, ...] = (
    "busy",
    "dialog",
    "not-responding",
    "gone",
    "target-mismatch",
    "outcome-unknown",
    "unknown-action",
    "bad-values",
    "unknown-object",
    "failed",
)


class MaxInstanceInfo(TypedDict):
    id: str
    pid: int
    fileName: str | None
    path: str | None
    maxVersion: str
    renderer: str
    state: MaxInstanceState


class MaxCallError(TypedDict):
    code: MaxCallErrorCode
    message: str


class MaxCallResult(TypedDict):
    ok: bool
    value: Any
    error: MaxCallError | None
    undo: UndoOutcome


class MaxEvent(TypedDict):
    instanceId: str
    kind: MaxEventKind
    detail: dict[str, Any]


@runtime_checkable
class MaxLink(Protocol):
    def instances(self) -> list[MaxInstanceInfo]: ...

    def call(
        self,
        instance_id: str,
        action: str,
        values: dict[str, Any],
        *,
        undo_label: str | None = None,
        timeout_s: float = 130,
    ) -> MaxCallResult: ...

    def run_free_script(
        self,
        instance_id: str,
        language: Literal["python", "maxscript"],
        code: str,
        *,
        undo_label: str,
        timeout_s: float = 600,
    ) -> MaxCallResult: ...

    def subscribe(self, listener: Callable[[MaxEvent], None]) -> Callable[[], None]: ...

    def launch(self, scene_path: str) -> MaxInstanceInfo: ...


# Architecture 4.8: what a Max link error becomes as a refusal. The other codes are the Guard's to decide per call.
REFUSAL_FOR_ERROR: dict[str, str] = {
    "busy": "max-busy",
    "dialog": "max-dialog",
    "not-responding": "max-not-responding",
    "gone": "max-not-connected",
}

# The longest page `objects.list` answers (C4).
OBJECTS_PAGE = 500


def call_ok(result: MaxCallResult) -> bool:
    return bool(result.get("ok"))


def error_code(result: MaxCallResult) -> str | None:
    error = result.get("error")
    return error.get("code") if isinstance(error, dict) else None
