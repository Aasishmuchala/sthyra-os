"""The Guard's server (C2) on 127.0.0.1: `/health`, `/rpc`, `/events`, `/media`, and on the test server `/_test`.

`create_app` also calls `mount(app, ctx)` of `sthyra_guard.server.mcp`, `.anthropic_proxy` and `.approval_page` when
each module exists (serve modes only), so the MCP routes, the Anthropic proxy and the approval page join the app
without this file changing.
"""

from __future__ import annotations

import asyncio
import importlib
import logging
import signal
import socket
import threading
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType
from typing import Any, Callable, Iterator

import uvicorn
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.requests import Request
from starlette.responses import FileResponse, Response
from starlette.routing import Route

from .. import registry
from ..config import GuardConfig, Mode
from ..errors import GuardError
from ..kernel import GuardKernel
from . import events, rpc, test_routes
from .auth import LoopbackOnly, authorised, error_body, unauthorised
from .rpc import json_reply

log = logging.getLogger("sthyra_guard")

MOUNTED = ("mcp", "anthropic_proxy", "approval_page")

# /media/<path>: the first segment picks a folder of the Guard's own; any other path is under media/.
MEDIA_ROOTS = {"thumbnails": ("library", "thumbnails")}


@dataclass
class ServerContext:
    """What every route of one server shares. `serve` has one Guard (`kernel`); the test server has `worlds`."""

    mode: Mode
    contract_dir: Path
    config: GuardConfig | None = None
    kernel: GuardKernel | None = None
    worlds: test_routes.Worlds | None = None
    app_secret: str | None = None
    mcp_secret: str | None = None
    ping_s: float = 15.0
    port: int | None = None
    # Values a mounted module reads (for example the test-only Anthropic upstream).
    options: dict[str, Any] = field(default_factory=dict)
    described: list[str] = field(default_factory=list)
    answered: frozenset[str] = frozenset()

    def __post_init__(self) -> None:
        if self.mode != "test" and not self.app_secret:
            raise ValueError("a Guard that serves the app needs the app secret")
        self.described = registry.described(self.mode, self.contract_dir)
        self.answered = frozenset(registry.answered(self.mode, self.contract_dir))

    def kernel_for(self, request: Request) -> GuardKernel:
        if self.mode == "test":
            assert self.worlds is not None
            return self.worlds.get(request.headers.get(test_routes.WORLD_HEADER))
        assert self.kernel is not None
        return self.kernel

    def all_kernels(self) -> list[GuardKernel]:
        if self.kernel is not None:
            return [self.kernel]
        if self.worlds is not None:
            return self.worlds.kernels()
        return []


async def health(request: Request) -> Response:
    """`GET /health`, no auth: whether the Guard runs and whether a Change is being applied now."""
    ctx: ServerContext = request.app.state.ctx
    applying = any(k.applying() for k in ctx.all_kernels())
    return json_reply(200, {"ok": True, "applying": applying, "mode": ctx.mode})


def media_path(data_dir: Path, path: str) -> Path | None:
    """The file `/media/<path>` names, only inside the Guard's own media folders. None for anything else."""
    if not path or "\x00" in path or "\\" in path or path.startswith("/"):
        return None
    parts = path.split("/")
    if any(part in ("", ".", "..") or part.startswith(".") for part in parts):
        return None
    root_parts = MEDIA_ROOTS.get(parts[0])
    if root_parts is not None:
        root, rest = data_dir.joinpath(*root_parts), parts[1:]
    else:
        root, rest = data_dir / "media", parts
    if not rest:
        return None
    root_real = root.resolve()
    target = root.joinpath(*rest).resolve()
    if not target.is_relative_to(root_real) or not target.is_file():
        return None
    return target


