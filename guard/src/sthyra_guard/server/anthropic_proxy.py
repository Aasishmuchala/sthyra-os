"""The Anthropic proxy (C8): the only way the conversation reaches Anthropic, and the only place the studio key is used.

The conversation loop's SDK process is given `ANTHROPIC_BASE_URL = <guard>/anthropic/<turnId>` and, as its key, the
turn's proxy token (`ai.openTurn`, core/ai_turns.py). For each call on `/anthropic/<turnId>/v1/...` the proxy:

1. checks the token against the turn (`x-api-key`, or `Authorization: Bearer`): a wrong token, a closed turn or one
   ended by time answers 401;
2. forwards only the Messages API: `POST v1/messages`, `POST v1/messages/count_tokens`, `GET v1/models[/<id>]`.
   Anything else (message batches, files) answers 404, since its spend could not be counted call by call;
3. refuses a call that would let the model reach anything except the Guard (P3), with 400 and a sentence of the
   Guard's own, before anything goes out: a body that is not a JSON object, one with `mcp_servers` or `container`, or
   one with any tool whose `type` is given and is not "custom" (Anthropic's server and defined tools: web search,
   web fetch, code execution, computer, bash, text editor, memory, and any typed tool not known yet). From
   `anthropic-beta` it drops each value that switches such a reach on (`body_refusal`, `kept_betas`);
4. reads the studio key from the Guard's key store (`read_for_use("key-anthropic")`): with none stored, 401 "No studio
   key is stored. Add it in Settings.";
5. asks the spend meter whether the call may go out, and reserves the most it can cost against the Project's cap
   (`reserve_call`, `most_cost`, on live state): at the cap, when the reservation would take the Project past it
   with the calls already under way, or on an archived Project, it answers 403 with `x-should-retry: false`, a
   refusal the SDK does not retry (it retries 429 and would stall the turn). When the call ends, what is left of its
   reservation is let go and the call's price stays in its turn; a call that fails or is cut off lets it go too;
6. sends the call to `https://api.anthropic.com` and nowhere else, with only the request headers the API reads and the
   studio key as `x-api-key`; redirects are not followed and no proxy setting of the environment is read;
7. passes the answer back as it comes, event by event for a stream, and reads `usage` from a JSON answer or from the
   `message_start` and `message_delta` events of a stream, pricing each call (core/model_prices.py) into its turn
   before the event that completes it reaches the SDK.

The key never leaves the Guard: it is not in any answer (an answer that carried it would have it replaced by
`[withheld]`), any log line, any URL or any error. The log holds which part of the API was called (`messages`,
`count_tokens`, `models` or `other`), the status and the time taken.

A turn ended by time has its Role tokens revoked at the next call through the proxy; its spend is written at the
next app-internal call (core/ai_turns.py).

The upstream is fixed. Only `serve --mode stand-in --test-anthropic-upstream <loopback address>` with
`STHYRA_ALLOW_TEST_UPSTREAM=1` in the environment points it elsewhere, at a fake Anthropic on this machine for tests
(`upstream_for`); the app never passes it.
"""

from __future__ import annotations

import asyncio
import functools
import ipaddress
import logging
import os
import re
import threading
import time
from decimal import Decimal
from typing import TYPE_CHECKING, Any, AsyncIterator, Final
from urllib.parse import urlsplit

import anyio
import httpx2
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.requests import ClientDisconnect, Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Route
from starlette.types import Receive, Scope, Send

from ..core import ai_turns
from ..core.ai_turns import CONVERSATION_KEY, PROXY_URL_KEY, Hold, Turn, TurnRegistry, most_cost, turns_for
from ..core.model_prices import call_cost, merge_usage
from ..errors import GuardError
from ..jsonio import StrictJsonError, loads
from ..keys import key_store
from ..secrets import bearer_of
from .roles import registry_for

if TYPE_CHECKING:
    from ..kernel import GuardKernel
    from .app import ServerContext

log = logging.getLogger("sthyra_guard.anthropic")

