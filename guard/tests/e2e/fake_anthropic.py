"""A fake Anthropic Messages API on 127.0.0.1, for the conversation loop's end-to-end run (T28).

`python fake_anthropic.py --log <file> [--hand-over foreground|program-default]` listens on 127.0.0.1, port 0, and
prints `FAKE ANTHROPIC READY port=<n>`. The
Guard is started with it as its test-only upstream (`serve --mode stand-in --test-anthropic-upstream <address>`,
allowed by STHYRA_ALLOW_TEST_UPSTREAM=1), so it gets every call the Guard's Anthropic proxy passes on.

- `POST /v1/messages` is answered from scripts.py, streamed when the call asks for a stream.
- `POST /v1/messages/count_tokens` is answered with a small count.
- Anything else, under /v1/messages or not, is refused with 404 in Anthropic's error shape.

Every call is one JSON line in the log: method, path, query, the names of the headers, the SHA-256 of `x-api-key` (never
the key), and for a Messages call which Role it was for, the scripted step, the model asked for, the tools offered (and
the whole definition of any tool that is neither a Guard tool nor the delegation tool), the tool results it carried and
what it was answered. The run's test reads the log back.

`python fake_anthropic.py --canary` checks, from inside the run's sandbox, that the sandbox refuses a connection off this
machine and a name lookup, without sending anything off it even when it does not: the connection is to a documentation
address (192.0.2.1, never routed) on a socket bound to the loopback interface, and the lookup is only a connect to the
system resolver's local socket, closed at once. It prints `canary network=<...> lookup=<...>` and exits 0 only when both
were refused.
"""

from __future__ import annotations

import argparse
import errno
import hashlib
import json
import signal
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))

import scripts  # noqa: E402  (beside this file)

MESSAGES = "/v1/messages"
COUNT_TOKENS = "/v1/messages/count_tokens"
COUNTED_TOKENS = 1_000
MAX_BODY = 32 * 1024 * 1024
TOOL_RESULT_KEPT = 4_000
OTHER_TOOL_KEPT = 3_000

IP_BOUND_IF = 25  # macOS <netinet/in.h>: bind a socket's traffic to one interface
CANARY_ADDRESS = ("192.0.2.1", 9)
RESOLVER_SOCKET = "/private/var/run/mDNSResponder"


def _no_constant(name: str) -> Any:
    raise ValueError(f"not JSON: {name}")


def strict_json(data: bytes) -> Any:
    return json.loads(data, parse_constant=_no_constant)


