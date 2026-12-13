"""Who may call the Guard's server: only this workstation, and on /rpc, /events and /media only the app (C2)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from ..secrets import bearer_of, same_secret

if TYPE_CHECKING:
    from .app import ServerContext

LOOPBACK_CLIENTS = {"127.0.0.1", "::1"}


def error_body(code: str, message: str) -> dict[str, Any]:
    return {"ok": False, "error": {"code": code, "message": message}}


def unauthorised() -> JSONResponse:
    return JSONResponse(error_body("invalid-state", "The Guard did not recognise this caller."), status_code=401)


def authorised(request: Request, ctx: ServerContext) -> bool:
    """`Authorization: Bearer <app secret>`, compared in constant time. The test server has no secret."""
    if ctx.app_secret is None:
        return ctx.mode == "test"
    return same_secret(bearer_of(request.headers.get("authorization")), ctx.app_secret)


def allowed_hosts(mode: str) -> frozenset[str]:
    return frozenset({"127.0.0.1"}) if mode == "test" else frozenset({"127.0.0.1", "localhost"})


def _hostname(host_header: str) -> str:
    host = host_header.strip().lower()
    if host.startswith("["):
        return host[: host.find("]") + 1]
    return host.rsplit(":", 1)[0] if ":" in host else host


class LoopbackOnly:
    """Refuses a request from another machine, or one whose Host is not this machine's loopback name, so a web page
    elsewhere cannot reach the Guard through a borrowed name."""

    def __init__(self, app: ASGIApp, mode: str) -> None:
        self.app = app
        self.hosts = allowed_hosts(mode)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        client = scope.get("client")
        host = ""
        for key, value in scope.get("headers") or []:
            if key == b"host":
                host = value.decode("latin-1")
                break
        if (client and client[0] not in LOOPBACK_CLIENTS) or _hostname(host) not in self.hosts:
            response = JSONResponse(error_body("invalid-state", "The Guard answers only this workstation."), status_code=403)
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)