# [key] C8: the studio key and a live conversation through this address are proved with the key the owner stores; the workstation must reach it directly (no proxy setting is read).
ANTHROPIC_UPSTREAM: Final = "https://api.anthropic.com"
PROXY_PATH: Final = "/anthropic/{turn}/{path:path}"
TEST_UPSTREAM_OPTION: Final = "test_anthropic_upstream"
TEST_UPSTREAM_ENV: Final = "STHYRA_ALLOW_TEST_UPSTREAM"

MAX_BODY_BYTES: Final = 32 * 1024 * 1024
MAX_ANSWER_BYTES: Final = 64 * 1024 * 1024
MAX_EVENT_BYTES: Final = 8 * 1024 * 1024
WITHHELD: Final = b"[withheld]"
TIMEOUT: Final = httpx2.Timeout(connect=30.0, read=600.0, write=60.0, pool=30.0)

# Request headers passed on: the ones the Messages API reads. The key is added by the Guard.
FORWARDED_REQUEST: Final = ("content-type", "accept", "anthropic-version", "anthropic-beta")
# Answer headers passed back: what the SDK reads to decide on a retry, and the request id for a report.
FORWARDED_ANSWER: Final = ("content-type", "request-id", "retry-after", "retry-after-ms", "x-should-retry")
FORWARDED_ANSWER_PREFIX: Final = "anthropic-ratelimit-"

NOT_RECOGNISED: Final = "The Guard did not recognise this caller."
NO_KEY: Final = "No studio key is stored. Add it in Settings."
KEY_UNUSABLE: Final = "The studio key cannot be used as it is stored. Store it again in Settings."
COULD_NOT_FINISH: Final = "The Guard could not finish this request."
ONLY_MESSAGES: Final = "The Guard passes on only the Messages API."
TOO_LARGE: Final = "This request is larger than the Guard passes on."
COULD_NOT_REACH: Final = "The Guard could not reach Anthropic."
NOT_TEST_UPSTREAM: Final = (
    "The test upstream is accepted only in stand-in mode, on this machine, when the environment allows it."
)

REACHES_OUTSIDE: Final = "The Guard refused this call: it asked for a tool that reaches outside the Guard."
UNREADABLE_CALL: Final = "The Guard could not read this call."

# Body fields that would let the model reach something other than the Guard: remote MCP servers, a container.
REACHING_FIELDS: Final = ("mcp_servers", "container")
# `anthropic-beta` values that switch on a reach outside the Guard on Anthropic's side; the others (caching,
# thinking, context management) are passed on.
REACHING_BETAS: Final = ("mcp-client", "code-execution", "web-fetch", "web-search", "computer-use", "files-api", "skills")

QUIET_LOGGERS: Final = ("httpx2", "httpcore2")

_MODELS_PATH = re.compile(r"^v1/models(/[A-Za-z0-9._:-]+)?$")
_EVENT_END = re.compile(rb"\r\n\r\n|\n\n|\r\r")


# ---------------------------------------------------------------- the upstream
def loopback_base(address: object) -> bool:
    """An `http(s)://<loopback>[:port]` address with nothing else in it."""
    if not isinstance(address, str):
        return False
    try:
        parts = urlsplit(address)
        port = parts.port
    except ValueError:
        return False
    if parts.scheme not in ("http", "https") or parts.username or parts.password or parts.query or parts.fragment:
        return False
    if parts.path not in ("", "/") or (port is not None and not 0 < port < 65536):
        return False
    host = parts.hostname
    if host == "localhost":
        return True
    try:
        return host is not None and ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def upstream_for(ctx: ServerContext) -> str:
    """Where calls go: Anthropic, unless the test-only upstream is given and allowed. A test upstream that is not
    allowed stops the Guard from starting."""
    given = ctx.options.get(TEST_UPSTREAM_OPTION)
    if given is None:
        return ANTHROPIC_UPSTREAM
    if os.environ.get(TEST_UPSTREAM_ENV) != "1" or ctx.mode != "stand-in" or not loopback_base(given):
        raise ValueError(NOT_TEST_UPSTREAM)
    return str(given).rstrip("/")


