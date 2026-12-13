"""The test server's worlds (C2): `POST /_test/worlds`, `DELETE /_test/worlds/<id>`, and `X-Sthyra-World` on calls.

Each world is a Guard of its own, written from the sample world into its own folder under the server's temp folder
and loaded from there. Only the test server has these routes; the app never starts it. Worlds not used for a while
are let go (the newest `MAX_WORLDS` stay), so a long parity run does not fill memory.
"""

from __future__ import annotations

import logging
import shutil
import tempfile
import threading
from collections import OrderedDict
from pathlib import Path
from typing import TYPE_CHECKING, Any

from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from ..clock import Clock, FixedClock, SystemClock
from ..config import GuardConfig
from ..errors import GuardError
from ..jsonio import StrictJsonError, loads
from ..kernel import GuardKernel
from ..world import create_world, world_options
from .rpc import json_reply

if TYPE_CHECKING:
    from .app import ServerContext

log = logging.getLogger("sthyra_guard")

MAX_WORLDS = 48
WORLD_HEADER = "x-sthyra-world"


class Worlds:
    def __init__(self, contract_dir: Path, root: Path | None = None, max_worlds: int = MAX_WORLDS) -> None:
        self.contract_dir = contract_dir
        self.root = Path(root) if root else Path(tempfile.mkdtemp(prefix="sthyra-guard-worlds-"))
        self.max_worlds = max_worlds
        self._worlds: OrderedDict[str, GuardKernel] = OrderedDict()
        self._next = 1
        self._lock = threading.Lock()

    def create(self, options: dict[str, Any]) -> str:
        with self._lock:
            world_id = f"w-{self._next:04d}"
            self._next += 1
        folder = self.root / world_id
        config = GuardConfig(data_dir=folder, mode="test", contract_dir=self.contract_dir)
        clock: Clock = FixedClock.at(options["now"]) if "now" in options else SystemClock()
        kernel = create_world(config, clock=clock, options=options)
        let_go: list[str] = []
        with self._lock:
            self._worlds[world_id] = kernel
            while len(self._worlds) > self.max_worlds:
                old, _ = self._worlds.popitem(last=False)
                let_go.append(old)
        for old in let_go:
            shutil.rmtree(self.root / old, ignore_errors=True)
        return world_id

    def get(self, world_id: str | None) -> GuardKernel:
        if not world_id:
            raise GuardError("invalid-input", "Name a world with the X-Sthyra-World header.")
        with self._lock:
            kernel = self._worlds.get(world_id)
            if kernel is not None:
                self._worlds.move_to_end(world_id)
        if kernel is None:
            raise GuardError("not-found", "There is no such world.")
        return kernel

    def delete(self, world_id: str) -> bool:
        with self._lock:
            kernel = self._worlds.pop(world_id, None)
        if kernel is None:
            return False
        shutil.rmtree(self.root / world_id, ignore_errors=True)
        return True

    def kernels(self) -> list[GuardKernel]:
        with self._lock:
            return list(self._worlds.values())

    def __len__(self) -> int:
        with self._lock:
            return len(self._worlds)

    def close(self) -> None:
        with self._lock:
            self._worlds.clear()
        shutil.rmtree(self.root, ignore_errors=True)


async def create(request: Request) -> Response:
    ctx: ServerContext = request.app.state.ctx
    assert ctx.worlds is not None
    raw = await request.body()
    try:
        body = loads(raw) if raw.strip() else {}
        options = world_options(body)
    except StrictJsonError:
        return json_reply(400, {"ok": False, "error": {"code": "invalid-input", "message": "The Guard could not read this request."}})
    except GuardError as error:
        return json_reply(400, {"ok": False, "error": error.to_wire()})
    try:
        world_id = await run_in_threadpool(ctx.worlds.create, options)
    except Exception as error:  # noqa: BLE001 - a world that cannot be made is answered, never left half made
        log.warning("world not made: %s", type(error).__name__)
        return json_reply(500, {"ok": False, "error": {"code": "invalid-state", "message": "The Guard could not make this world."}})
    return json_reply(200, {"worldId": world_id})


async def delete(request: Request) -> Response:
    ctx: ServerContext = request.app.state.ctx
    assert ctx.worlds is not None
    if not ctx.worlds.delete(request.path_params["world_id"]):
        return json_reply(404, {"ok": False, "error": {"code": "not-found", "message": "There is no such world."}})
    return json_reply(200, {"ok": True})


def routes() -> list[Route]:
    return [
        Route("/_test/worlds", create, methods=["POST"]),
        Route("/_test/worlds/{world_id}", delete, methods=["DELETE"]),
    ]
