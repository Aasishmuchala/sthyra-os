"""The carrier as the Guard's Max link sees it: list the Max windows, run one text inside one of them.

The carrier is our pinned copy of `cl0nazepamm/3dsmax-mcp` v2.0.1 (ADR-0001, Stage 0 A3). What its public pages say
(docs/ADVANCED.md at v2.0.1 and on master, docs/CHANGELOG.md, the v2.0.1 release notes):

- its `maxmcp.mx` package "works from any Python process that can import `maxmcp`";
- one named pipe per Max window; one request at a time to each Max; `list_max_instances`, `select_max_instance`,
  `get_selected_max_instance`, `release_max_instance` choose the window, and the selection belongs to the process;
- `run_python(code)` takes `code`, `timeout_s`, `where` ("max" or "server") and `expected_pid`; inside Max a script is
  one undo step, rolled back entirely if it raises; `print()` output and a `result` variable come back with the reply;
- replies are `{ok, result}` or `{ok, error}`, with `ran_in`, `note` and `transport`;
- codes: MAX_BUSY (before sending, `request_sent: false` and retryable; after the reply deadline, sent and still
  running), MAX_NOT_RESPONDING, BLOCKED_BY_DIALOG, USER_BUSY, TARGET_UNAVAILABLE, TARGET_MISMATCH, AMBIGUOUS,
  REQUEST_OUTCOME_UNKNOWN, BAD_PARAM (raised as `mx.MaxToolError`), UNSAVED_CHANGES;
- pipe 10 s, reply deadline about 130 s or the call's own timeout plus 10 s.

How a separate process makes those calls (the import path, the call names and their reply shapes) is not on those pages,
so each such line carries a workstation marker. Replies are normalised here to {ok, result, ran_in} or {ok, error: {code, message,
request_sent?, retryable?}}. The carrier's own message text stays inside this module's reply and is never shown to a
person or written to a log by the Guard: it can quote the request.
"""

from __future__ import annotations

import importlib
import json
import re
import sys
import threading
from typing import Any, Callable, Protocol, runtime_checkable

CODE_SHAPE = re.compile(r"^[A-Z][A-Z0-9_]{1,63}$")
# `request_sent` and `retryable` are named in ADVANCED.md at v2.0.1.
# [box] Stage 0 C4: the name of the field that says a rollback was incomplete (CHANGELOG 2.0 says the reply says so).
FLAGS = ("request_sent", "retryable", "rollback_incomplete")


@runtime_checkable
class CarrierClient(Protocol):
    def list_instances(self) -> list[dict[str, Any]]:
        """Every Max window the carrier can reach: [{pid, title?, minimized?, foreground?}]."""
        ...

    def run_python(self, code: str, *, expected_pid: int, timeout_s: float) -> dict[str, Any]:
        """Run `code` inside the Max window with that pid: {ok, result, ran_in?} or {ok: False, error: {code, message}}."""
        ...


class CarrierUnavailable(RuntimeError):
    """The carrier's package cannot be used on this machine."""


def _error(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"ok": False, "error": {"code": code, "message": message, **extra}}


def normalise_reply(reply: Any) -> dict[str, Any]:
    """Any reply the carrier gives, as {ok, result, ran_in} or {ok: False, error: {code, message, ...}}."""
    if isinstance(reply, (str, bytes)):
        # [box] Stage 0 C2: whether the reply arrives as JSON text or as a dict.
        try:
            reply = json.loads(reply, parse_constant=_refuse_constant)
        except ValueError:
            return _error("UNREADABLE_REPLY", "The carrier's answer was not JSON.")
    if not isinstance(reply, dict) or not isinstance(reply.get("ok"), bool):
        return _error("UNREADABLE_REPLY", "The carrier's answer had no ok field.")
    out: dict[str, Any] = {"ok": reply["ok"]}
    if isinstance(reply.get("ran_in"), str):
        out["ran_in"] = reply["ran_in"]
    if reply["ok"]:
        out["result"] = reply.get("result")
        return out
    raw = reply.get("error")
    error: dict[str, Any] = {}
    if isinstance(raw, dict):
        code = raw.get("code")
        error["code"] = code if isinstance(code, str) and CODE_SHAPE.match(code) else "UNKNOWN"
        error["message"] = raw.get("message") if isinstance(raw.get("message"), str) else ""
        for flag in FLAGS:
            if isinstance(raw.get(flag), bool):
                error[flag] = raw[flag]
    elif isinstance(raw, str):
        # [box] Stage 0 C2: an error given as a bare string, either a code or a sentence.
        error = {"code": raw if CODE_SHAPE.match(raw) else "UNKNOWN", "message": raw}
    else:
        error = {"code": "UNKNOWN", "message": ""}
    for flag in FLAGS:
        # [box] Stage 0 C3: whether these flags sit in the error or beside it.
        if flag not in error and isinstance(reply.get(flag), bool):
            error[flag] = reply[flag]
    out["error"] = error
    return out