# ---------------------------------------------------------------- answers
def error_answer(status: int, kind: str, message: str) -> JSONResponse:
    """An error in Anthropic's own shape, so the SDK shows its sentence. None of these is retried."""
    return JSONResponse(
        {"type": "error", "error": {"type": kind, "message": message}},
        status_code=status,
        headers={"x-should-retry": "false"},
    )


def caller_token(headers: Headers) -> str | None:
    """The turn's token as the SDK sends its key."""
    given = headers.get("x-api-key")
    if given and given.strip():
        return given.strip()
    return bearer_of(headers.get("authorization"))


def route_of(method: str, path: str) -> str | None:
    """Which part of the Messages API a call is, or None for anything the proxy does not pass on."""
    if method == "POST" and path == "v1/messages":
        return "messages"
    if method == "POST" and path == "v1/messages/count_tokens":
        return "count_tokens"
    if method == "GET" and _MODELS_PATH.match(path):
        return "models"
    return None


def body_refusal(body: bytes) -> tuple[str | None, dict[str, Any] | None]:
    """Whether a Messages API body may go out (P3: the AI reaches nothing except the Guard): (None, the body read) when
    it may, else (the Guard's sentence, None). Refused: a body that is not a JSON object; one with `mcp_servers` or
    `container`; one whose `tools` is not a list of objects; one with a tool whose `type` is given and is not
    "custom". The SDK's own tools carry no type; every tool Anthropic runs or defines carries one, known or not."""
    try:
        sent = loads(body)
    except StrictJsonError:
        return UNREADABLE_CALL, None
    if not isinstance(sent, dict):
        return UNREADABLE_CALL, None
    if any(field in sent for field in REACHING_FIELDS):
        return REACHES_OUTSIDE, None
    if "tools" in sent:
        tools = sent["tools"]
        if not isinstance(tools, list) or not all(isinstance(tool, dict) for tool in tools):
            return UNREADABLE_CALL, None
        if any("type" in tool and tool["type"] != "custom" for tool in tools):
            return REACHES_OUTSIDE, None
    return None, sent


def kept_betas(header: str | None) -> str | None:
    """The `anthropic-beta` values passed on: each one that does not switch on a reach outside the Guard."""
    if not header:
        return None
    kept = [value.strip() for value in header.split(",") if value.strip()]
    kept = [value for value in kept if not value.lower().startswith(REACHING_BETAS)]
    return ",".join(kept) or None


def forwarded_headers(headers: Headers, key: str) -> dict[str, str]:
    out = {name: headers[name] for name in FORWARDED_REQUEST if name in headers and name != "anthropic-beta"}
    betas = kept_betas(headers.get("anthropic-beta"))
    if betas is not None:
        out["anthropic-beta"] = betas
    out["accept-encoding"] = "identity"
    out["x-api-key"] = key
    return out


def answer_headers(headers: httpx2.Headers) -> dict[str, str]:
    out: dict[str, str] = {}
    for name, value in headers.items():
        lower = name.lower()
        if lower in FORWARDED_ANSWER or lower.startswith(FORWARDED_ANSWER_PREFIX):
            out[lower] = value
    return out


def usable_key(key: str) -> bool:
    """A key that can go in a header as it is: visible ASCII with no spaces. Anything else is never sent, so no HTTP
    library can put a piece of it in an error."""
    return key.isascii() and key.isprintable() and " " not in key


def scrub(data: bytes, secret: bytes) -> bytes:
    """The answer with the studio key replaced, should Anthropic ever send it back."""
    return data.replace(secret, WITHHELD) if secret and secret in data else data


class EventSplitter:
    """Cuts a stream into whole server-sent events (each with its blank line), so each is read and passed on whole."""

    def __init__(self) -> None:
        self._buffer = b""

    def feed(self, chunk: bytes) -> list[bytes]:
        self._buffer += chunk
        events: list[bytes] = []
        while True:
            found = _EVENT_END.search(self._buffer)
            if found is None:
                break
            events.append(self._buffer[: found.end()])
            self._buffer = self._buffer[found.end() :]
        if len(self._buffer) > MAX_EVENT_BYTES:
            events.append(self._buffer)
            self._buffer = b""
        return events

    def rest(self) -> bytes:
        rest, self._buffer = self._buffer, b""
        return rest


