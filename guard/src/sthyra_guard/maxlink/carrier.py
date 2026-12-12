"""CarrierMaxLink: the Max link (C3) through the carrier, our pinned copy of `cl0nazepamm/3dsmax-mcp` (ADR-0001).

Every request reaches Max as one of the fixed texts of template.py, run by the carrier inside one Max window aimed at by
its pid (`expected_pid`: a call that would reach another Max is refused and nothing is sent). The carrier's codes become
C3's codes here, and every sentence a person can read is the Guard's own: the carrier's message text can quote the
request, so it is never passed on.

Two refinements of C3's table, both on the safe side: MAX_BUSY (and BLOCKED_BY_DIALOG) for a call the carrier had
already sent becomes `outcome-unknown`, because the carrier's notes say such a call keeps running in Max; and a reply
that cannot be read after the text ran is `outcome-unknown`, so the Guard settles it by reading fingerprints again.

Events: the Max-side package queues the bound scene's events (`sthyra_max.events`); this link collects them every
500 ms with the drain template, and tells listeners when a Max window starts, goes, is busy, waits on a dialog or is
free again.
"""

from __future__ import annotations

import os
import subprocess
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from ..jsonio import StrictJsonError, loads
from . import template
from .carrier_client import CarrierClient, normalise_instances, normalise_reply
from .protocol import MAX_CALL_ERROR_CODES, MaxCallResult, MaxEvent, MaxInstanceInfo

# [box] 5: how often the Max windows are asked for their queued events; each ask is one short call on Max's main thread.
POLL_INTERVAL_S = 0.5
# As long as the carrier itself waits for a Max window's pipe before answering MAX_BUSY.
PIPE_WAIT_S = 10.0
# Past a call's own timeout: the carrier's reply deadline is that timeout plus 10 s; the Guard gives it 20 s more.
WAIT_BEYOND_S = 30.0
# Longer than the pipe wait, so a busy answer that came before sending is told apart by time alone if need be.
DRAIN_TIMEOUT_S = 20.0
DESCRIBE_TIMEOUT_S = 20.0
LAUNCH_TIMEOUT_S = 300.0
LAUNCH_CHECK_S = 1.0

SCENE_EVENTS = ("selection-changed", "file-opened", "file-saved", "scene-reset")
DROPPED = "dropped"
STATE_EVENTS = {"connected": "free", "busy": "busy", "dialog-waiting": "dialog", "not-responding": "busy"}
STATE_FOR_CODE = {"busy": "busy", "dialog": "dialog-waiting", "not-responding": "not-responding"}
# Codes that come from the Max side's own answer: Max was reachable and free to answer.
ANSWERED_CODES = ("unknown-action", "bad-values", "unknown-object", "failed")
UNDO_OUTCOMES = ("committed", "cancelled", "none")

# C3's mapping of the carrier's codes, and the two codes the carrier documents that C3 does not name.
CARRIER_CODES: dict[str, str] = {
    "MAX_BUSY": "busy",
    "USER_BUSY": "busy",
    "BLOCKED_BY_DIALOG": "dialog",
    "MAX_NOT_RESPONDING": "not-responding",
    "TARGET_UNAVAILABLE": "gone",
    "TARGET_MISMATCH": "target-mismatch",
    "REQUEST_OUTCOME_UNKNOWN": "outcome-unknown",
    "BAD_PARAM": "bad-values",
    "AMBIGUOUS": "target-mismatch",
    "UNSAVED_CHANGES": "failed",
}
MESSAGES: dict[str, str] = {
    "MAX_BUSY": "Max is busy with a long job.",
    "USER_BUSY": "Max is busy: an operation is open in Max by hand.",
    "BLOCKED_BY_DIALOG": "A dialog is waiting in Max.",
    "MAX_NOT_RESPONDING": "Max is not responding.",
    "TARGET_UNAVAILABLE": "That Max window is not there any more.",
    "TARGET_MISMATCH": "The request would have reached another Max window, so nothing was sent.",
    "AMBIGUOUS": "Several Max windows have just opened and it is not clear which one was meant, so nothing was sent.",
    "REQUEST_OUTCOME_UNKNOWN": "The request reached Max, but its answer did not arrive.",
    "BAD_PARAM": "The carrier did not accept the request, so nothing was sent.",
    "UNSAVED_CHANGES": "Max refused, because the open scene has unsaved changes.",
}
STILL_RUNNING = "Max is still working on the request, and its answer did not arrive in time."
NO_ANSWER = "Max did not answer in time, so what it did is not known."
CARRIER_FAILED = "The carrier failed while carrying the request, so what Max did is not known."
UNREADABLE = "Max answered in a way the Guard cannot read, so what it did is not known."
NOT_IN_MAX = "The request did not run inside Max, so nothing in the scene was touched."
SCRIPT_FAILED = "Max could not run the request, and its undo step was cancelled."
ROLLBACK_INCOMPLETE = "Max could not run the request, and its undo step may not have been fully cancelled."
CANNOT_SEND = "The request's values cannot be put into words for Max."
GONE = "That Max window is not there any more."
BUSY_HERE = "Max is busy with another request."