def normalise_instances(reply: Any) -> list[dict[str, Any]]:
    """`list_max_instances`' answer as [{pid, title, minimized, foreground}]; rows without a whole-number pid are left out."""
    if isinstance(reply, (str, bytes)):
        try:
            reply = json.loads(reply, parse_constant=_refuse_constant)
        except ValueError:
            return []
    if isinstance(reply, dict):
        # [box] Stage 0 C1: the list sits under `result`, and under `instances` inside it or as the result itself.
        inner = reply.get("result", reply)
        reply = inner.get("instances") if isinstance(inner, dict) else inner
    if not isinstance(reply, list):
        return []
    rows = []
    for item in reply:
        if not isinstance(item, dict):
            continue
        pid = item.get("pid")
        if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 0:
            continue
        rows.append({
            "pid": pid,
            "title": item.get("title") if isinstance(item.get("title"), str) else None,
            "minimized": item.get("minimized") is True,
            "foreground": item.get("foreground") is True,
        })
    return rows


def _refuse_constant(name: str) -> Any:
    raise ValueError(f"{name} is not a JSON number")


class MaxmcpCarrierClient:
    """The carrier's own Python package, imported the first time it is needed, on Windows only.

    Select and run happen under one lock: the carrier's selection belongs to this process, so two threads must never
    interleave a select and a run. Calls to different Max windows therefore wait for each other here.
    """

    def __init__(self, *, import_module: Callable[[str], Any] = importlib.import_module, platform: str = sys.platform) -> None:
        self._import = import_module
        self._platform = platform
        self._lock = threading.Lock()
        self._mx: Any = None
        self._selected: int | None = None

    def _tools(self) -> Any:
        if self._mx is None:
            if self._platform != "win32":
                raise CarrierUnavailable("The carrier runs on Windows only.")
            # [box] Stage 0 A3: `maxmcp.mx` is the module a separate Python process imports (ADVANCED.md names the package).
            self._mx = self._import("maxmcp.mx")
        # [box] Stage 0 A3: the carrier's tools are reached as `mx.tools.<name>(**arguments)` from outside a script too.
        return self._mx.tools

    def list_instances(self) -> list[dict[str, Any]]:
        try:
            tools = self._tools()
        except (CarrierUnavailable, ImportError):
            return []
        # [box] Stage 0 C1: `list_max_instances()` takes no arguments, names each window's pid, and does not move the
        # selection (it is called outside the lock, so a long run elsewhere does not hold up the window list).
        return normalise_instances(tools.list_max_instances())

    def run_python(self, code: str, *, expected_pid: int, timeout_s: float) -> dict[str, Any]:
        try:
            tools = self._tools()
        except (CarrierUnavailable, ImportError):
            return _error("TARGET_UNAVAILABLE", "The carrier is not installed here.", request_sent=False)
        with self._lock:
            for attempt in (1, 2):
                fresh = self._selected != expected_pid
                try:
                    if fresh:
                        # [box] Stage 0 C3: `select_max_instance(pid=...)` aims every later call at that window.
                        picked = normalise_reply(tools.select_max_instance(pid=expected_pid))
                        if not picked["ok"]:
                            return picked
                        self._selected = expected_pid
                    # [box] Stage 0 C2: `run_python(code=, timeout_s=, where="max", expected_pid=)` from a separate process.
                    reply = normalise_reply(tools.run_python(code=code, timeout_s=timeout_s, where="max", expected_pid=expected_pid))
                except Exception as exc:
                    self._selected = None
                    return _from_exception(exc)
                code_back = None if reply["ok"] else reply["error"]["code"]
                if code_back in ("TARGET_MISMATCH", "TARGET_UNAVAILABLE", "AMBIGUOUS"):
                    self._selected = None
                if code_back == "TARGET_MISMATCH" and not fresh and attempt == 1:
                    # The selection had moved since this client made it. A mismatch sends nothing, so select and try once more.
                    continue
                return reply
        return reply


def _from_exception(exc: Exception) -> dict[str, Any]:
    code = getattr(exc, "code", None)
    if isinstance(code, str) and CODE_SHAPE.match(code):
        return _error(code, "The carrier refused the call.")
    if type(exc).__name__ == "MaxToolError":
        # [box] Stage 0 C2: `mx.MaxToolError` is raised before anything reaches Max (CHANGELOG 2.0).
        return _error("BAD_PARAM", "The carrier refused the call's arguments.", request_sent=False)
    # Anything else: the call may or may not have reached Max.
    return _error("REQUEST_OUTCOME_UNKNOWN", "The carrier failed while carrying the call.")