def event_data(event: bytes) -> dict[str, Any] | None:
    """The JSON of an event's `data:` lines, or None."""
    lines = []
    for line in event.splitlines():
        if line.startswith(b"data:"):
            value = line[5:]
            lines.append(value[1:] if value.startswith(b" ") else value)
    if not lines:
        return None
    try:
        payload = loads(b"\n".join(lines))
    except StrictJsonError:
        return None
    return payload if isinstance(payload, dict) else None


# ---------------------------------------------------------------- one call
class Call:
    """One call on its way through: its usage so far, priced into its turn as it arrives, out of its reservation."""

    def __init__(
        self, kernel: GuardKernel, turns: TurnRegistry, turn: Turn, *, priced: bool, sent: dict[str, Any] | None, hold: Hold | None = None
    ) -> None:
        self.kernel = kernel
        self.turns = turns
        self.turn = turn
        self.hold = hold
        self.priced = priced
        requested = sent.get("model") if sent is not None else None
        # The model the call asked for, priced when the answer names none.
        self.requested_model = requested if isinstance(requested, str) else None
        self.model: str | None = None
        self.seen: dict[str, int] = {}
        self.cost = Decimal(0)
        self.late = Decimal(0)
        self.finished = False

    def usage(self, usage: Any, model: Any = None) -> None:
        if not self.priced:
            return
        if isinstance(model, str) and model:
            self.model = model
        merge_usage(self.seen, usage)
        if self.model is None:
            self.model = self.requested_model
        cost = call_cost(self.seen, self.model)
        delta = cost - self.cost
        if delta <= 0:
            return
        self.cost = cost
        if not self.turns.add_cost(self.turn, delta, self.hold):
            self.late += delta

    def event(self, event: bytes) -> None:
        data = event_data(event)
        if data is None:
            return
        kind = data.get("type")
        if kind == "message_start":
            message = data.get("message")
            if isinstance(message, dict):
                self.usage(message.get("usage"), message.get("model"))
        elif kind == "message_delta":
            self.usage(data.get("usage"))

    def answer(self, body: bytes) -> None:
        try:
            data = loads(body)
        except StrictJsonError:
            return
        if isinstance(data, dict):
            self.usage(data.get("usage"), data.get("model"))

    def finish(self) -> None:
        """Once: the call no longer runs, what is left of its reservation is let go, and what it spent after its turn
        was written is written now."""
        if self.finished:
            return
        self.finished = True
        self.turns.end(self.turn)
        if self.hold is not None:
            self.turns.release(self.hold)
        if self.late > 0:
            threading.Thread(target=self._write_late, name="sthyra-guard-late-spend", daemon=True).start()

    def _write_late(self) -> None:
        try:
            # Under the kernel's lock, as every reservation is made: the late spend is written and its hold let go
            # together, so a call checked meanwhile counts it once.
            with self.kernel.lock:
                ai_turns.settle_late(self.kernel, self.turn.project_id, self.late)
                if self.hold is not None:
                    self.turns.drop(self.hold)
        except Exception as error:  # noqa: BLE001 - a thread of its own: the outcome goes to the log, by name only
            log.info("anthropic late spend not written (%s)", type(error).__name__)
        finally:
            if self.hold is not None:
                self.turns.drop(self.hold)

    async def stream(self, upstream: httpx2.Response, secret: bytes) -> AsyncIterator[bytes]:
        """The answer's events as they come. If Anthropic breaks off, what came is passed on and counted."""
        splitter = EventSplitter()
        try:
            async for chunk in upstream.aiter_bytes():
                for event in splitter.feed(chunk):
                    self.event(event)
                    yield scrub(event, secret)
            rest = splitter.rest()
            if rest:
                self.event(rest)
                yield scrub(rest, secret)
        except httpx2.HTTPError:
            pass
        finally:
            self.finish()
            with anyio.CancelScope(shield=True):
                await upstream.aclose()


