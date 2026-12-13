"""The Anthropic proxy (server/anthropic_proxy.py) over real HTTP on 127.0.0.1, against a fake Anthropic.

The fake is a small Starlette app on port 0 of this machine, given to the Guard as its test-only upstream
(`test_anthropic_upstream`, allowed by STHYRA_ALLOW_TEST_UPSTREAM=1 in stand-in mode only). It records every call it
gets and answers as each test scripts it. Nothing here leaves 127.0.0.1 (tests/conftest.py refuses any other
address), and the studio key is a made-up value stored through `settings.storeKey`: the tests prove it reaches the
fake as `x-api-key` and appears in no answer, no log line and no file.
"""

from __future__ import annotations

import asyncio
import http.client
import json
import logging
import os
import secrets
import subprocess
import sys
import threading
import time
from decimal import Decimal
from pathlib import Path
from typing import Any, Callable, Iterator

import httpx2
import pytest
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core import ai_turns
from sthyra_guard.core.ai_turns import CLAUDE_LINE, RUNTIME_KEY, TurnRegistry, turns_for
from sthyra_guard.core.model_prices import call_cost, whole_cents
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server import anthropic_proxy
from sthyra_guard.server.anthropic_proxy import ANTHROPIC_UPSTREAM, AnthropicProxy, upstream_for
from sthyra_guard.server.app import ServerContext, ServerThread, create_app
from sthyra_guard.server.roles import registry_for
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
APP_SECRET = "app-secret-for-the-proxy-tests"
MCP_SECRET = "mcp-secret-for-the-proxy-tests"
# Made up for this run, shaped like nothing real: found only where the Guard must send it.
MADE_UP_KEY = "made-up-studio-key-" + secrets.token_hex(12)
PROJECT = "veranza"

STREAM_USAGE_START = {"input_tokens": 1200, "cache_creation_input_tokens": 3000, "cache_read_input_tokens": 50_000, "output_tokens": 1}
STREAM_USAGE_END = {"output_tokens": 850}
STREAM_MODEL = "claude-opus-5-5"


def sse(kind: str, data: dict[str, Any]) -> bytes:
    return f"event: {kind}\ndata: {json.dumps(data)}\n\n".encode()


