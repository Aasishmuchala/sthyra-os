"""`python -m sthyra_guard <command>`.

serve --data-dir <d> --port <n> --mode stand-in|carrier   the Guard for the app; prints `GUARD READY port=<n> mode=<m>`
test-server --port <n>                                    the parity run's server; prints `GUARD TEST READY port=<n>`
print-app-secret-path [--data-dir <d>]                    where the app secret is kept
claude-code-command --data-dir <d>                        the command that connects Claude Code (cli_claude)
approval-url --data-dir <d>                               a one-time address of the approval page (cli_approval)
"""

from __future__ import annotations

import argparse
import importlib
import ipaddress
import logging
import os
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Callable
from urllib.parse import urlsplit

from . import registry
from .clock import SystemClock, iso_from_ms
from .config import GuardConfig, default_contract_dir, default_data_dir
from .jsonio import read_json, write_json_atomic
from .secrets import ensure_secret

if TYPE_CHECKING:
    from .kernel import GuardKernel

log = logging.getLogger("sthyra_guard")


# Commands with a module of their own; their arguments go to that module's `main(argv)` untouched.
LAZY = {"claude-code-command": "sthyra_guard.cli_claude", "approval-url": "sthyra_guard.cli_approval"}


def _default_mode() -> str:
    return "carrier" if sys.platform == "win32" else "stand-in"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="sthyra-guard", description="The Sthyra OS Guard.")
    commands = parser.add_subparsers(dest="command", required=True)

    serve = commands.add_parser("serve", help="Run the Guard for the app.")
    serve.add_argument("--data-dir", type=Path, default=None)
    serve.add_argument("--port", type=int, default=0)
    serve.add_argument("--mode", choices=("stand-in", "carrier"), default=_default_mode())
    serve.add_argument("--test-anthropic-upstream", default=None, help=argparse.SUPPRESS)

    test = commands.add_parser("test-server", help="Run the server the parity run talks to.")
    test.add_argument("--port", type=int, default=0)

    secret = commands.add_parser("print-app-secret-path", help="Print where the app secret is kept.")
    secret.add_argument("--data-dir", type=Path, default=None)

    for name in LAZY:
        commands.add_parser(name, help=f"Its own options follow ({LAZY[name]}).")
    return parser