class Log:
    """The fake's JSON-lines log, one line per call, in the order the calls came."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._seq = 0
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("", encoding="utf-8")

    def next_seq(self) -> int:
        with self._lock:
            self._seq += 1
            return self._seq

    def write(self, entry: dict[str, Any]) -> None:
        line = json.dumps(entry, separators=(",", ":"), sort_keys=True)
        with self._lock, self.path.open("a", encoding="utf-8") as out:
            out.write(line + "\n")


def describe_tools(body: dict[str, Any]) -> dict[str, Any]:
    """What the call offers the model: tool names, any tool with a `type`, and the delegation tool as the program wrote it."""
    tools = body.get("tools") if isinstance(body.get("tools"), list) else []
    typed = [tool.get("type") for tool in tools if isinstance(tool, dict) and "type" in tool]
    found: dict[str, Any] = {"toolNames": scripts.tool_names(body), "typedTools": typed}
    others = [
        tool
        for tool in tools
        if isinstance(tool, dict) and tool.get("name") != scripts.DELEGATION_TOOL and not str(tool.get("name", "")).startswith("mcp__guard-")
    ]
    if others:
        found["otherTools"] = [json.dumps(tool, sort_keys=True)[:OTHER_TOOL_KEPT] for tool in others]
    for tool in tools:
        if isinstance(tool, dict) and tool.get("name") == scripts.DELEGATION_TOOL:
            schema = tool.get("input_schema") if isinstance(tool.get("input_schema"), dict) else {}
            properties = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
            found["delegationTool"] = {
                "description": tool.get("description", ""),
                "properties": sorted(properties),
                "required": schema.get("required", []),
                "subagentType": properties.get("subagent_type"),
                "runInBackground": properties.get("run_in_background"),
            }
    return found


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "FakeAnthropic/1"
    sys_version = ""
    log_target: Log
    hand_over: str = scripts.FOREGROUND

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - the base class's name
        return

    # Every method goes to one place, so nothing is answered by the base class.
    def do_GET(self) -> None:
        self.handle_call()

    def do_POST(self) -> None:
        self.handle_call()

    def do_PUT(self) -> None:
        self.handle_call()

    def do_PATCH(self) -> None:
        self.handle_call()

    def do_DELETE(self) -> None:
        self.handle_call()

    def do_HEAD(self) -> None:
        self.handle_call()

    def do_OPTIONS(self) -> None:
        self.handle_call()

    def _body(self) -> bytes:
        length = int(self.headers.get("content-length") or 0)
        if length < 0 or length > MAX_BODY:
            raise ValueError("body length")
        return self.rfile.read(length) if length else b""

    def _send(self, status: int, data: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(data)))
        self.send_header("request-id", f"req_e2e_{int(time.time() * 1000)}")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _error(self, status: int, kind: str, message: str) -> None:
        body = json.dumps({"type": "error", "error": {"type": kind, "message": message}}).encode("utf-8")
        self._send(status, body, "application/json")

    def handle_call(self) -> None:
        log = self.log_target
        seq = log.next_seq()
        parts = urlsplit(self.path)
        key = self.headers.get("x-api-key") or ""
        entry: dict[str, Any] = {
            "seq": seq,
            "at": time.time(),
            "method": self.command,
            "path": parts.path,
            "query": parts.query,
            "host": self.headers.get("host"),
            "headerNames": sorted({name.lower() for name in self.headers.keys()}),
            "anthropicVersion": self.headers.get("anthropic-version"),
            "anthropicBeta": self.headers.get("anthropic-beta"),
            "keySha256": hashlib.sha256(key.encode("utf-8")).hexdigest() if key else None,
            "hasAuthorization": "authorization" in {name.lower() for name in self.headers.keys()},
        }
        try:
            body = self._body()
        except ValueError:
            entry.update(route="refused", status=400)
            log.write(entry)
            self._error(400, "invalid_request_error", "The fake could not read this call.")
            return
        if self.command == "POST" and parts.path == COUNT_TOKENS:
            entry.update(route="count_tokens", status=200, bodyBytes=len(body))
            log.write(entry)
            self._send(200, json.dumps({"input_tokens": COUNTED_TOKENS}).encode("utf-8"), "application/json")
            return
        if self.command != "POST" or parts.path != MESSAGES:
            entry.update(route="refused", status=404, bodyBytes=len(body))
            log.write(entry)
            self._error(404, "not_found_error", "The fake answers only the Messages API.")
            return
        try:
            sent = strict_json(body)
            if not isinstance(sent, dict):
                raise ValueError("not an object")
        except ValueError:
            entry.update(route="messages", status=400)
            log.write(entry)
            self._error(400, "invalid_request_error", "The fake could not read this call.")
            return
        reply = scripts.reply_for(sent, self.hand_over)
        stream = sent.get("stream") is True
        results = scripts.tool_results(sent)
        entry.update(
            route="messages",
            status=200,
            who=reply.who,
            step=reply.step,
            model=sent.get("model"),
            stream=stream,
            maxTokens=sent.get("max_tokens"),
            messageCount=len(sent.get("messages") or []),
            systemHead=scripts.system_head(sent),
            lastTexts=[text[:600] for text in scripts.last_texts(sent)],
            bodyKeys=sorted(sent),
            toolResults=[{**result, "text": result["text"][:TOOL_RESULT_KEPT]} for result in results],
            carried=reply.carried,
            answer={"tool": reply.tool.name, "id": reply.tool.id, "input": reply.tool.input} if reply.tool else {"text": reply.text},
            **describe_tools(sent),
        )
        log.write(entry)
        message_id = f"msg_e2e_{seq:04d}"
        if stream:
            self._send(200, scripts.stream_answer(reply, message_id), "text/event-stream; charset=utf-8")
        else:
            self._send(200, json.dumps(scripts.json_answer(reply, message_id)).encode("utf-8"), "application/json")


# ---------------------------------------------------------------- the sandbox canary
def _probe_network() -> str:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.IPPROTO_IP, IP_BOUND_IF, socket.if_nametoindex("lo0"))
        sock.settimeout(3)
        sock.connect(CANARY_ADDRESS)
        return "open"
    except PermissionError:
        return "denied"
    except OSError as error:
        return "open" if error.errno in (errno.ENETUNREACH, errno.EHOSTUNREACH, errno.ETIMEDOUT, errno.ECONNREFUSED) else f"unexpected-{error.errno}"
    finally:
        sock.close()


def _probe_lookup() -> str:
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        sock.settimeout(3)
        sock.connect(RESOLVER_SOCKET)
        return "open"
    except PermissionError:
        return "denied"
    except FileNotFoundError:
        return "absent"
    except OSError as error:
        return f"unexpected-{error.errno}"
    finally:
        sock.close()


def canary() -> int:
    network, lookup = _probe_network(), _probe_lookup()
    print(f"canary network={network} lookup={lookup}", flush=True)
    return 0 if network == "denied" and lookup in ("denied", "absent") else 3


# ---------------------------------------------------------------- running it
def serve(log_path: Path, port: int, hand_over: str) -> int:
    Handler.log_target = Log(log_path)
    Handler.hand_over = hand_over
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True

    def stop(signum: int, frame: object) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print(f"FAKE ANTHROPIC READY port={server.server_address[1]}", flush=True)
    try:
        server.serve_forever(poll_interval=0.2)
    finally:
        server.server_close()
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="A fake Anthropic Messages API on 127.0.0.1, for tests.")
    parser.add_argument("--log", type=Path)
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--hand-over", choices=scripts.HAND_OVER_MODES, default=scripts.FOREGROUND)
    parser.add_argument("--canary", action="store_true")
    args = parser.parse_args(argv)
    if args.canary:
        return canary()
    if args.log is None:
        parser.error("--log is needed")
    return serve(args.log, args.port, args.hand_over)


if __name__ == "__main__":
    sys.exit(main())