def stream_events(model: str = STREAM_MODEL, start: dict[str, Any] = STREAM_USAGE_START, end: dict[str, Any] = STREAM_USAGE_END) -> list[bytes]:
    return [
        sse("message_start", {"type": "message_start", "message": {"id": "msg_s", "type": "message", "role": "assistant", "model": model, "content": [], "usage": start}}),
        sse("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}),
        sse("ping", {"type": "ping"}),
        sse("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "The counter is oak."}}),
        sse("content_block_stop", {"type": "content_block_stop", "index": 0}),
        sse("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": end}),
        sse("message_stop", {"type": "message_stop"}),
    ]


def message_json(model: str = "claude-sonnet-5-5", usage: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "id": "msg_j",
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": [{"type": "text", "text": "Done."}],
        "stop_reason": "end_turn",
        "usage": usage if usage is not None else {"input_tokens": 2000, "output_tokens": 500},
    }


# ---------------------------------------------------------------- the fake Anthropic
class FakeAnthropic:
    """Records each call; answers with `self.answer(seen)`."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.answer: Callable[[dict[str, Any]], Response] = lambda seen: JSONResponse(message_json())
        self.app = Starlette(routes=[Route("/{path:path}", self.handle, methods=["GET", "POST", "PUT", "DELETE"])])

    async def handle(self, request: Request) -> Response:
        seen = {
            "method": request.method,
            "path": request.url.path,
            "query": request.url.query,
            "headers": {k.lower(): v for k, v in request.headers.items()},
            "body": await request.body(),
        }
        self.calls.append(seen)
        return self.answer(seen)


def chunked(data: bytes, size: int) -> list[bytes]:
    return [data[i : i + size] for i in range(0, len(data), size)]


class Gate:
    """Holds a stream back after its first part until the test lets it go, and remembers whether it was let go."""

    def __init__(self) -> None:
        self.event = threading.Event()
        self.opened_in_time: bool | None = None

    async def wait(self, timeout: float = 10.0) -> None:
        deadline = time.monotonic() + timeout
        while not self.event.is_set() and time.monotonic() < deadline:
            await asyncio.sleep(0.01)
        self.opened_in_time = self.event.is_set()


def streamed(parts: list[bytes], gate: Gate | None = None, after: int = 1) -> Callable[[dict[str, Any]], Response]:
    """An event-stream answer of these byte pieces, held back after the first `after` pieces when there is a gate."""

    def answer(seen: dict[str, Any]) -> Response:
        async def body() -> Any:
            for index, part in enumerate(parts):
                if gate is not None and index == after:
                    await gate.wait()
                yield part

        return StreamingResponse(body(), media_type="text/event-stream", headers={"request-id": "req_stream"})

    return answer


# ---------------------------------------------------------------- the Guard
class Guard:
    def __init__(self, kernel: GuardKernel, app: Starlette, server: ServerThread, fake: FakeAnthropic) -> None:
        self.kernel = kernel
        self.app = app
        self.server = server
        self.fake = fake

    @property
    def port(self) -> int:
        return self.server.port

    def rpc(self, name: str, *args: Any) -> Any:
        status, _, body = request(self.port, "POST", f"/rpc/{name}", json.dumps({"args": list(args)}).encode(), {"Authorization": f"Bearer {APP_SECRET}", "Content-Type": "application/json"})
        answer = json.loads(body)
        assert status == 200 and answer["ok"], answer
        return answer.get("value")

    def open(self, project: str = PROJECT) -> dict[str, Any]:
        return self.rpc("ai.openTurn", project)

    def path(self, opened: dict[str, Any], api: str = "v1/messages") -> str:
        prefix = f"http://127.0.0.1:{self.port}"
        assert opened["proxyBaseUrl"].startswith(prefix + "/anthropic/")
        return opened["proxyBaseUrl"][len(prefix) :] + "/" + api

    def proxy(self) -> AnthropicProxy:
        route = next(r for r in self.app.router.routes if getattr(r, "name", None) == "anthropic")
        return route.endpoint.__self__  # type: ignore[attr-defined,no-any-return]


def request(port: int, method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
    connection.request(method, path, body=body, headers=headers or {})
    response = connection.getresponse()
    payload = response.read()
    connection.close()
    return response.status, {k.lower(): v for k, v in response.getheaders()}, payload


def sdk_headers(token: str, *, bearer: bool = False) -> dict[str, str]:
    """What the SDK sends with its key (the turn's proxy token), and two headers the proxy does not pass on."""
    auth = {"Authorization": f"Bearer {token}"} if bearer else {"x-api-key": token}
    return {
        **auth,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "interleaved-thinking-2025-05-14",
        "content-type": "application/json",
        "x-stainless-os": "MacOS",
        "cookie": "a=b",
    }


MESSAGES_BODY = json.dumps({"model": "claude-sonnet-5-5", "max_tokens": 1024, "messages": [{"role": "user", "content": "Hello"}]}).encode()


@pytest.fixture(scope="module")
def guard(tmp_path_factory: pytest.TempPathFactory, contract_dir: Path) -> Iterator[Guard]:
    fake = FakeAnthropic()
    upstream = ServerThread(fake.app).start()
    config = GuardConfig(data_dir=tmp_path_factory.mktemp("proxy") / "data", mode="stand-in", contract_dir=contract_dir)
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("STHYRA_ALLOW_TEST_UPSTREAM", "1")
        ctx = ServerContext(
            mode="stand-in",
            contract_dir=contract_dir,
            config=config,
            kernel=kernel,
            app_secret=APP_SECRET,
            mcp_secret=MCP_SECRET,
            options={"test_anthropic_upstream": upstream.url},
        )
        app = create_app(ctx)
    server = ServerThread(app).start()
    g = Guard(kernel, app, server, fake)
    g.rpc("settings.storeKey", "key-anthropic", MADE_UP_KEY)
    yield g
    server.stop()
    upstream.stop()


@pytest.fixture
def g(guard: Guard) -> Iterator[Guard]:
    guard.fake.calls.clear()
    guard.fake.answer = lambda seen: JSONResponse(message_json())
    yield guard


def assert_no_key(*pieces: Any) -> None:
    for piece in pieces:
        text = piece if isinstance(piece, (bytes, str)) else repr(piece)
        assert (MADE_UP_KEY.encode() if isinstance(text, bytes) else MADE_UP_KEY) not in text


# ---------------------------------------------------------------- the key goes out, and only there
def test_a_call_goes_to_anthropic_with_the_studio_key(g: Guard) -> None:
    opened = g.open()
    status, headers, body = request(g.port, "POST", g.path(opened) + "?beta=true", MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    assert status == 200
    assert json.loads(body) == message_json()
    [sent] = g.fake.calls
    assert sent["method"] == "POST" and sent["path"] == "/v1/messages" and sent["query"] == "beta=true"
    assert sent["body"] == MESSAGES_BODY
    assert sent["headers"]["x-api-key"] == MADE_UP_KEY
    assert sent["headers"]["anthropic-version"] == "2023-06-01"
    assert sent["headers"]["anthropic-beta"] == "interleaved-thinking-2025-05-14"
    assert "authorization" not in sent["headers"] and "cookie" not in sent["headers"] and "x-stainless-os" not in sent["headers"]
    assert opened["proxyToken"] not in json.dumps(sent["headers"])
    assert_no_key(body, json.dumps(headers))
    g.rpc("ai.closeTurn", opened["turnId"])


def test_the_sdk_may_send_its_key_as_a_bearer_token(g: Guard) -> None:
    opened = g.open()
    status, _, _ = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"], bearer=True))
    assert status == 200
    [sent] = g.fake.calls
    assert sent["headers"]["x-api-key"] == MADE_UP_KEY and "authorization" not in sent["headers"]
    g.rpc("ai.closeTurn", opened["turnId"])


def test_only_the_headers_the_sdk_reads_come_back(g: Guard) -> None:
    g.fake.answer = lambda seen: JSONResponse(
        message_json(),
        headers={"request-id": "req_1", "anthropic-ratelimit-requests-remaining": "49", "set-cookie": "x=y", "anthropic-organization-id": "org-1"},
    )
    opened = g.open()
    status, headers, _ = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    assert status == 200
    assert headers["request-id"] == "req_1" and headers["anthropic-ratelimit-requests-remaining"] == "49"
    assert "set-cookie" not in headers and "anthropic-organization-id" not in headers
    g.rpc("ai.closeTurn", opened["turnId"])


# ---------------------------------------------------------------- nothing but the Guard (P3)
REACHES_OUTSIDE = "The Guard refused this call: it asked for a tool that reaches outside the Guard."
UNREADABLE_CALL = "The Guard could not read this call."
GUARD_TOOLS = [
    {"name": "Agent", "description": "Hand work to a Role.", "input_schema": {"type": "object", "properties": {"subagent_type": {"type": "string"}}}},
    {
        "name": "mcp__guard-coordinator__guard_submit",
        "description": "Ask the Guard for one action.",
        "input_schema": {"type": "object", "properties": {"action": {"type": "string"}}, "required": ["action"]},
    },
    {"type": "custom", "name": "mcp__guard-coordinator__guard_check_decision", "input_schema": {"type": "object"}},
]


def messages_body(**extra: Any) -> bytes:
    return json.dumps({"model": "claude-sonnet-5-5", "max_tokens": 1024, "messages": [{"role": "user", "content": "Hello"}], **extra}).encode()


@pytest.mark.parametrize(
    "body, sentence",
    [
        (messages_body(mcp_servers=[{"type": "url", "url": "https://mcp.example/sse", "name": "elsewhere"}]), REACHES_OUTSIDE),
        (messages_body(mcp_servers=[]), REACHES_OUTSIDE),
        (messages_body(container="container_011"), REACHES_OUTSIDE),
        (messages_body(tools=[*GUARD_TOOLS, {"type": "web_search_20260209", "name": "web_search", "max_uses": 5}]), REACHES_OUTSIDE),
        (messages_body(tools=[{"type": "web_fetch_20260209", "name": "web_fetch"}]), REACHES_OUTSIDE),
        (messages_body(tools=[{"type": "code_execution_20250825", "name": "code_execution"}]), REACHES_OUTSIDE),
        (messages_body(tools=[{"type": "bash_20250124", "name": "bash"}]), REACHES_OUTSIDE),
        (messages_body(tools=[{"type": "memory_20250818", "name": "memory"}]), REACHES_OUTSIDE),
        (messages_body(tools=[{"type": "some_future_tool_20270101", "name": "future"}]), REACHES_OUTSIDE),
        (messages_body(tools=[{"type": None, "name": "untyped"}]), REACHES_OUTSIDE),
        (messages_body(tools={"name": "Agent"}), UNREADABLE_CALL),
        (messages_body(tools=["Agent"]), UNREADABLE_CALL),
        (messages_body(tools=None), UNREADABLE_CALL),
        (b"[1, 2]", UNREADABLE_CALL),
        (b"not json", UNREADABLE_CALL),
        (b"", UNREADABLE_CALL),
        (b'{"model": NaN}', UNREADABLE_CALL),
    ],
)
@pytest.mark.parametrize("api", ["v1/messages", "v1/messages/count_tokens"])
def test_a_call_that_reaches_outside_the_guard_never_goes(g: Guard, body: bytes, sentence: str, api: str) -> None:
    opened = g.open()
    status, headers, answer = request(g.port, "POST", g.path(opened, api), body, sdk_headers(opened["proxyToken"]))
    assert status == 400 and headers["x-should-retry"] == "false"
    assert json.loads(answer) == {"type": "error", "error": {"type": "invalid_request_error", "message": sentence}}
    assert g.fake.calls == []
    assert_no_key(answer, json.dumps(headers))
    assert b"mcp.example" not in answer and b"container_011" not in answer  # the body is never echoed
    turn = turns_for(g.kernel).get(opened["turnId"])
    assert turn is not None and turn.calls == 0 and turn.cost == 0
    assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 0}


def test_the_sdks_own_tools_go_through(g: Guard) -> None:
    opened = g.open()
    body = messages_body(tools=GUARD_TOOLS, tool_choice={"type": "auto"}, system=[{"type": "text", "text": "You are the Coordinator.", "cache_control": {"type": "ephemeral"}}])
    status, _, _ = request(g.port, "POST", g.path(opened), body, sdk_headers(opened["proxyToken"]))
    assert status == 200
    [sent] = g.fake.calls
    assert sent["body"] == body
    assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 1}


def test_betas_that_reach_outside_the_guard_are_dropped(g: Guard) -> None:
    opened = g.open()
    asked = (
        "prompt-caching-2024-07-31, mcp-client-2025-04-04,interleaved-thinking-2025-05-14,code-execution-2025-08-25,"
        "web-fetch-2025-09-10, web-search-2025-03-05,Computer-Use-2025-01-24,files-api-2025-04-14,skills-2025-10-02,"
        "context-management-2025-06-27"
    )
    headers = {**sdk_headers(opened["proxyToken"]), "anthropic-beta": asked}
    assert request(g.port, "POST", g.path(opened), MESSAGES_BODY, headers)[0] == 200
    only_reaching = {**sdk_headers(opened["proxyToken"]), "anthropic-beta": "mcp-client-2025-04-04,web-search-2025-03-05"}
    assert request(g.port, "POST", g.path(opened), MESSAGES_BODY, only_reaching)[0] == 200
    first, second = g.fake.calls
    assert first["headers"]["anthropic-beta"] == "prompt-caching-2024-07-31,interleaved-thinking-2025-05-14,context-management-2025-06-27"
    assert "anthropic-beta" not in second["headers"]
    g.rpc("ai.closeTurn", opened["turnId"])


def test_kept_betas() -> None:
    assert anthropic_proxy.kept_betas(None) is None
    assert anthropic_proxy.kept_betas("") is None
    assert anthropic_proxy.kept_betas(" , ,") is None
    assert anthropic_proxy.kept_betas("files-api-2025-04-14") is None
    assert anthropic_proxy.kept_betas("claude-code-20250219 ,oauth-2025-04-20") == "claude-code-20250219,oauth-2025-04-20"


def test_an_answer_carrying_the_key_has_it_withheld(g: Guard) -> None:
    def echo(seen: dict[str, Any]) -> Response:
        given = seen["headers"].get("x-api-key", "")
        return JSONResponse({"type": "error", "error": {"type": "authentication_error", "message": f"invalid x-api-key {given}"}}, status_code=401)

    g.fake.answer = echo
    opened = g.open()
    status, headers, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    assert status == 401
    assert_no_key(body, json.dumps(headers))
    assert b"invalid x-api-key [withheld]" in body

    def echo_stream(seen: dict[str, Any]) -> Response:
        given = seen["headers"].get("x-api-key", "")
        parts = chunked(sse("error", {"type": "error", "error": {"type": "overloaded_error", "message": given}}), 7)
        return streamed(parts)(seen)

    g.fake.answer = echo_stream
    status, _, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    assert status == 200
    assert_no_key(body)
    assert b"[withheld]" in body
    g.rpc("ai.closeTurn", opened["turnId"])


# ---------------------------------------------------------------- streaming
def test_a_stream_comes_back_byte_for_byte_and_as_it_is_made(g: Guard) -> None:
    events = stream_events()
    upstream_bytes = b"".join(events)
    gate = Gate()
    # Pieces that cut events in the middle; the stream is held after the first event until the test has it.
    first = chunked(events[0], 37)
    pieces = first + chunked(b"".join(events[1:]), 37)
    g.fake.answer = streamed(pieces, gate, after=len(first))
    opened = g.open()
    received = b""
    with httpx2.Client(trust_env=False, timeout=15) as client:
        with client.stream("POST", f"http://127.0.0.1:{g.port}{g.path(opened)}", content=MESSAGES_BODY, headers=sdk_headers(opened["proxyToken"])) as response:
            assert response.status_code == 200
            assert response.headers["content-type"].startswith("text/event-stream")
            assert response.headers["request-id"] == "req_stream"
            chunks = response.iter_raw()
            while len(received) < len(events[0]):
                received += next(chunks)
            # The first event came through whole before Anthropic sent the rest.
            assert received == events[0]
            assert gate.opened_in_time is None
            gate.event.set()
            for chunk in chunks:
                received += chunk
    assert gate.opened_in_time is True
    assert received == upstream_bytes
    g.rpc("ai.closeTurn", opened["turnId"])


def test_usage_is_priced_from_a_stream_and_a_json_answer(g: Guard) -> None:
    before = g.rpc("projects.spend", PROJECT)
    history_before = len(g.kernel.store.read_history(PROJECT))
    opened = g.open()
    g.fake.answer = streamed(chunked(b"".join(stream_events()), 50))
    assert request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))[0] == 200
    g.fake.answer = lambda seen: JSONResponse(message_json())
    assert request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))[0] == 200
    turn = turns_for(g.kernel).get(opened["turnId"])
    assert turn is not None and turn.calls == 2 and turn.in_flight == 0
    stream_cost = call_cost({"input": 1200, "cache_write": 3000, "cache_read": 50_000, "output": 850}, STREAM_MODEL)
    json_cost = call_cost({"input": 2000, "output": 500}, "claude-sonnet-5-5")
    assert stream_cost == Decimal("4.68") and json_cost == Decimal("0.9")
    assert turn.cost == stream_cost + json_cost
    closed = g.rpc("ai.closeTurn", opened["turnId"])
    assert closed == {"costCents": whole_cents(stream_cost + json_cost)} == {"costCents": 6}
    after = g.rpc("projects.spend", PROJECT)
    assert after["spendCents"] == before["spendCents"] + 6 == sum(line["cents"] for line in after["lines"])
    line = lambda spend: next(x["cents"] for x in spend["lines"] if x["label"] == CLAUDE_LINE)  # noqa: E731
    assert line(after) == line(before) + 6
    added = g.kernel.store.read_history(PROJECT)[history_before:]
    assert [(e["kind"], e["summary"], e["costCents"]) for e in added] == [("spend", "Conversation: 2 calls", 6)]


