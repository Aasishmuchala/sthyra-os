"""`GET /events`: the Guard's events as a text/event-stream (C2).

One `event: guard` with `data: {"topic", "projectId"}` per GuardEvent, and a `: ping` comment when the stream opens
and every `ping_s` seconds (15 by default). Events come from worker threads; each stream has its own queue.
"""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, Any, AsyncIterator

from starlette.requests import Request
from starlette.responses import Response, StreamingResponse

from ..errors import GuardError
from ..jsonio import dumps
from .auth import authorised, unauthorised
from .rpc import json_reply

if TYPE_CHECKING:
    from .app import ServerContext

PING = b": ping\n\n"


def frame(event: dict[str, Any]) -> bytes:
    return f"event: guard\ndata: {dumps(event)}\n\n".encode("utf-8")


async def events(request: Request) -> Response:
    ctx: ServerContext = request.app.state.ctx
    if not authorised(request, ctx):
        return unauthorised()
    try:
        kernel = ctx.kernel_for(request)
    except GuardError as error:
        status = 404 if error.code == "not-found" else 400
        return json_reply(status, {"ok": False, "error": error.to_wire()})

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

    def listener(event: dict[str, Any]) -> None:
        try:
            loop.call_soon_threadsafe(queue.put_nowait, event)
        except RuntimeError:
            pass  # the stream's loop has closed

    unsubscribe = kernel.subscribe(listener)

    async def stream() -> AsyncIterator[bytes]:
        try:
            yield PING
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=ctx.ping_s)
                except TimeoutError:
                    yield PING
                    continue
                yield frame(event)
        finally:
            unsubscribe()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