class MaxLaunchError(RuntimeError):
    """Max could not be started, or did not appear in time."""


def failure(code: str, message: str, undo: Literal["committed", "cancelled", "none"] = "none") -> MaxCallResult:
    return {"ok": False, "value": None, "error": {"code": code, "message": message}, "undo": undo}  # type: ignore[typeddict-item]


def start_max(scene_path: str) -> int:
    """Start 3ds Max on a scene file. Returns the pid of the program started."""
    # [box][win] 5: the program file of the installed 3ds Max; STHYRA_MAX_EXE overrides it.
    program = os.environ.get("STHYRA_MAX_EXE") or r"C:\Program Files\Autodesk\3ds Max 2026\3dsmax.exe"
    try:
        # The scene path is one argument; no shell reads it.
        return subprocess.Popen([program, scene_path]).pid
    except OSError:
        raise MaxLaunchError("Max could not be started.") from None


@dataclass
class _Window:
    pid: int
    id: str
    title: str | None = None
    fileName: str | None = None
    path: str | None = None
    maxVersion: str = ""
    renderer: str = ""
    state: str = "connected"
    described: bool = False
    # Held from the moment a text is handed to the carrier until the carrier answers, even after the Guard stops waiting.
    lock: threading.Lock = field(default_factory=threading.Lock)


@dataclass
class _Outcome:
    kind: Literal["reply", "raised", "timeout"]
    reply: Any
    elapsed: float


def _text(value: Any) -> str | None:
    return value if isinstance(value, str) else None


def _was_sent(error: dict[str, Any], code: str, elapsed: float, timeout_s: float) -> bool:
    """Whether a busy or dialog answer came after the carrier had sent the text into Max."""
    if isinstance(error.get("request_sent"), bool):
        return bool(error["request_sent"])
    if isinstance(error.get("retryable"), bool):
        return not error["retryable"]
    if code == "BLOCKED_BY_DIALOG":
        # [box] Stage 0 C3 step 5: a call held by a dialog does not run once the dialog closes (C3 treats it as refused).
        return False
    # Before sending, the carrier answers MAX_BUSY within its 10 s pipe wait; after sending, only past the reply deadline.
    return elapsed >= timeout_s


def carrier_failure(reply: dict[str, Any], elapsed: float, timeout_s: float) -> MaxCallResult:
    """A carrier refusal (a normalised reply with ok false) as C3's result."""
    error = reply.get("error") if isinstance(reply.get("error"), dict) else {}
    code = error.get("code") if isinstance(error.get("code"), str) else "UNKNOWN"
    if code == "UNREADABLE_REPLY":
        return failure("outcome-unknown", UNREADABLE)
    if code in ("MAX_BUSY", "BLOCKED_BY_DIALOG") and _was_sent(error, code, elapsed, timeout_s):
        return failure("outcome-unknown", STILL_RUNNING)
    mapped = CARRIER_CODES.get(code)
    if mapped is not None:
        return failure(mapped, MESSAGES[code])
    if error.get("rollback_incomplete") is True:
        return failure("outcome-unknown", ROLLBACK_INCOMPLETE)
    # Any other code: the text itself raised in Max (the package not loaded, no scene bound, an interruption), and the
    # carrier rolled its undo step back. The entry points never raise once bound, so no Typed Action ran halfway.
    # [box] Stage 0 C4: a text that raises leaves nothing in the scene and no entry in Max's undo list.
    return failure("failed", SCRIPT_FAILED, "cancelled")


