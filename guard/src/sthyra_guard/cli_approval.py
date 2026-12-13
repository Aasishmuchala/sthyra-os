"""`python -m sthyra_guard approval-url --data-dir <d>`: a one-time address of the Guard's approval page.

It asks the running Guard (its port from `<data>/guard.json`, answering `/health` there) for an address on
`POST /approval/address`, with the app secret from `<data>/secrets/app-secret`, and prints it:
`http://127.0.0.1:<port>/approval/enter?t=<token>`. Open it in a browser within ten minutes; it works once, and the page
it opens is the approval page of server/approval_page.py. Nothing is made on disk and nothing is logged. A Guard started
again forgets its addresses and page sessions: ask again then.

What stops the AI from running this itself: nothing the Guard can enforce. A Claude Code session with a shell runs as
the same person on the same workstation; it can read the app secret (the file is 0600 to that person, not to a
program), ask for an address and post the page's forms itself, and the Guard cannot tell it from the person. This
command refuses inside a Claude Code shell (`CLAUDECODE` in the environment), which stops only a session that does not
try to get round it. The real stop is how Claude Code is set up on the workstation: its shell either denied or kept
from the Guard's data folder and from 127.0.0.1 (Claude Code's own permission and sandbox settings), or Claude Code
running under another account that cannot read `<data>/secrets/`. That belongs with the command that connects Claude
Code (cli_claude.py, Stage 0 C1).
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import sys
from pathlib import Path

from .cli_claude import NOT_RUNNING, running_port
from .config import GuardConfig, default_data_dir

INSIDE_CLAUDE_CODE = (
    "An approval address is for a person. Run approval-url in your own terminal, not inside a Claude Code session."
)
NO_SECRET = "The Guard has no app secret in this data folder yet. Start Sthyra OS once, then ask again."
NO_ADDRESS = "The running Guard gave no approval address. Start Sthyra OS again, then ask again."
HOW_TO_USE = "Open it in your browser within ten minutes. It works once."
ADDRESS_PATH = "/approval/address"
# What `secrets.token_urlsafe` makes.
_SECRET_SHAPE = re.compile(r"^[A-Za-z0-9_-]{16,}$")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="sthyra-guard approval-url", description="Print a one-time address of the Guard's approval page.")
    parser.add_argument("--data-dir", type=Path, default=None)
    return parser


def inside_claude_code() -> bool:
    # [box] Stage 0 C1: prove Claude Code's shell on the workstation has CLAUDECODE set (it does in Claude Code on this Mac), and that the shell is denied or kept from <data>/secrets/ there.
    return bool(os.environ.get("CLAUDECODE"))


def ask_for_address(port: int, secret: str) -> str | None:
    """The address the Guard on `port` gives for the app secret, or None when it gives none."""
    try:
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        try:
            connection.request(
                "POST",
                ADDRESS_PATH,
                body=b"",
                headers={"Host": f"127.0.0.1:{port}", "Authorization": f"Bearer {secret}", "Content-Length": "0"},
            )
            response = connection.getresponse()
            body = response.read()
        finally:
            connection.close()
    except OSError:
        return None
    if response.status != 200:
        return None
    try:
        url = json.loads(body).get("url")
    except (ValueError, AttributeError):
        return None
    expected = f"http://127.0.0.1:{port}/approval/enter?t="
    if not isinstance(url, str) or not url.startswith(expected) or not _SECRET_SHAPE.match(url[len(expected) :]):
        return None
    return url


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if inside_claude_code():
        print(INSIDE_CLAUDE_CODE, file=sys.stderr)
        return 1
    config = GuardConfig(data_dir=args.data_dir or default_data_dir())
    port = running_port(config)
    if port is None:
        print(NOT_RUNNING, file=sys.stderr)
        return 1
    try:
        secret = config.app_secret_path.read_text(encoding="utf-8").strip()
    except OSError:
        secret = ""
    if not _SECRET_SHAPE.match(secret):
        print(NO_SECRET, file=sys.stderr)
        return 1
    url = ask_for_address(port, secret)
    if url is None:
        print(NO_ADDRESS, file=sys.stderr)
        return 1
    print(url)
    print(HOW_TO_USE, file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