async def media(request: Request) -> Response:
    ctx: ServerContext = request.app.state.ctx
    if not authorised(request, ctx):
        return unauthorised()
    try:
        kernel = ctx.kernel_for(request)
    except GuardError as error:
        return json_reply(404 if error.code == "not-found" else 400, {"ok": False, "error": error.to_wire()})
    target = media_path(kernel.config.data_dir, request.path_params["path"])
    if target is None:
        return json_reply(404, error_body("not-found", "The Guard has no such picture."))
    return FileResponse(target)


def _optional_module(name: str) -> ModuleType | None:
    try:
        return importlib.import_module(name)
    except ModuleNotFoundError as error:
        if error.name == name:
            return None
        raise


def create_app(ctx: ServerContext) -> Starlette:
    routes = [
        Route("/health", health, methods=["GET"]),
        Route("/rpc/_describe", rpc.describe, methods=["GET"]),
        Route("/rpc/{name}", rpc.call, methods=["POST"]),
        Route("/events", events.events, methods=["GET"]),
        Route("/media/{path:path}", media, methods=["GET"]),
    ]
    if ctx.mode == "test":
        routes += test_routes.routes()
    app = Starlette(routes=routes, middleware=[Middleware(LoopbackOnly, mode=ctx.mode)])
    app.state.ctx = ctx
    if ctx.mode != "test":
        for name in MOUNTED:
            module = _optional_module(f"sthyra_guard.server.{name}")
            mount = getattr(module, "mount", None) if module else None
            if mount is not None:
                mount(app, ctx)
    return app


# ---------------------------------------------------------------- running it
class _Server(uvicorn.Server):
    def __init__(self, config: uvicorn.Config, on_ready: Callable[[], None] | None) -> None:
        super().__init__(config)
        self._on_ready = on_ready

    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets=sockets)
        if self.started and self._on_ready is not None:
            self._on_ready()

    @contextmanager
    def capture_signals(self) -> Iterator[None]:
        """SIGTERM and SIGINT stop the server and return from `run`, so the Guard's own clean-up runs and it exits 0
        (uvicorn would raise the signal again after shutting down)."""
        if threading.current_thread() is not threading.main_thread():
            yield
            return

        def stop(sig: int, frame: object) -> None:
            if self.should_exit:
                self.force_exit = True
            self.should_exit = True

        previous = {sig: signal.signal(sig, stop) for sig in (signal.SIGINT, signal.SIGTERM)}
        try:
            yield
        finally:
            for sig, handler in previous.items():
                signal.signal(sig, handler)


def bind_loopback(port: int) -> socket.socket:
    """A socket on 127.0.0.1 (port 0: any free port). The Guard never listens on another address."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", port))
    return sock


def make_server(app: Starlette, on_ready: Callable[[], None] | None = None) -> _Server:
    config = uvicorn.Config(
        app,
        log_config=None,
        log_level="warning",
        access_log=False,
        lifespan="off",
        timeout_graceful_shutdown=2,
        server_header=False,
    )
    return _Server(config, on_ready)


class ServerThread:
    """A server on 127.0.0.1 in a thread of this process, for tests: `with ServerThread(app) as s: s.port`."""

    def __init__(self, app: Starlette, port: int = 0) -> None:
        self.sock = bind_loopback(port)
        self.port = self.sock.getsockname()[1]
        self._ready = threading.Event()
        self.server = make_server(app, self._ready.set)
        ctx = getattr(app.state, "ctx", None)
        if ctx is not None:
            ctx.port = self.port
        self._thread = threading.Thread(target=self._run, name="sthyra-guard-server", daemon=True)

    def _run(self) -> None:
        asyncio.run(self.server.serve(sockets=[self.sock]))

    def start(self) -> ServerThread:
        self._thread.start()
        if not self._ready.wait(10):
            raise RuntimeError("the Guard's server did not start")
        return self

    def stop(self) -> None:
        self.server.should_exit = True
        self._thread.join(10)
        self.sock.close()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def __enter__(self) -> ServerThread:
        return self.start()

    def __exit__(self, *exc: object) -> None:
        self.stop()
