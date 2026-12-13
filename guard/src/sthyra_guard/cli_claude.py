"""`python -m sthyra_guard claude-code-command --data-dir <d>`: the command that connects Claude Code to the Guard.

It prints one line, `claude mcp add --transport http sthyra-guard http://127.0.0.1:<port>/mcp --header
"Authorization: Bearer <mcp secret>"`, for the person to run (C7: Claude Code in Stage 0 and 1 reaches the Guard's
two tools on `/mcp`, and nothing else). The port is the running Guard's, from `<data>/guard.json`, and the Guard must
answer `/health` on it; the MCP secret is read from `<data>/secrets/mcp-secret`. Nothing is made or changed, and
nothing is logged. A Guard started again may take another port: run the command again then.
"""

from __future__ import annotations

import argparse
import http.client
import json
import re
import sys
from pathlib import Path

from .config import GuardConfig, default_data_dir
from .jsonio import read_json
from .server.mcp import base_url

SERVER_NAME = "sthyra-guard"
NOT_RUNNING = "The Guard is not running on this data folder. Start Sthyra OS, then ask again."
NO_SECRET = "The Guard has no MCP secret in this data folder yet. Start Sthyra OS once, then ask again."
# What `secrets.token_urlsafe` makes: nothing a shell would read as anything but text inside double quotes.
_SECRET_SHAPE = re.compile(r"^[A-Za-z0-9_-]{16,}$")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="sthyra-guard claude-code-command", description="Print the command that connects Claude Code to the Guard.")
    parser.add_argument("--data-dir", type=Path, default=None)
    return parser


def _answers_health(port: int) -> bool:
    try:
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            connection.request("GET", "/health", headers={"Host": f"127.0.0.1:{port}"})
            response = connection.getresponse()
            body = response.read()
        finally:
            connection.close()
    except OSError:
        return False
    if response.status != 200:
        return False
    try:
        return json.loads(body).get("ok") is True
    except (ValueError, AttributeError):
        return False


def running_port(config: GuardConfig) -> int | None:
    """The port of the Guard running on this data folder, or None when none answers there."""
    running = read_json(config.guard_json, None)
    port = running.get("port") if isinstance(running, dict) else None
    if not isinstance(port, int) or isinstance(port, bool) or not 0 < port < 65536:
        return None
    return port if _answers_health(port) else None


def command(port: int, secret: str) -> str:
    # [box] Stage 0 C1: prove Claude Code on the workstation connects with exactly this command and lists the two Guard tools.
    return f'claude mcp add --transport http {SERVER_NAME} {base_url(port)} --header "Authorization: Bearer {secret}"'


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    config = GuardConfig(data_dir=args.data_dir or default_data_dir())
    port = running_port(config)
    if port is None:
        print(NOT_RUNNING, file=sys.stderr)
        return 1
    try:
        secret = config.mcp_secret_path.read_text(encoding="utf-8").strip()
    except OSError:
        secret = ""
    if not _SECRET_SHAPE.match(secret):
        print(NO_SECRET, file=sys.stderr)
        return 1
    print(command(port, secret))
    return 0


if __name__ == "__main__":
    sys.exit(main())