def from_entry(result: Any) -> MaxCallResult:
    """The Max side's JSON answer (C4) as C3's result. Anything unreadable is `outcome-unknown`: the text ran."""
    data = result
    if isinstance(result, (str, bytes)):
        try:
            data = loads(result)
        except StrictJsonError:
            return failure("outcome-unknown", UNREADABLE)
    # [box] Stage 0 C2: the carrier gives back the `result` variable (a str) unchanged; a dict is read the same way.
    if not isinstance(data, dict):
        return failure("outcome-unknown", UNREADABLE)
    v, ok, undo, error = data.get("v"), data.get("ok"), data.get("undo"), data.get("error")
    if isinstance(v, bool) or v != template.PROTOCOL or not isinstance(ok, bool) or undo not in UNDO_OUTCOMES:
        return failure("outcome-unknown", UNREADABLE)
    if ok:
        if error is not None:
            return failure("outcome-unknown", UNREADABLE)
        return {"ok": True, "value": data.get("value"), "error": None, "undo": undo}
    if not isinstance(error, dict) or not isinstance(error.get("code"), str) or not isinstance(error.get("message"), str):
        return failure("outcome-unknown", UNREADABLE)
    code = error["code"] if error["code"] in MAX_CALL_ERROR_CODES else "failed"
    return failure(code, error["message"], undo)