def test_count_tokens_and_models_go_through_unpriced(g: Guard) -> None:
    g.fake.answer = lambda seen: JSONResponse({"input_tokens": 999_999} if "count_tokens" in seen["path"] else {"data": [], "has_more": False})
    opened = g.open()
    token = opened["proxyToken"]
    status, _, body = request(g.port, "POST", g.path(opened, "v1/messages/count_tokens"), MESSAGES_BODY, sdk_headers(token))
    assert status == 200 and json.loads(body) == {"input_tokens": 999_999}
    status, _, _ = request(g.port, "GET", g.path(opened, "v1/models"), None, sdk_headers(token))
    assert status == 200
    status, _, _ = request(g.port, "GET", g.path(opened, "v1/models/claude-opus-5-5"), None, sdk_headers(token))
    assert status == 200
    assert [c["path"] for c in g.fake.calls] == ["/v1/messages/count_tokens", "/v1/models", "/v1/models/claude-opus-5-5"]
    turn = turns_for(g.kernel).get(opened["turnId"])
    assert turn is not None and turn.calls == 0 and turn.cost == 0
    assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 0}


def test_an_error_answer_is_passed_back_and_not_priced(g: Guard) -> None:
    g.fake.answer = lambda seen: JSONResponse({"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}, status_code=529, headers={"x-should-retry": "true"})
    opened = g.open()
    status, headers, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    assert status == 529 and headers["x-should-retry"] == "true"
    assert json.loads(body)["error"]["type"] == "overloaded_error"
    assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 0}


# ---------------------------------------------------------------- refusals
def test_a_call_over_the_cap_is_refused_and_not_retried(g: Guard) -> None:
    spend = g.rpc("projects.spend", PROJECT)
    opened = g.open()
    try:
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"])
        status, headers, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 403 and headers["x-should-retry"] == "false"
        error = json.loads(body)
        assert error["type"] == "error" and error["error"]["type"] == "permission_error"
        assert error["error"]["message"].endswith("monthly cap, so the conversation stops here. Raise the cap in Settings to go on.")
        assert g.fake.calls == []
    finally:
        g.rpc("settings.setProjectCap", PROJECT, spend["capCents"])
        g.rpc("ai.closeTurn", opened["turnId"])


def test_a_turn_that_reaches_the_cap_is_refused_its_next_call(g: Guard) -> None:
    spend = g.rpc("projects.spend", PROJECT)
    opened = g.open()
    try:
        # 50 cents of headroom; one call spends 60 (Claude Sonnet 5.5, 60,000 output tokens): the next one is refused.
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"] + 50)
        g.fake.answer = lambda seen: JSONResponse(message_json(usage={"input_tokens": 0, "output_tokens": 60_000}))
        assert request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))[0] == 200
        status, _, _ = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 403
        assert len(g.fake.calls) == 1
        assert g.open()["headroomCents"] == 0
    finally:
        g.rpc("settings.setProjectCap", PROJECT, spend["capCents"])
        assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 60}