# ---------------------------------------------------------------- the route
class AnthropicProxy:
    """`/anthropic/<turnId>/<path>` for one Guard."""

    def __init__(self, ctx: ServerContext, kernel: GuardKernel, upstream: str) -> None:
        self.ctx = ctx
        self.kernel = kernel
        self.upstream = upstream
        self._client: httpx2.AsyncClient | None = None
        self._client_loop: object = None

    def client(self) -> httpx2.AsyncClient:
        """One pool of connections per event loop (the server runs one)."""
        loop = asyncio.get_running_loop()
        if self._client is None or self._client_loop is not loop:
            self._client = httpx2.AsyncClient(timeout=TIMEOUT, follow_redirects=False, trust_env=False)
            self._client_loop = loop
        return self._client

    def _key_and_refusal(
        self, turns: TurnRegistry, turn: Turn, most: Decimal
    ) -> tuple[str | None, Hold | None, tuple[str, str] | None]:
        """In a worker thread, under the kernel's lock (as `settings.storeKey` runs): the studio key, then whether the
        spend meter lets the call go out, with its reservation of `most` cents when it does. A key that cannot be sent
        reserves nothing."""
        with self.kernel.lock:
            key = key_store(self.kernel).read_for_use(CONVERSATION_KEY)
            if not key or not usable_key(key):
                return key or None, None, None
            try:
                hold, refusal = ai_turns.reserve_call(self.kernel, turn, most, turns)
                return key, hold, refusal
            except GuardError as error:
                return key, None, (error.code, error.message)

    async def handle(self, request: Request) -> Response:
        started = time.monotonic()
        path = request.path_params.get("path", "")
        outcome = ""
        try:
            response = await self._handle(request, path)
        except Exception as error:  # noqa: BLE001 - nothing raised here may carry a value out, in an answer or a log
            response, outcome = error_answer(500, "api_error", COULD_NOT_FINISH), f" ({type(error).__name__})"
        what = route_of(request.method, path) or "other"
        log.info("anthropic %s %s%s %.1fms", what, response.status_code, outcome, (time.monotonic() - started) * 1000)
        return response

    async def _handle(self, request: Request, path: str) -> Response:
        turns = turns_for(self.kernel)
        roles = registry_for(self.kernel)
        for ended in turns.due():
            # A turn ended by time: its Role tokens end now; its spend is written at the next open or close.
            roles.revoke_session(ended.id)
        turn = turns.admit(request.path_params.get("turn"), caller_token(request.headers))
        if turn is None:
            return error_answer(401, "authentication_error", NOT_RECOGNISED)
        route = route_of(request.method, path)
        if route is None:
            return error_answer(404, "not_found_error", ONLY_MESSAGES)
        try:
            body = await self._body(request)
        except ClientDisconnect:
            return Response(status_code=400)
        if body is None:
            return error_answer(413, "request_too_large", TOO_LARGE)
        sent: dict[str, Any] | None = None
        if route in ("messages", "count_tokens"):
            # Before the key, the spend meter or anything else: a call that would reach outside the Guard never goes.
            reach, sent = body_refusal(body)
            if reach is not None:
                return error_answer(400, "invalid_request_error", reach)

        # The most this call can cost: only a message is priced (counting tokens and listing models cost nothing).
        most = most_cost(sent, len(body)) if route == "messages" and sent is not None else Decimal(0)
        key, hold, refusal = await run_in_threadpool(self._key_and_refusal, turns, turn, most)
        if key is None:
            return error_answer(401, "authentication_error", NO_KEY)
        if not usable_key(key):
            return error_answer(401, "authentication_error", KEY_UNUSABLE)
        if refusal is not None:
            return error_answer(403, "permission_error", refusal[1])
        # From here the call holds its reservation: every way out finishes the call, which lets it go.
        turns.begin(turn)
        call = Call(self.kernel, turns, turn, priced=False, sent=sent, hold=hold)
        handed_on = False
        try:
            secret = key.encode("ascii")
            client = self.client()
            query = request.url.query
            url = f"{self.upstream}/{path}" + (f"?{query}" if query else "")
            outgoing = client.build_request(
                request.method,
                url,
                headers=forwarded_headers(request.headers, key),
                content=body if request.method == "POST" else None,
            )
            try:
                upstream = await client.send(outgoing, stream=True)
            except httpx2.HTTPError:
                return error_answer(502, "api_error", COULD_NOT_REACH)
            call.priced = route == "messages" and upstream.status_code == 200
            if call.priced:
                turns.add_call(turn)
            headers = answer_headers(upstream.headers)
            if "text/event-stream" in upstream.headers.get("content-type", "").lower():
                streamed = ProxiedStream(call, upstream, secret, status_code=upstream.status_code, headers=headers)
                handed_on = True
                return streamed
            try:
                data = await self._answer(upstream)
            except httpx2.HTTPError:
                return error_answer(502, "api_error", COULD_NOT_REACH)
            finally:
                await upstream.aclose()
            if data is None:
                return error_answer(502, "api_error", COULD_NOT_REACH)
            call.answer(data)
            return Response(scrub(data, secret), status_code=upstream.status_code, headers=headers)
        finally:
            if not handed_on:
                call.finish()

    @staticmethod
    async def _body(request: Request) -> bytes | None:
        chunks: list[bytes] = []
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_BODY_BYTES:
                return None
            chunks.append(chunk)
        return b"".join(chunks)

    @staticmethod
    async def _answer(upstream: httpx2.Response) -> bytes | None:
        chunks: list[bytes] = []
        size = 0
        async for chunk in upstream.aiter_bytes():
            size += len(chunk)
            if size > MAX_ANSWER_BYTES:
                return None
            chunks.append(chunk)
        return b"".join(chunks)