def _setup_file_log(config: GuardConfig) -> None:
    """The Guard's log: method name, duration and outcome code only (rule 8)."""
    config.logs_dir.mkdir(parents=True, exist_ok=True)
    day = iso_from_ms(SystemClock().now_ms())[:10]
    handler = logging.FileHandler(config.logs_dir / f"guard-{day}.log", encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root = logging.getLogger("sthyra_guard")
    root.addHandler(handler)
    root.setLevel(logging.INFO)


def _alive(pid: int) -> bool:
    """Whether a process with this id runs, without touching it.

    On Windows `os.kill(pid, 0)` would end the process (it calls TerminateProcess), so the process is only opened
    and asked for its exit code there."""
    if sys.platform == "win32":
        # [win] C6: prove on the workstation that this reports a running Guard as alive and an ended one as not.
        import ctypes

        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return kernel32.GetLastError() == 5  # access denied: it exists
        try:
            code = ctypes.c_ulong()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return True
            return code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _loopback_address(address: str) -> bool:
    try:
        host = urlsplit(address).hostname
    except ValueError:
        return False
    if host == "localhost":
        return True
    try:
        return host is not None and ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def open_served_guard(config: GuardConfig) -> tuple[GuardKernel, Callable[[], None]]:
    """The Guard `serve` runs, wired for its mode, and what to call when it stops.

    Stand-in mode: the stand-in for 3ds Max, wired when the world loads (world/scene_wiring.py). Carrier mode: the
    carrier's Max link (`CarrierMaxLink(MaxmcpCarrierClient())`) and the workstation's Library catalog."""
    from .world import open_guard

    link = None
    if config.mode == "carrier":
        from .maxlink.carrier import CarrierMaxLink
        from .maxlink.carrier_client import MaxmcpCarrierClient

        link = CarrierMaxLink(MaxmcpCarrierClient())
    kernel = open_guard(config, clock=SystemClock(), max_link=link)
    if config.mode == "carrier":
        from .library.catalog_world import catalog_for

        catalog_for(kernel)

    def close() -> None:
        if link is not None:
            link.close()
        from .library.catalog_world import CATALOG

        catalog_close = getattr(kernel.runtime.get(CATALOG), "close", None)
        if callable(catalog_close):
            catalog_close()

    return kernel, close


def serve(args: argparse.Namespace) -> int:
    from .server.app import ServerContext, bind_loopback, create_app, make_server

    config = GuardConfig(data_dir=args.data_dir or default_data_dir(), mode=args.mode)
    config.data_dir.mkdir(parents=True, exist_ok=True)
    _setup_file_log(config)

    running = read_json(config.guard_json, None)
    if isinstance(running, dict) and isinstance(running.get("pid"), int) and running["pid"] != os.getpid() and _alive(running["pid"]):
        print(f"A Guard already runs on this data folder (port {running.get('port')}).", file=sys.stderr)
        return 1

    options: dict[str, object] = {}
    if args.test_anthropic_upstream is not None:
        # Test-only (T24, T28): accepted only when the environment allows it, and only for an address on this machine.
        if os.environ.get("STHYRA_ALLOW_TEST_UPSTREAM") != "1" or args.mode != "stand-in" or not _loopback_address(args.test_anthropic_upstream):
            print("The test upstream is accepted only in stand-in mode, on this machine, when the environment allows it.", file=sys.stderr)
            return 2
        options["test_anthropic_upstream"] = args.test_anthropic_upstream

    app_secret = ensure_secret(config.app_secret_path)
    mcp_secret = ensure_secret(config.mcp_secret_path)
    config.put_max_on_path()
    registry.load_handlers(config.contract_dir)
    registry.check(config.mode, config.contract_dir)
    kernel, close = open_served_guard(config)

    ctx = ServerContext(
        mode=config.mode,
        contract_dir=config.contract_dir,
        config=config,
        kernel=kernel,
        app_secret=app_secret,
        mcp_secret=mcp_secret,
        options=options,
    )
    app = create_app(ctx)
    sock = bind_loopback(args.port)
    port = sock.getsockname()[1]
    ctx.port = port

    def ready() -> None:
        write_json_atomic(
            config.guard_json,
            {"pid": os.getpid(), "port": port, "mode": config.mode, "startedAt": iso_from_ms(SystemClock().now_ms())},
        )
        log.info("started port=%s mode=%s", port, config.mode)
        print(f"GUARD READY port={port} mode={config.mode}", flush=True)

    try:
        make_server(app, ready).run(sockets=[sock])
    finally:
        current = read_json(config.guard_json, None)
        if isinstance(current, dict) and current.get("pid") == os.getpid():
            config.guard_json.unlink(missing_ok=True)
        close()
        log.info("stopped")
    return 0


def test_server(args: argparse.Namespace) -> int:
    from .server.app import ServerContext, bind_loopback, create_app, make_server
    from .server.test_routes import Worlds

    logging.basicConfig(level=logging.WARNING, stream=sys.stderr)
    contract_dir = default_contract_dir()
    worlds = Worlds(contract_dir)
    try:
        GuardConfig(data_dir=worlds.root, mode="test", contract_dir=contract_dir).put_max_on_path()
        registry.load_handlers(contract_dir)
        registry.check("test", contract_dir)
        ctx = ServerContext(mode="test", contract_dir=contract_dir, worlds=worlds)
        app = create_app(ctx)
        sock = bind_loopback(args.port)
        port = sock.getsockname()[1]
        ctx.port = port
        make_server(app, lambda: print(f"GUARD TEST READY port={port}", flush=True)).run(sockets=[sock])
    finally:
        worlds.close()
    return 0


def _lazy(module_name: str, rest: list[str]) -> int:
    try:
        module = importlib.import_module(module_name)
    except ModuleNotFoundError as error:
        if error.name != module_name:
            raise
        print(f"This Guard has no {module_name} module.", file=sys.stderr)
        return 1
    return int(module.main(rest) or 0)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv and argv[0] in LAZY:
        return _lazy(LAZY[argv[0]], argv[1:])
    args = _parser().parse_args(argv)
    if args.command == "serve":
        return serve(args)
    if args.command == "test-server":
        return test_server(args)
    if args.command == "print-app-secret-path":
        print(GuardConfig(data_dir=args.data_dir or default_data_dir()).app_secret_path)
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