# ---------------------------------------------------------------- calls in flight hold their most against the cap
CAP_SENTENCE_END = "so the conversation stops here. Raise the cap in Settings to go on."


def held_json(gate: Gate, usage: dict[str, Any]) -> Callable[[dict[str, Any]], Response]:
    """A JSON answer held back at Anthropic until the test lets it go: the call is in flight meanwhile."""

    def answer(seen: dict[str, Any]) -> Response:
        async def body() -> Any:
            await gate.wait()
            yield json.dumps(message_json(usage=usage)).encode()

        return StreamingResponse(body(), media_type="application/json")

    return answer


def most_of(body: bytes) -> Decimal:
    return ai_turns.most_cost(json.loads(body), len(body))


def wait_for(done: Callable[[], bool], seconds: float = 10.0) -> bool:
    deadline = time.monotonic() + seconds
    while not done() and time.monotonic() < deadline:
        time.sleep(0.01)
    return done()


def test_calls_in_flight_together_cannot_take_the_project_past_its_cap(g: Guard) -> None:
    """T29 review, should-fix 6: a call went out whenever settled spend was under the cap, so two calls running
    together (two Roles, or the Coordinator and a Role) each passed the check and took the Project past its cap."""
    spend = g.rpc("projects.spend", PROJECT)
    body = messages_body(max_tokens=64_000)
    # Claude Sonnet 5.5: 64,000 tokens at $10 a million is 64 cents; with the prompt's bound, 66 cents to reserve.
    assert whole_cents(most_of(body)) == 66
    gate = Gate()
    g.fake.answer = held_json(gate, {"input_tokens": 0, "output_tokens": 60_000})
    opened = g.open()
    answers: list[tuple[int, bytes]] = []

    def send() -> None:
        status, _, answer = request(g.port, "POST", g.path(opened), body, sdk_headers(opened["proxyToken"]))
        answers.append((status, answer))

    try:
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"] + 100)  # room for one reservation, not two
        threads = [threading.Thread(target=send) for _ in range(2)]
        for thread in threads:
            thread.start()
        # One call is held at Anthropic; the other is answered by the Guard alone. (Were both let out, neither would
        # be answered until the gate opens, and the month would end 20 cents over the cap.)
        wait_for(lambda: len(answers) > 0)
        gate.event.set()
        for thread in threads:
            thread.join(20)
        assert sorted(status for status, _ in answers) == [200, 403], answers
        refused = next(json.loads(answer) for status, answer in answers if status == 403)
        assert refused["error"]["type"] == "permission_error"
        assert refused["error"]["message"].endswith("and this call could take it past the cap, " + CAP_SENTENCE_END)
        assert len(g.fake.calls) == 1
        assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 60}
        after = g.rpc("projects.spend", PROJECT)
        assert after["spendCents"] == spend["spendCents"] + 60 <= after["capCents"]
    finally:
        gate.event.set()
        g.rpc("settings.setProjectCap", PROJECT, spend["capCents"])
        g.rpc("ai.closeTurn", opened["turnId"])