class ProxiedStream(StreamingResponse):
    """A streamed answer that always finishes its call and lets go of Anthropic's answer, even when the SDK goes away
    before the first event."""

    def __init__(self, call: Call, upstream: httpx2.Response, secret: bytes, *, status_code: int, headers: dict[str, str]) -> None:
        super().__init__(call.stream(upstream, secret), status_code=status_code, headers=headers)
        self._call = call
        self._upstream = upstream

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._call.finish()
            with anyio.CancelScope(shield=True):
                await self._upstream.aclose()


# ---------------------------------------------------------------- mounting
def _served_base(ctx: ServerContext) -> str | None:
    return f"http://127.0.0.1:{ctx.port}/anthropic" if ctx.port is not None else None


def quiet_library_logs() -> None:
    """The HTTP library logs each request below WARNING; the Guard's log never holds an address or a header."""
    for name in QUIET_LOGGERS:
        library = logging.getLogger(name)
        if library.level < logging.WARNING:
            library.setLevel(logging.WARNING)


def mount(app: Starlette, ctx: ServerContext) -> None:
    """Joins `/anthropic/<turnId>/...` to the Guard's app (serve modes only; the test server has none)."""
    if ctx.mode == "test" or ctx.kernel is None:
        return
    upstream = upstream_for(ctx)
    quiet_library_logs()
    kernel = ctx.kernel
    # The port is known only once the server has its socket, so the address is read when asked for.
    kernel.runtime[PROXY_URL_KEY] = functools.partial(_served_base, ctx)
    proxy = AnthropicProxy(ctx, kernel, upstream)
    app.router.routes.append(Route(PROXY_PATH, endpoint=proxy.handle, methods=["GET", "POST"], name="anthropic"))


__all__ = [
    "ANTHROPIC_UPSTREAM",
    "PROXY_PATH",
    "AnthropicProxy",
    "Call",
    "EventSplitter",
    "ProxiedStream",
    "body_refusal",
    "kept_betas",
    "loopback_base",
    "mount",
    "upstream_for",
    "usable_key",
]