class CarrierMaxLink:
    """C3 over a CarrierClient. Thread-safe; the Guard calls it from worker threads."""

    def __init__(
        self,
        client: CarrierClient,
        *,
        poll_interval_s: float | None = POLL_INTERVAL_S,
        launcher: Callable[[str], int | None] = start_max,
        monotonic: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        pipe_wait_s: float = PIPE_WAIT_S,
        wait_beyond_s: float = WAIT_BEYOND_S,
        launch_timeout_s: float = LAUNCH_TIMEOUT_S,
    ) -> None:
        self._client = client
        self._poll_interval_s = poll_interval_s
        self._launcher = launcher
        self._monotonic = monotonic
        self._sleep = sleep
        self._pipe_wait_s = pipe_wait_s
        self._wait_beyond_s = wait_beyond_s
        self._launch_timeout_s = launch_timeout_s
        self._lock = threading.RLock()
        self._windows: dict[int, _Window] = {}
        self._listed = False
        self._listeners: list[Callable[[MaxEvent], None]] = []
        self._dropped: dict[str, int] = {}
        self._stop = threading.Event()
        self._poller: threading.Thread | None = None

    # ----- the contract -----

    def instances(self) -> list[MaxInstanceInfo]:
        windows = self._refresh()
        for window in windows:
            if not window.described:
                self._describe(window)
        return [self._info(w) for w in windows]

    def call(
        self,
        instance_id: str,
        action: str,
        values: dict[str, Any],
        *,
        undo_label: str | None = None,
        timeout_s: float = 130,
    ) -> MaxCallResult:
        if not isinstance(action, str) or not isinstance(values, dict) or not (undo_label is None or isinstance(undo_label, str)):
            return failure("bad-values", CANNOT_SEND)
        try:
            # [box] question 9: the Max side's undo group runs inside the carrier's own undo step for the text; a
            # committed group is one step under `undo_label` and a cancelled one leaves no entry (Stage 0 C4).
            code = template.action_code(template.action_request(action, values, undo_label))
        except (TypeError, ValueError, RecursionError):
            return failure("bad-values", CANNOT_SEND)
        return self._send(instance_id, code, timeout_s)

    def run_free_script(
        self,
        instance_id: str,
        language: Literal["python", "maxscript"],
        code: str,
        *,
        undo_label: str,
        timeout_s: float = 600,
    ) -> MaxCallResult:
        if not isinstance(language, str) or not isinstance(code, str) or not isinstance(undo_label, str):
            return failure("bad-values", CANNOT_SEND)
        try:
            text = template.free_script_code(template.free_script_request(language, code, undo_label))
        except (TypeError, ValueError, RecursionError):
            return failure("bad-values", CANNOT_SEND)
        return self._send(instance_id, text, timeout_s)

    def subscribe(self, listener: Callable[[MaxEvent], None]) -> Callable[[], None]:
        with self._lock:
            self._listeners.append(listener)
            self._start_polling()

        def off() -> None:
            with self._lock:
                if listener in self._listeners:
                    self._listeners.remove(listener)

        return off

    def launch(self, scene_path: str) -> MaxInstanceInfo:
        self._refresh()
        with self._lock:
            before = set(self._windows)
        started_pid = self._launcher(scene_path)
        deadline = self._monotonic() + self._launch_timeout_s
        while True:
            # [box] 5: a Max started here appears in the carrier's list once its startup file has run.
            fresh = [w for w in self._refresh() if w.pid not in before]
            window = next((w for w in fresh if w.pid == started_pid), fresh[0] if fresh else None)
            if window is not None:
                self._describe(window)
                return self._info(window)
            if self._monotonic() >= deadline:
                raise MaxLaunchError("Max did not start in time.")
            self._sleep(LAUNCH_CHECK_S)

    # ----- beyond the contract -----

    def poll_once(self) -> None:
        """One round of event collection: the window list, then each free window's queued events."""
        for window in self._refresh():
            # [box] 5: Max's callbacks have queued the artist's own selection, open, save and reset by the time this runs.
            outcome = self._exchange(window, template.DRAIN_CODE, DRAIN_TIMEOUT_S, wait_s=0)
            if outcome is not None:
                self._take_events(window, outcome)

    def dropped_events(self, instance_id: str) -> int:
        """How many events a Max window's queue had to drop since this link started."""
        with self._lock:
            return self._dropped.get(instance_id, 0)

    def close(self) -> None:
        self._stop.set()
        poller = self._poller
        if poller is not None and poller is not threading.current_thread():
            poller.join(timeout=5)

    # ----- internals -----

    def _start_polling(self) -> None:
        if self._poll_interval_s is None or (self._poller is not None and self._poller.is_alive()):
            return
        self._stop.clear()
        self._poller = threading.Thread(target=self._poll_loop, name="sthyra-carrier-events", daemon=True)
        self._poller.start()

    def _poll_loop(self) -> None:
        interval = float(self._poll_interval_s or POLL_INTERVAL_S)
        while not self._stop.wait(interval):
            try:
                self.poll_once()
            except Exception:
                # One bad round must not end event collection.
                continue

    def _refresh(self) -> list[_Window]:
        """The carrier's window list, kept in step with what this link knows; `started` and `gone` on each change."""
        try:
            rows = normalise_instances(self._client.list_instances())
            listed = True
        except Exception:
            rows, listed = [], False
        started: list[_Window] = []
        gone: list[_Window] = []
        with self._lock:
            if not listed:
                return list(self._windows.values())
            pids = list(dict.fromkeys(r["pid"] for r in rows))
            for row in rows:
                window = self._windows.get(row["pid"])
                if window is None:
                    window = _Window(pid=row["pid"], id=f"max-{row['pid']}")
                    self._windows[row["pid"]] = window
                    if self._listed:
                        started.append(window)
                window.title = row["title"]
            for pid in [p for p in self._windows if p not in pids]:
                gone.append(self._windows.pop(pid))
            self._listed = True
            current = [self._windows[p] for p in pids]
        for window in gone:
            self._emit(window.id, "gone", {})
        for window in started:
            self._emit(window.id, "started", {})
        return current

    def _window(self, instance_id: str) -> _Window | None:
        for attempt in range(2):
            with self._lock:
                for window in self._windows.values():
                    if window.id == instance_id:
                        return window
            if attempt == 0:
                self._refresh()
        return None

    def _info(self, window: _Window) -> MaxInstanceInfo:
        return {
            "id": window.id,
            "pid": window.pid,
            "fileName": window.fileName,
            "path": window.path,
            "maxVersion": window.maxVersion,
            "renderer": window.renderer,
            "state": window.state,  # type: ignore[typeddict-item]
        }

    def _exchange(self, window: _Window, code: str, timeout_s: float, *, wait_s: float) -> _Outcome | None:
        """Hand one text to the carrier for one window. None when the window is still busy with an earlier text."""
        got = window.lock.acquire(timeout=wait_s) if wait_s > 0 else window.lock.acquire(blocking=False)
        if not got:
            return None
        started = self._monotonic()
        box: dict[str, Any] = {}
        done = threading.Event()

        def work() -> None:
            try:
                box["reply"] = self._client.run_python(code, expected_pid=window.pid, timeout_s=timeout_s)
            except BaseException:
                box["raised"] = True
            finally:
                window.lock.release()
                done.set()

        threading.Thread(target=work, name=f"sthyra-carrier-{window.pid}", daemon=True).start()
        finished = done.wait(timeout_s + self._wait_beyond_s)
        elapsed = self._monotonic() - started
        if not finished:
            return _Outcome("timeout", None, elapsed)
        if "raised" in box:
            return _Outcome("raised", None, elapsed)
        return _Outcome("reply", box.get("reply"), elapsed)

    def _result(self, outcome: _Outcome, timeout_s: float) -> MaxCallResult:
        if outcome.kind == "timeout":
            return failure("outcome-unknown", NO_ANSWER)
        if outcome.kind == "raised":
            return failure("outcome-unknown", CARRIER_FAILED)
        reply = normalise_reply(outcome.reply)
        if not reply["ok"]:
            return carrier_failure(reply, outcome.elapsed, timeout_s)
        # [box] Stage 0 C2: `ran_in` says where the text ran; with where="max" it is always "max".
        if reply.get("ran_in", "max") != "max":
            return failure("failed", NOT_IN_MAX)
        return from_entry(reply.get("result"))

    def _send(self, instance_id: str, code: str, timeout_s: float) -> MaxCallResult:
        window = self._window(instance_id)
        if window is None:
            return failure("gone", GONE)
        outcome = self._exchange(window, code, timeout_s, wait_s=self._pipe_wait_s)
        if outcome is None:
            return failure("busy", BUSY_HERE)
        result = self._result(outcome, timeout_s)
        self._note(window, result)
        return result

    def _describe(self, window: _Window) -> None:
        code = template.action_code(template.action_request("scene.summary", {}, None))
        outcome = self._exchange(window, code, DESCRIBE_TIMEOUT_S, wait_s=0)
        if outcome is None:
            return
        result = self._result(outcome, DESCRIBE_TIMEOUT_S)
        value = result.get("value")
        if result["ok"] and isinstance(value, dict):
            window.fileName, window.path = _text(value.get("fileName")), _text(value.get("path"))
            window.maxVersion = _text(value.get("maxVersion")) or str(value.get("maxVersion") or "")
            window.renderer = _text(value.get("renderer")) or ""
            window.described = True
        self._note(window, result)

    def _note(self, window: _Window, result: MaxCallResult) -> None:
        """A call's outcome says how the window is: answered means free; busy, dialog and not responding as they say."""
        error = result.get("error")
        code = error.get("code") if isinstance(error, dict) else None
        if result.get("ok") or code in ANSWERED_CODES:
            self._set_state(window, "connected")
        elif code in STATE_FOR_CODE:
            self._set_state(window, STATE_FOR_CODE[code])

    def _set_state(self, window: _Window, state: str) -> None:
        with self._lock:
            if window.state == state:
                return
            window.state = state
        self._emit(window.id, STATE_EVENTS[state], {"state": state})

    def _take_events(self, window: _Window, outcome: _Outcome) -> None:
        if outcome.kind != "reply":
            window.described = False
            return
        reply = normalise_reply(outcome.reply)
        if not reply["ok"]:
            result = carrier_failure(reply, outcome.elapsed, DRAIN_TIMEOUT_S)
            if result["error"] and result["error"]["code"] in ("outcome-unknown", "failed"):
                window.described = False
            self._note(window, result)
            return
        if reply.get("ran_in", "max") != "max":
            return
        items: Any = reply.get("result")
        if isinstance(items, (str, bytes)):
            try:
                items = loads(items)
            except StrictJsonError:
                items = None
        if not isinstance(items, list):
            window.described = False
            return
        self._set_state(window, "connected")
        for item in items:
            if not isinstance(item, dict):
                continue
            kind = item.get("kind")
            detail = item.get("detail") if isinstance(item.get("detail"), dict) else {}
            if kind == DROPPED:
                count = detail.get("count")
                if isinstance(count, int) and not isinstance(count, bool) and count > 0:
                    with self._lock:
                        self._dropped[window.id] = self._dropped.get(window.id, 0) + count
                window.described = False
                continue
            if kind not in SCENE_EVENTS:
                continue
            if kind in ("file-opened", "file-saved"):
                window.fileName = _text(detail.get("fileName")) or window.fileName
                window.path = _text(detail.get("path")) or window.path
                window.described = False
            elif kind == "scene-reset":
                window.fileName, window.path, window.described = None, None, False
            self._emit(window.id, kind, detail)

    def _emit(self, instance_id: str, kind: str, detail: dict[str, Any]) -> None:
        with self._lock:
            listeners = list(self._listeners)
        for listener in listeners:
            try:
                listener({"instanceId": instance_id, "kind": kind, "detail": dict(detail)})  # type: ignore[typeddict-item]
            except Exception:
                # A listener that fails must not stop the others or event collection.
                pass