def test_a_reservation_counts_while_its_call_runs_and_is_settled_to_what_the_call_cost(g: Guard) -> None:
    spend = g.rpc("projects.spend", PROJECT)
    turns = turns_for(g.kernel)
    big, small = messages_body(max_tokens=64_000), messages_body(max_tokens=38_000)
    assert whole_cents(most_of(big)) == 66 and whole_cents(most_of(small)) == 40
    gate = Gate()
    g.fake.answer = held_json(gate, {"input_tokens": 0, "output_tokens": 60_000})
    opened = g.open()
    answers: list[int] = []
    try:
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"] + 100)
        running = threading.Thread(target=lambda: answers.append(request(g.port, "POST", g.path(opened), big, sdk_headers(opened["proxyToken"]))[0]))
        running.start()
        assert wait_for(lambda: len(g.fake.calls) == 1)
        # In flight: its most is held against the cap, in the headroom of a new turn too.
        assert turns.holds(PROJECT) == 1 and turns.open_cents(PROJECT) == 66
        other = g.open()
        assert other["headroomCents"] == 100 - 66
        g.rpc("ai.closeTurn", other["turnId"])
        status, _, _ = request(g.port, "POST", g.path(opened), small, sdk_headers(opened["proxyToken"]))
        assert status == 403  # 66 held and 40 more would pass 100
        gate.event.set()
        running.join(20)
        assert answers == [200]
        # Ended: the reservation is let go and the turn keeps what the call cost, 60 cents, so 40 more fit.
        assert turns.holds(PROJECT) == 0 and turns.open_cents(PROJECT) == 60
        g.fake.answer = lambda seen: JSONResponse(message_json(usage={"input_tokens": 0, "output_tokens": 1000}))
        status, _, _ = request(g.port, "POST", g.path(opened), small, sdk_headers(opened["proxyToken"]))
        assert status == 200
        assert turns.holds(PROJECT) == 0
        assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 61}
        assert len(g.fake.calls) == 2
    finally:
        gate.event.set()
        g.rpc("settings.setProjectCap", PROJECT, spend["capCents"])
        g.rpc("ai.closeTurn", opened["turnId"])


