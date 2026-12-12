"""`/rpc/<member>.<method>` and `/rpc/_describe` (C2).

A method's answer: 200 `{ok: true, value}`, or `{ok: true}` with no `value` when it answers nothing (UNDEFINED); a
GuardError: 400 (404 for `not-found`) with its code, message and details; anything else: 500 `invalid-state`.
The handler runs in a worker thread under the world's lock, and the state is written back before the answer leaves.
The log holds the method's name, how long it took and the outcome's code, never a value.
"""

from __future__ import annotations

import inspect
import logging
import time
from typing import TYPE_CHECKING, Any, Callable

from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from .. import registry
from ..clock import SystemClock
from ..errors import UNDEFINED, GuardError
from ..jsonio import StrictJsonError, dumps, loads
from .auth import authorised, error_body, unauthorised

if TYPE_CHECKING:
    from ..kernel import GuardKernel
    from .app import ServerContext

log = logging.getLogger("sthyra_guard.rpc")

NO_SUCH_METHOD = "The Guard has no such method."
COULD_NOT_FINISH = "The Guard could not finish this request. Look at Changes and History for what it made."
COULD_NOT_READ = "The Guard could not read this request."
WRONG_VALUES = "The Guard could not read this request: it does not have the values this method takes."

_signatures: dict[Callable[..., Any], inspect.Signature] = {}


def _takes(fn: Callable[..., Any], args: list[Any]) -> bool:
    signature = _signatures.get(fn)
    if signature is None:
        signature = inspect.signature(fn)
        _signatures[fn] = signature
    try:
        signature.bind(None, *args)
    except TypeError:
        return False
    return True


def json_reply(status: int, body: dict[str, Any]) -> Response:
    return Response(dumps(body), status_code=status, media_type="application/json")


def dispatch(kernel: GuardKernel, name: str, args: list[Any]) -> tuple[int, str]:
    """Calls one method and turns its outcome into C2's status and body (JSON text)."""
    started = time.monotonic()
    outcome = "ok"
    status = 200
    try:
        found = registry.binding(name)
        if found is None:
            raise GuardError("not-found", NO_SUCH_METHOD)
        if not _takes(found.fn, args):
            raise GuardError("invalid-input", WRONG_VALUES)
        with kernel.lock:
            try:
                value = kernel.call(name, args)
                text = dumps({"ok": True} if value is UNDEFINED else {"ok": True, "value": value})
            finally:
                kernel.persist()
    except GuardError as error:
        outcome = error.code
        status = 404 if error.code == "not-found" else 400
        text = dumps({"ok": False, "error": error.to_wire()})
    except Exception as error:  # noqa: BLE001 - only a GuardError says what was done; anything else may have done work
        outcome = f"invalid-state ({type(error).__name__})"
        status = 500
        text = dumps(error_body("invalid-state", COULD_NOT_FINISH))
    log.info("%s %.1fms %s", name, (time.monotonic() - started) * 1000, outcome)
    return status, text


def _parse_args(raw: bytes) -> list[Any]:
    if not raw.strip():
        return []
    try:
        body = loads(raw)
    except StrictJsonError:
        raise GuardError("invalid-input", COULD_NOT_READ) from None
    if not isinstance(body, dict):
        raise GuardError("invalid-input", COULD_NOT_READ)
    args = body.get("args", [])
    if not isinstance(args, list):
        raise GuardError("invalid-input", COULD_NOT_READ)
    return args


async def call(request: Request) -> Response:
    ctx: ServerContext = request.app.state.ctx
    if not authorised(request, ctx):
        return unauthorised()
    name = request.path_params["name"]
    if name not in ctx.answered:
        return JSONResponse(error_body("not-found", NO_SUCH_METHOD), status_code=404)
    try:
        kernel = ctx.kernel_for(request)
        args = _parse_args(await request.body())
    except GuardError as error:
        status = 404 if error.code == "not-found" else 400
        return json_reply(status, {"ok": False, "error": error.to_wire()})
    status, text = await run_in_threadpool(dispatch, kernel, name, args)
    return Response(text, status_code=status, media_type="application/json")


async def describe(request: Request) -> Response:
    """`GET /rpc/_describe`: where answers come from, the clock, and the methods answered in this mode."""
    ctx: ServerContext = request.app.state.ctx
    if not authorised(request, ctx):
        return unauthorised()
    clock: dict[str, object] = SystemClock().describe()
    if ctx.mode == "test":
        if request.headers.get("x-sthyra-world"):
            try:
                clock = ctx.kernel_for(request).describe_clock()
            except GuardError as error:
                status = 404 if error.code == "not-found" else 400
                return json_reply(status, {"ok": False, "error": error.to_wire()})
    elif ctx.kernel is not None:
        clock = ctx.kernel.describe_clock()
    return json_reply(
        200,
        {
            "source": "max" if ctx.mode == "carrier" else "stand-in",
            "demo": ctx.mode in ("stand-in", "test"),
            "clock": clock,
            "methods": ctx.described,
        },
    )