def test_a_call_that_fails_or_is_cut_off_lets_its_reservation_go(g: Guard) -> None:
    spend = g.rpc("projects.spend", PROJECT)
    turns = turns_for(g.kernel)
    big = messages_body(max_tokens=64_000)
    opened = g.open()
    proxy = g.proxy()
    kept = proxy.upstream
    try:
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"] + 100)
        # Anthropic answers an error: nothing is priced and nothing stays held.
        g.fake.answer = lambda seen: JSONResponse({"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}, status_code=529)
        assert request(g.port, "POST", g.path(opened), big, sdk_headers(opened["proxyToken"]))[0] == 529
        assert turns.holds(PROJECT) == 0 and turns.open_cents(PROJECT) == 0
        # Anthropic out of reach.
        closed = ServerThread(Starlette())
        closed_url = closed.url
        closed.sock.close()
        proxy.upstream = closed_url
        assert request(g.port, "POST", g.path(opened), big, sdk_headers(opened["proxyToken"]))[0] == 502
        proxy.upstream = kept
        assert turns.holds(PROJECT) == 0 and turns.open_cents(PROJECT) == 0
        # The SDK leaves a stream after its first event: the reservation goes, what came stays counted.
        gate = Gate()
        start = {"input_tokens": 1000, "output_tokens": 1}
        g.fake.answer = streamed(stream_events("claude-sonnet-5-5", start, {"output_tokens": 60_000}), gate)
        with httpx2.Client(trust_env=False, timeout=15) as client:
            with client.stream("POST", f"http://127.0.0.1:{g.port}{g.path(opened)}", content=big, headers=sdk_headers(opened["proxyToken"])) as response:
                next(response.iter_raw())
                assert turns.holds(PROJECT) == 1
        gate.event.set()
        assert wait_for(lambda: turns.holds(PROJECT) == 0)
        came = call_cost({"input": 1000, "output": 1}, "claude-sonnet-5-5")
        assert turns.open_cents(PROJECT) == whole_cents(came) == 1
        # A call refused by the cap holds nothing either; with every reservation let go, a call that fits goes out.
        g.fake.answer = lambda seen: JSONResponse(message_json(usage={"input_tokens": 0, "output_tokens": 1000}))
        assert request(g.port, "POST", g.path(opened), messages_body(max_tokens=200_000), sdk_headers(opened["proxyToken"]))[0] == 403
        assert turns.holds(PROJECT) == 0
        assert request(g.port, "POST", g.path(opened), big, sdk_headers(opened["proxyToken"]))[0] == 200
        assert turns.holds(PROJECT) == 0
    finally:
        proxy.upstream = kept
        g.rpc("settings.setProjectCap", PROJECT, spend["capCents"])
        g.rpc("ai.closeTurn", opened["turnId"])


def test_counting_tokens_reserves_nothing_and_stops_at_the_cap(g: Guard) -> None:
    spend = g.rpc("projects.spend", PROJECT)
    turns = turns_for(g.kernel)
    gate = Gate()
    held = held_json(gate, {"input_tokens": 0, "output_tokens": 1000})
    g.fake.answer = lambda seen: JSONResponse({"input_tokens": 5}) if "count_tokens" in seen["path"] else held(seen)
    opened = g.open()
    answers: list[int] = []
    try:
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"] + 100)
        running = threading.Thread(
            target=lambda: answers.append(request(g.port, "POST", g.path(opened), messages_body(max_tokens=64_000), sdk_headers(opened["proxyToken"]))[0])
        )
        running.start()
        assert wait_for(lambda: len(g.fake.calls) == 1)
        # Below the cap with a message in flight: counting tokens costs nothing, so it goes.
        counted = request(g.port, "POST", g.path(opened, "v1/messages/count_tokens"), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert counted[0] == 200 and json.loads(counted[2]) == {"input_tokens": 5}
        assert gate.opened_in_time is None  # the message was still in flight
        gate.event.set()
        running.join(20)
        assert answers == [200] and turns.holds(PROJECT) == 0
        # At the cap nothing goes, as before.
        g.rpc("settings.setProjectCap", PROJECT, spend["spendCents"])
        status, _, body = request(g.port, "POST", g.path(opened, "v1/messages/count_tokens"), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 403 and json.loads(body)["error"]["message"].endswith("monthly cap, " + CAP_SENTENCE_END)
    finally:
        gate.event.set()
        g.rpc("settings.setProjectCap", PROJECT, spend["capCents"])
        g.rpc("ai.closeTurn", opened["turnId"])


def test_a_call_on_an_archived_project_is_refused(g: Guard) -> None:
    opened = g.open("cedar")
    g.kernel.project("cedar")["archived"] = True
    try:
        status, _, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 403 and "archived" in json.loads(body)["error"]["message"]
        assert g.fake.calls == []
    finally:
        g.kernel.project("cedar")["archived"] = False
        g.rpc("ai.closeTurn", opened["turnId"])


def test_a_wrong_missing_or_borrowed_token_is_refused(g: Guard) -> None:
    first, second = g.open(), g.open()
    cases = [
        {},
        {"x-api-key": "not-a-token"},
        {"x-api-key": second["proxyToken"]},  # another turn's token on this turn's address
        {"x-api-key": first["roleTokens"]["coordinator"]},  # a Role token is not the proxy token
        {"x-api-key": MADE_UP_KEY},  # the studio key itself opens nothing
        {"Authorization": "Basic abc"},
    ]
    for headers in cases:
        status, answer_headers, body = request(g.port, "POST", g.path(first), MESSAGES_BODY, {"content-type": "application/json", **headers})
        assert status == 401, headers
        assert json.loads(body)["error"] == {"type": "authentication_error", "message": "The Guard did not recognise this caller."}
        assert answer_headers["x-should-retry"] == "false"
    status, _, _ = request(g.port, "POST", "/anthropic/turn-nothere/v1/messages", MESSAGES_BODY, {"x-api-key": first["proxyToken"]})
    assert status == 401
    assert g.fake.calls == []
    g.rpc("ai.closeTurn", first["turnId"])
    g.rpc("ai.closeTurn", second["turnId"])


def test_a_closed_turn_is_refused(g: Guard) -> None:
    opened = g.open()
    g.rpc("ai.closeTurn", opened["turnId"])
    status, _, _ = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    assert status == 401 and g.fake.calls == []


def test_a_turn_ended_by_time_is_refused_and_its_role_tokens_end(g: Guard) -> None:
    now = [5000.0]
    before = g.kernel.runtime.get(RUNTIME_KEY)
    g.kernel.runtime[RUNTIME_KEY] = TurnRegistry(lambda: now[0], idle_s=60, lifetime_s=600)
    try:
        opened = g.open()
        assert request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))[0] == 200
        now[0] += 61
        status, _, _ = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 401
        assert len(g.fake.calls) == 1
        for token in opened["roleTokens"].values():
            assert registry_for(g.kernel).validate(token) is None
        # Its spend is written at the next open, and closing it answers what was written.
        g.open()
        assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 1}
    finally:
        g.kernel.runtime[RUNTIME_KEY] = before


def test_no_stored_key_answers_that_none_is_stored(g: Guard) -> None:
    opened = g.open()
    g.rpc("settings.removeKey", "key-anthropic")
    try:
        status, _, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 401
        assert json.loads(body)["error"]["message"] == "No studio key is stored. Add it in Settings."
        assert g.fake.calls == []
    finally:
        g.rpc("settings.storeKey", "key-anthropic", MADE_UP_KEY)
        g.rpc("ai.closeTurn", opened["turnId"])


def test_a_key_that_cannot_go_in_a_header_is_never_sent(g: Guard) -> None:
    opened = g.open()
    unusable = "made-up key with spaces " + secrets.token_hex(4)
    g.rpc("settings.storeKey", "key-anthropic", unusable)
    try:
        status, _, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 401
        assert json.loads(body)["error"]["message"] == "The studio key cannot be used as it is stored. Store it again in Settings."
        assert unusable.encode() not in body and g.fake.calls == []
    finally:
        g.rpc("settings.storeKey", "key-anthropic", MADE_UP_KEY)
        g.rpc("ai.closeTurn", opened["turnId"])


def test_events_are_cut_whole_whatever_the_line_ends_and_pieces() -> None:
    stream = b"event: a\r\ndata: {\"type\":\"ping\"}\r\n\r\nevent: b\ndata: 1\n\nevent: c\rdata: 2\r\rtail"
    splitter = anthropic_proxy.EventSplitter()
    events: list[bytes] = []
    for piece in chunked(stream, 3):
        events += splitter.feed(piece)
    assert events == [b"event: a\r\ndata: {\"type\":\"ping\"}\r\n\r\n", b"event: b\ndata: 1\n\n", b"event: c\rdata: 2\r\r"]
    assert splitter.rest() == b"tail"
    assert anthropic_proxy.event_data(events[0]) == {"type": "ping"}
    assert anthropic_proxy.event_data(b"event: x\ndata: NaN\n\n") is None
    assert b"".join(events) + b"tail" == stream


@pytest.mark.parametrize(
    "method, api",
    [("POST", "v1/messages/batches"), ("GET", "v1/messages/batches/x/results"), ("POST", "v1/files"), ("GET", "v1/messages"), ("POST", "v1/complete"), ("POST", "v1/models")],
)
def test_only_the_messages_api_is_passed_on(g: Guard, method: str, api: str) -> None:
    opened = g.open()
    status, _, body = request(g.port, method, g.path(opened, api), MESSAGES_BODY if method == "POST" else None, sdk_headers(opened["proxyToken"]))
    assert status == 404 and json.loads(body)["error"]["type"] == "not_found_error"
    assert g.fake.calls == []
    g.rpc("ai.closeTurn", opened["turnId"])


def test_anthropic_out_of_reach_answers_502_without_the_key(g: Guard) -> None:
    proxy = g.proxy()
    kept = proxy.upstream
    closed = ServerThread(Starlette())
    closed_url = closed.url
    closed.sock.close()  # nothing listens there any more
    proxy.upstream = closed_url
    opened = g.open()
    try:
        status, _, body = request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
        assert status == 502 and json.loads(body)["error"] == {"type": "api_error", "message": "The Guard could not reach Anthropic."}
        assert_no_key(body)
    finally:
        proxy.upstream = kept
        assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": 0}


def test_another_host_name_is_refused(g: Guard) -> None:
    opened = g.open()
    status, _, _ = request(g.port, "POST", g.path(opened), MESSAGES_BODY, {**sdk_headers(opened["proxyToken"]), "Host": "anthropic.example"})
    assert status == 403 and g.fake.calls == []
    g.rpc("ai.closeTurn", opened["turnId"])


# ---------------------------------------------------------------- calls still running when the turn closes
def test_what_a_call_spends_after_its_turn_closed_is_written(g: Guard) -> None:
    gate = Gate()
    events = stream_events()
    g.fake.answer = streamed(events, gate)
    opened = g.open()
    late_entry = "Conversation: a call that finished after its turn closed"
    with httpx2.Client(trust_env=False, timeout=15) as client:
        with client.stream("POST", f"http://127.0.0.1:{g.port}{g.path(opened)}", content=MESSAGES_BODY, headers=sdk_headers(opened["proxyToken"])) as response:
            received = b""
            chunks = response.iter_raw()
            while b"message_start" not in received or not received.endswith(b"\n\n"):
                received += next(chunks)
            start_cost = call_cost({"input": 1200, "cache_write": 3000, "cache_read": 50_000, "output": 1}, STREAM_MODEL)
            assert g.rpc("ai.closeTurn", opened["turnId"]) == {"costCents": whole_cents(start_cost)}
            spend = g.rpc("projects.spend", PROJECT)["spendCents"]
            gate.event.set()
            for chunk in chunks:
                received += chunk
    full_cost = call_cost({"input": 1200, "cache_write": 3000, "cache_read": 50_000, "output": 850}, STREAM_MODEL)
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        entries = [e for e in g.kernel.store.read_history(PROJECT) if e["summary"] == late_entry]
        if entries:
            break
        time.sleep(0.02)
    assert entries and entries[-1]["costCents"] == whole_cents(full_cost - start_cost)
    assert g.rpc("projects.spend", PROJECT)["spendCents"] == spend + whole_cents(full_cost - start_cost)


def test_a_stream_the_sdk_leaves_still_ends_its_call(g: Guard) -> None:
    gate = Gate()
    g.fake.answer = streamed(stream_events(), gate)
    opened = g.open()
    turn = turns_for(g.kernel).get(opened["turnId"])
    assert turn is not None
    with httpx2.Client(trust_env=False, timeout=15) as client:
        with client.stream("POST", f"http://127.0.0.1:{g.port}{g.path(opened)}", content=MESSAGES_BODY, headers=sdk_headers(opened["proxyToken"])) as response:
            next(response.iter_raw())
            assert turn.in_flight == 1
    gate.event.set()
    deadline = time.monotonic() + 10
    while turn.in_flight and time.monotonic() < deadline:
        time.sleep(0.02)
    assert turn.in_flight == 0
    g.rpc("ai.closeTurn", opened["turnId"])


# ---------------------------------------------------------------- the key in no log and no file
def test_the_key_is_in_no_log_line_and_no_file(g: Guard, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    for name in ("httpx2", "httpcore2", "sthyra_guard", "uvicorn"):
        caplog.set_level(logging.DEBUG, logger=name)
    opened = g.open()
    g.fake.answer = streamed(chunked(b"".join(stream_events()), 64))
    request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    g.fake.answer = lambda seen: JSONResponse({"type": "error", "error": {"type": "api_error", "message": seen["headers"]["x-api-key"]}}, status_code=500)
    request(g.port, "POST", g.path(opened), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    request(g.port, "POST", g.path(opened), MESSAGES_BODY, {"x-api-key": "wrong"})
    g.rpc("ai.closeTurn", opened["turnId"])
    assert any(r.name == "sthyra_guard.anthropic" for r in caplog.records)
    for record in caplog.records:
        text = record.getMessage() + repr(record.args) + (record.exc_text or "")
        assert MADE_UP_KEY not in text, record.name
        assert opened["proxyToken"] not in text, record.name
    g.kernel.persist()
    for path in g.kernel.config.data_dir.rglob("*"):
        if path.is_file():
            data = path.read_bytes()
            assert MADE_UP_KEY.encode() not in data, path
            assert opened["proxyToken"].encode() not in data, path


def test_the_log_line_names_the_part_of_the_api_the_status_and_the_time_only(g: Guard, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO, logger="sthyra_guard.anthropic")
    g.fake.answer = lambda seen: JSONResponse(message_json() if seen["path"] == "/v1/messages" else {"id": "claude-opus-5-5"})
    opened = g.open()
    request(g.port, "POST", g.path(opened) + "?beta=true", MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    request(g.port, "GET", g.path(opened, "v1/models/claude-opus-5-5"), None, sdk_headers(opened["proxyToken"]))
    request(g.port, "POST", g.path(opened, "v1/files"), MESSAGES_BODY, sdk_headers(opened["proxyToken"]))
    lines = [r.getMessage() for r in caplog.records if r.name == "sthyra_guard.anthropic"]
    assert lines[0].startswith("anthropic messages 200 ") and lines[0].endswith("ms")
    assert lines[1].startswith("anthropic models 200 ")
    assert lines[2].startswith("anthropic other 404 ")
    for line in lines:
        assert opened["turnId"] not in line and "beta" not in line and "claude-opus" not in line
    g.rpc("ai.closeTurn", opened["turnId"])


# ---------------------------------------------------------------- the test-only upstream
def _ctx(contract_dir: Path, mode: str, upstream: Any = None) -> ServerContext:
    options = {} if upstream is None else {"test_anthropic_upstream": upstream}
    return ServerContext(mode=mode, contract_dir=contract_dir, app_secret=APP_SECRET, options=options)  # type: ignore[arg-type]


def test_the_upstream_is_anthropic_unless_a_test_upstream_is_allowed(contract_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("STHYRA_ALLOW_TEST_UPSTREAM", raising=False)
    assert upstream_for(_ctx(contract_dir, "carrier")) == ANTHROPIC_UPSTREAM == "https://api.anthropic.com"
    assert upstream_for(_ctx(contract_dir, "stand-in")) == ANTHROPIC_UPSTREAM
    with pytest.raises(ValueError):
        upstream_for(_ctx(contract_dir, "stand-in", "http://127.0.0.1:9"))  # the environment does not allow it
    monkeypatch.setenv("STHYRA_ALLOW_TEST_UPSTREAM", "1")
    assert upstream_for(_ctx(contract_dir, "stand-in", "http://127.0.0.1:9/")) == "http://127.0.0.1:9"
    assert upstream_for(_ctx(contract_dir, "stand-in", "http://localhost:9")) == "http://localhost:9"
    assert upstream_for(_ctx(contract_dir, "stand-in", "http://[::1]:9")) == "http://[::1]:9"
    for refused in (
        "http://example.com:9",
        "https://api.anthropic.com",
        "http://10.0.0.1:9",
        "http://127.0.0.1:9/v1",
        "http://someone:pw@127.0.0.1:9",
        "http://127.0.0.1:9?x=1",
        "ftp://127.0.0.1:9",
        "http://127.0.0.1:99999",
        "127.0.0.1:9",
        5,
    ):
        with pytest.raises(ValueError):
            upstream_for(_ctx(contract_dir, "stand-in", refused))
    with pytest.raises(ValueError):
        upstream_for(_ctx(contract_dir, "carrier", "http://127.0.0.1:9"))  # never with the carrier
    monkeypatch.setenv("STHYRA_ALLOW_TEST_UPSTREAM", "yes")
    with pytest.raises(ValueError):
        upstream_for(_ctx(contract_dir, "stand-in", "http://127.0.0.1:9"))


def test_a_carrier_guard_sends_calls_to_anthropic(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
    app = create_app(ServerContext(mode="carrier", contract_dir=contract_dir, config=config, kernel=kernel, app_secret=APP_SECRET, mcp_secret=MCP_SECRET))
    route = next(r for r in app.router.routes if getattr(r, "name", None) == "anthropic")
    assert route.endpoint.__self__.upstream == "https://api.anthropic.com"  # type: ignore[attr-defined]
    assert route.methods == {"GET", "HEAD", "POST"}


def test_the_test_server_has_no_proxy(contract_dir: Path, tmp_path: Path) -> None:
    from sthyra_guard.server.test_routes import Worlds

    worlds = Worlds(contract_dir, root=tmp_path / "worlds", max_worlds=1)
    try:
        app = create_app(ServerContext(mode="test", contract_dir=contract_dir, worlds=worlds))
        assert not any(getattr(r, "name", None) == "anthropic" for r in app.router.routes)
    finally:
        worlds.close()


@pytest.mark.parametrize(
    "mode, address, allowed",
    [
        ("stand-in", "http://127.0.0.1:9", None),  # loopback, but the environment does not allow it
        ("stand-in", "http://10.0.0.1:9", "1"),  # allowed by the environment, but not on this machine
        ("carrier", "http://127.0.0.1:9", "1"),  # never with the carrier
    ],
)
def test_serve_refuses_a_test_upstream_it_may_not_use(tmp_path: Path, mode: str, address: str, allowed: str | None) -> None:
    env = {k: v for k, v in os.environ.items() if k != "STHYRA_ALLOW_TEST_UPSTREAM"}
    if allowed is not None:
        env["STHYRA_ALLOW_TEST_UPSTREAM"] = allowed
    command = [sys.executable, "-m", "sthyra_guard", "serve", "--data-dir", str(tmp_path / "data"), "--port", "0", "--mode", mode, "--test-anthropic-upstream", address]
    finished = subprocess.run(command, env=env, capture_output=True, text=True, timeout=60)
    assert finished.returncode == 2
    assert "The test upstream is accepted only in stand-in mode" in finished.stderr
    assert "GUARD READY" not in finished.stdout


def test_the_proxy_module_is_mounted_by_the_app() -> None:
    assert "anthropic_proxy" in __import__("sthyra_guard.server.app", fromlist=["MOUNTED"]).MOUNTED
    assert anthropic_proxy.PROXY_PATH == "/anthropic/{turn}/{path:path}"
