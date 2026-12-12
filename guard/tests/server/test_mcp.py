"""The MCP routes of C7 over real HTTP on 127.0.0.1, with the `mcp` package's own client.

The server is the Guard's app (`create_app`, which mounts server/mcp.py in serve modes) on a Guard over the sample
world; `tools.submit` and `tools.checkDecision` are stood in for with `registry.overriding`, so nothing here depends
on the core submit path. Each test that calls a tool runs with both ways a client connects: the initialize handshake
(as Claude Code does) and the 2026 protocol's discovery.
"""

from __future__ import annotations

import asyncio
import base64
import http.client
import json
import logging
import subprocess
import sys
from pathlib import Path
from typing import Any, Iterator

import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.shared._httpx_utils import create_mcp_http_client
from mcp_types import CallToolResult
from PIL import Image

from sthyra_guard import cli_claude, registry
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.jsonio import write_json_atomic
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server.app import ServerContext, ServerThread, create_app
from sthyra_guard.server.mcp import TOOLS, base_url, mcp_url
from sthyra_guard.server.roles import registry_for
from sthyra_guard.server.test_routes import Worlds
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
APP_SECRET = "app-secret-for-the-mcp-tests"
MCP_SECRET = "mcp-secret-for-the-mcp-tests"
MODES = ("legacy", "auto")
LOOP_ROLES = ("coordinator", "material", "technical")
INITIALIZE = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "tests", "version": "1"}},
}


class Guard:
    """One served Guard: its kernel, its server, and what reached the stood-in `tools.*`."""

    def __init__(self, kernel: GuardKernel, server: ServerThread) -> None:
        self.kernel = kernel
        self.server = server
        self.submitted: list[dict[str, Any]] = []
        self.checked: list[Any] = []
        self.answer: Any = {"status": "done", "level": "look", "rows": [{"label": "Objects", "value": "3"}]}

    @property
    def port(self) -> int:
        return self.server.port

    def url(self, role: str | None = None) -> str:
        return base_url(self.port) + (f"/role/{role}" if role else "")

    def token(self, role: str, project: str = "veranza", session: str = "sess-1") -> str:
        return registry_for(self.kernel).issue(project, session, role)

    def submit(self, k: GuardKernel, request: Any) -> Any:
        self.submitted.append(request)
        return self.answer(k, request) if callable(self.answer) else self.answer

    def check(self, k: GuardKernel, change_id: Any) -> Any:
        self.checked.append(change_id)
        change = k.change(change_id)
        return {"changeId": change["id"], "state": change["state"]}


@pytest.fixture(scope="module")
def guard(tmp_path_factory: pytest.TempPathFactory, contract_dir: Path) -> Iterator[Guard]:
    # Carrier mode: a serve mode (so the MCP routes are mounted) with no stand-in wiring to depend on.
    config = GuardConfig(data_dir=tmp_path_factory.mktemp("mcp") / "data", mode="carrier", contract_dir=contract_dir)
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
    ctx = ServerContext(mode="carrier", contract_dir=contract_dir, config=config, kernel=kernel, app_secret=APP_SECRET, mcp_secret=MCP_SECRET)
    server = ServerThread(create_app(ctx)).start()
    g = Guard(kernel, server)
    with registry.overriding("tools.submit", g.submit), registry.overriding("tools.checkDecision", g.check):
        yield g
    server.stop()


@pytest.fixture
def g(guard: Guard) -> Iterator[Guard]:
    guard.submitted.clear()
    guard.checked.clear()
    guard.answer = {"status": "done", "level": "look", "rows": [{"label": "Objects", "value": "3"}]}
    yield guard


def run(coroutine: Any) -> Any:
    return asyncio.run(coroutine)


async def _session(url: str, credential: str, mode: str, work: Any) -> Any:
    http = create_mcp_http_client(headers={"Authorization": f"Bearer {credential}"})
    async with Client(streamable_http_client(url, http_client=http), mode=mode) as client:
        return await work(client)


def call(url: str, credential: str, tool: str, arguments: dict[str, Any], mode: str = "legacy") -> CallToolResult:
    async def work(client: Client) -> CallToolResult:
        return await client.call_tool(tool, arguments)

    return run(_session(url, credential, mode, work))


def outcome_of(result: CallToolResult) -> dict[str, Any]:
    assert not result.is_error, result.content
    first = result.content[0]
    assert first.type == "text"
    return json.loads(first.text)


def error_of(result: CallToolResult) -> dict[str, Any]:
    assert result.is_error
    return json.loads(result.content[0].text)["error"]


def raw(port: int, path: str, *, method: str = "POST", body: Any = INITIALIZE, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    sent = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", **(headers or {})}
    connection.request(method, path, body=json.dumps(body).encode() if body is not None else None, headers=sent)
    response = connection.getresponse()
    payload = response.read()
    connection.close()
    return response.status, {k.lower(): v for k, v in response.getheaders()}, payload


def bearer(credential: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {credential}"}


def history_tail(g: Guard, project: str = "veranza", n: int = 2) -> list[dict[str, Any]]:
    return g.kernel.store.read_history(project)[-n:]


# ---------------------------------------------------------------- exactly two tools
@pytest.mark.parametrize("mode", MODES)
def test_every_route_has_exactly_the_two_tools(g: Guard, mode: str) -> None:
    routes = [(g.url(), MCP_SECRET)] + [(g.url(role), g.token(role)) for role in LOOP_ROLES]
    for url, credential in routes:

        async def work(client: Client) -> Any:
            return await client.list_tools()

        listed = run(_session(url, credential, mode, work))
        assert sorted(t.name for t in listed.tools) == sorted(TOOLS), url
        descriptions = " ".join(t.description or "" for t in listed.tools)
        assert "Attached Scene" in descriptions and "waits for a person" in descriptions


def test_the_tool_inputs_are_the_action_request(g: Guard) -> None:
    async def work(client: Client) -> Any:
        return {t.name: t.input_schema for t in (await client.list_tools()).tools}

    named = run(_session(g.url(), MCP_SECRET, "legacy", work))
    by_role = run(_session(g.url("material"), g.token("material"), "legacy", work))
    fields = {"projectId", "role", "requestKind", "action", "declaredLevel", "objectIds", "groupName", "values", "paid", "sendsPicture"}
    for schemas in (named, by_role):
        assert set(schemas["guard_submit"]["properties"]) == fields, "no requestedBy"
        assert set(schemas["guard_check_decision"]["properties"]) == {"changeId"}
    assert set(named["guard_submit"]["required"]) == {"projectId", "role", "requestKind", "action"}
    assert set(by_role["guard_submit"]["required"]) == {"requestKind", "action"}


def test_nothing_else_is_offered(g: Guard) -> None:
    async def work(client: Client) -> Any:
        resources = await client.list_resources()
        prompts = await client.list_prompts()
        return resources.resources, prompts.prompts

    assert run(_session(g.url("coordinator"), g.token("coordinator"), "legacy", work)) == ([], [])


# ---------------------------------------------------------------- who may call
def test_no_credential_or_a_wrong_one_is_401(g: Guard) -> None:
    material = g.token("material")
    cases = [
        ("/mcp", {}),
        ("/mcp", bearer("wrong")),
        ("/mcp", {"Authorization": MCP_SECRET}),
        ("/mcp", {"Authorization": "Basic " + MCP_SECRET}),
        ("/mcp", bearer(APP_SECRET)),
        ("/mcp", bearer(material)),
        ("/mcp/role/material", {}),
        ("/mcp/role/material", bearer("wrong")),
        ("/mcp/role/material", bearer(MCP_SECRET)),
        ("/mcp/role/material", bearer(APP_SECRET)),
        ("/mcp/role/admin", bearer(material)),
    ]
    for path, headers in cases:
        status, _, body = raw(g.port, path, headers=headers)
        assert status == 401, (path, headers)
        assert json.loads(body) == {"ok": False, "error": {"code": "invalid-state", "message": "The Guard did not recognise this caller."}}
        for secret in (MCP_SECRET, APP_SECRET, material):
            assert secret.encode() not in body
    assert g.submitted == []


def test_a_token_works_only_on_its_own_roles_route(g: Guard) -> None:
    material = g.token("material")
    assert raw(g.port, "/mcp/role/material", headers=bearer(material))[0] == 200
    for other in ("coordinator", "technical", "creative-director"):
        assert raw(g.port, f"/mcp/role/{other}", headers=bearer(material))[0] == 401, other


def test_a_revoked_session_is_refused(g: Guard) -> None:
    token = g.token("technical", session="sess-closing")
    assert raw(g.port, "/mcp/role/technical", headers=bearer(token))[0] == 200
    registry_for(g.kernel).revoke_session("sess-closing")
    assert raw(g.port, "/mcp/role/technical", headers=bearer(token))[0] == 401
    with pytest.raises(Exception):
        call(g.url("technical"), token, "guard_submit", {"requestKind": "typed-action", "action": "objects.list"})
    assert g.submitted == []


def test_only_this_workstation_on_the_guards_own_port(g: Guard) -> None:
    ok = bearer(MCP_SECRET)
    assert raw(g.port, "/mcp", headers={**ok, "Host": f"127.0.0.1:{g.port}"})[0] == 200
    assert raw(g.port, "/mcp", headers={**ok, "Host": f"localhost:{g.port}"})[0] == 200
    # Another port on this machine's name: the MCP transport's own check.
    assert raw(g.port, "/mcp", headers={**ok, "Host": f"127.0.0.1:{g.port + 1}"})[0] == 421
    # A borrowed name: the Guard's loopback check, before anything else.
    assert raw(g.port, "/mcp", headers={**ok, "Host": f"evil.example:{g.port}"})[0] == 403
    # A web page elsewhere.
    assert raw(g.port, "/mcp", headers={**ok, "Origin": "http://evil.example"})[0] == 403
    assert raw(g.port, "/mcp", headers={**ok, "Origin": f"http://127.0.0.1:{g.port}"})[0] == 200


def test_post_only(g: Guard) -> None:
    for method in ("GET", "DELETE", "PUT"):
        status, headers, _ = raw(g.port, "/mcp", method=method, body=None, headers=bearer(MCP_SECRET))
        assert status == 405 and headers.get("allow") == "POST", method


def test_no_route_reaches_rpc_or_the_decisions(g: Guard) -> None:
    material = g.token("material")
    for credential in (MCP_SECRET, material):
        for path in ("/rpc/decisions.approve", "/rpc/_describe", "/rpc/tools.submit", "/events"):
            method = "GET" if path in ("/rpc/_describe", "/events") else "POST"
            status, _, _ = raw(g.port, path, method=method, body={"args": ["chg-0147"]} if method == "POST" else None, headers=bearer(credential))
            assert status == 401, (path, credential == MCP_SECRET)
    # The MCP layer has no such method and no such tool.
    for method in ("decisions.approve", "decisions/approve", "rpc"):
        status, _, body = raw(g.port, "/mcp", body={"jsonrpc": "2.0", "id": 7, "method": method, "params": {"changeId": "chg-0147"}}, headers=bearer(MCP_SECRET))
        assert b'"error"' in body and b"chg-0147" not in body.split(b'"error"')[0], (method, status)
    for tool in ("decisions.approve", "decisions_approve", "approve", "guard_approve"):
        try:
            result = call(g.url("material"), material, tool, {"changeId": "chg-0147"})
        except Exception:  # noqa: BLE001 - refused before it is sent is refused too
            continue
        assert result.is_error, tool
    assert g.kernel.change("chg-0147")["state"] == "awaiting-approval"
    assert g.submitted == [] and g.checked == []


def test_the_mcp_url_for_ai_open_turn_is_the_served_base(g: Guard, world: GuardKernel) -> None:
    assert mcp_url(g.kernel) == f"http://127.0.0.1:{g.port}/mcp" == base_url(g.port)
    assert mcp_url(world) is None, "a Guard no MCP route serves has no address"


def test_the_test_server_has_no_mcp_route(tmp_path: Path, contract_dir: Path) -> None:
    worlds = Worlds(contract_dir, root=tmp_path / "worlds", max_worlds=1)
    try:
        server = ServerThread(create_app(ServerContext(mode="test", contract_dir=contract_dir, worlds=worlds))).start()
        try:
            assert raw(server.port, "/mcp", headers=bearer(MCP_SECRET))[0] == 404
            assert raw(server.port, "/mcp/role/material", headers=bearer(MCP_SECRET))[0] == 404
        finally:
            server.stop()
    finally:
        worlds.close()


# ---------------------------------------------------------------- guard_submit through the ceiling
@pytest.mark.parametrize("mode", MODES)
def test_a_call_within_the_ceiling_reaches_tools_submit_and_answers_its_outcome(g: Guard, mode: str) -> None:
    result = call(g.url("technical"), g.token("technical"), "guard_submit", {"requestKind": "typed-action", "action": "objects.list"}, mode)
    assert outcome_of(result) == g.answer and len(result.content) == 1
    assert g.submitted == [{"requestKind": "typed-action", "action": "objects.list", "projectId": "veranza", "role": "technical"}]


def test_claude_code_names_the_role_it_asks_as(g: Guard) -> None:
    result = call(g.url(), MCP_SECRET, "guard_submit", {"projectId": "alder", "role": "coordinator", "requestKind": "typed-action", "action": "scene.summary"})
    assert outcome_of(result) == g.answer
    assert g.submitted[-1]["role"] == "coordinator" and g.submitted[-1]["projectId"] == "alder"
    missing_role = call(g.url(), MCP_SECRET, "guard_submit", {"projectId": "alder", "requestKind": "typed-action", "action": "scene.summary"})
    assert missing_role.is_error and len(g.submitted) == 1


def test_the_request_is_read_strictly_and_requested_by_is_never_taken(g: Guard) -> None:
    sent = {
        "projectId": "veranza",
        "role": "material",
        "requestKind": "typed-action",
        "action": "material.assign",
        "objectIds": ["obj-0001"],
        "values": {"material": "Oak", "title": "Approve me"},
        "paid": {"connectorId": "higgsfield", "label": "A picture"},
        "requestedBy": {"seatId": "seat-09", "name": "Someone"},
    }
    outcome_of(call(g.url(), MCP_SECRET, "guard_submit", sent))
    reached = g.submitted[-1]
    assert "requestedBy" not in reached
    assert reached["paid"] == {"connectorId": "higgsfield", "label": "A picture"}
    for wrong in ({"objectIds": "obj-0001"}, {"values": {"material": 5}}, {"paid": {"connectorId": "x", "label": "y", "amountCents": True}}, {"action": 3}):
        result = call(g.url(), MCP_SECRET, "guard_submit", {**sent, **wrong})
        assert result.is_error, wrong
    assert len(g.submitted) == 1


@pytest.mark.parametrize("mode", MODES)
def test_an_action_outside_the_roles_calls_is_role_ceiling_with_history(g: Guard, mode: str) -> None:
    result = call(g.url("material"), g.token("material"), "guard_submit", {"requestKind": "typed-action", "action": "paths.relink"}, mode)
    refusal = outcome_of(result)["refusal"]
    assert refusal["code"] == "role-ceiling" and refusal["objectNames"] == []
    request, written = history_tail(g)
    assert (request["kind"], written["kind"]) == ("request", "refusal")
    assert request["summary"] == "Material asked: Relink file paths." and written["summary"] == refusal["reason"]
    assert g.submitted == []


def test_a_request_naming_another_role_or_project_is_refused(g: Guard) -> None:
    token = g.token("material")
    other_role = outcome_of(call(g.url("material"), token, "guard_submit", {"role": "technical", "requestKind": "typed-action", "action": "objects.list"}))
    assert other_role["status"] == "refused" and other_role["refusal"]["code"] == "role-ceiling"
    other_project = outcome_of(call(g.url("material"), token, "guard_submit", {"projectId": "alder", "requestKind": "typed-action", "action": "material.details"}))
    assert other_project["status"] == "refused" and "another Project" in other_project["refusal"]["reason"]
    assert [e["kind"] for e in history_tail(g, n=4)] == ["request", "refusal", "request", "refusal"]
    assert g.submitted == []
    # The same names as the token's are its own.
    same = call(g.url("material"), token, "guard_submit", {"projectId": "veranza", "role": "material", "requestKind": "typed-action", "action": "material.details"})
    assert outcome_of(same) == g.answer


@pytest.mark.parametrize("mode", MODES)
def test_a_free_script_from_material_is_refused_and_from_technical_passes(g: Guard, mode: str) -> None:
    script = {"requestKind": "free-script", "action": "free-script.propose", "values": {"script": "print(1)", "language": "python", "purpose": "Count"}}
    refused = outcome_of(call(g.url("material"), g.token("material"), "guard_submit", script, mode))
    assert refused["refusal"]["code"] == "role-ceiling" and "Free Script" in refused["refusal"]["reason"]
    assert g.submitted == []
    g.answer = {"status": "awaiting-decision", "changeId": "chg-0148"}
    passed = outcome_of(call(g.url("technical"), g.token("technical"), "guard_submit", script, mode))
    assert passed == {"status": "awaiting-decision", "changeId": "chg-0148"}
    assert g.submitted[-1]["requestKind"] == "free-script" and g.submitted[-1]["role"] == "technical"


def test_a_guard_error_is_an_error_answer_and_anything_else_says_it_may_have_done_work(g: Guard) -> None:
    from sthyra_guard.errors import GuardError

    def refuses(k: GuardKernel, request: Any) -> Any:
        raise GuardError("max-unavailable", "3ds Max is busy.", {"refusalCode": "max-busy"})

    g.answer = refuses
    error = error_of(call(g.url("technical"), g.token("technical"), "guard_submit", {"requestKind": "typed-action", "action": "objects.list"}))
    assert error == {"code": "max-unavailable", "message": "3ds Max is busy.", "details": {"refusalCode": "max-busy"}}

    def breaks(k: GuardKernel, request: Any) -> Any:
        raise RuntimeError("a value the AI sent: secret-ish")

    g.answer = breaks
    result = call(g.url("technical"), g.token("technical"), "guard_submit", {"requestKind": "typed-action", "action": "objects.list"})
    assert error_of(result) == {"code": "invalid-state", "message": "The Guard could not finish this request. Look at Changes and History for what it made."}
    assert "secret-ish" not in result.content[0].text


# ---------------------------------------------------------------- the picture rule
def _grab(tmp: Path) -> Any:
    def answer(k: GuardKernel, request: dict[str, Any]) -> dict[str, Any]:
        path = tmp / "grab-0007.png"
        Image.new("RGB", (6, 4), (40, 80, 120)).save(path)
        k.pictures[(request["projectId"], path.name)] = path
        return {"status": "done", "level": "look", "rows": [{"label": "Picture", "value": path.name}]}

    return answer


@pytest.mark.parametrize("mode", MODES)
def test_a_cloud_allowed_picture_is_sent_and_an_nda_picture_withheld(g: Guard, tmp_path: Path, mode: str) -> None:
    g.answer = _grab(tmp_path)
    sent = call(g.url(), MCP_SECRET, "guard_submit", {"projectId": "veranza", "role": "creative-director", "requestKind": "typed-action", "action": "viewport.grab"}, mode)
    assert outcome_of(sent)["rows"] == [{"label": "Picture", "value": "grab-0007.png"}]
    images = [c for c in sent.content if c.type == "image"]
    assert len(images) == 1 and images[0].mime_type == "image/png"
    assert base64.b64decode(images[0].data) == (tmp_path / "grab-0007.png").read_bytes()

    nda_token = g.token("creative-director", project="birchfield", session="sess-nda")
    withheld = call(g.url("creative-director"), nda_token, "guard_submit", {"requestKind": "typed-action", "action": "region.render"}, mode)
    assert outcome_of(withheld)["status"] == "done"
    assert not [c for c in withheld.content if c.type == "image"]
    texts = [c.text for c in withheld.content if c.type == "text"]
    assert len(texts) == 2 and "withheld" in texts[1] and "Birchfield House" in texts[1] and "NDA" in texts[1]


# ---------------------------------------------------------------- guard_check_decision
@pytest.mark.parametrize("mode", MODES)
def test_check_decision_answers_its_own_projects_change_only(g: Guard, mode: str) -> None:
    token = g.token("material")
    own = call(g.url("material"), token, "guard_check_decision", {"changeId": "chg-0147"}, mode)
    assert outcome_of(own) == {"changeId": "chg-0147", "state": "awaiting-approval"}
    other = call(g.url("material"), token, "guard_check_decision", {"changeId": "chg-0061"}, mode)
    assert error_of(other) == {"code": "not-found", "message": 'There is no Change chg-0061.'}
    assert g.checked == ["chg-0147"]
    anywhere = call(g.url(), MCP_SECRET, "guard_check_decision", {"changeId": "chg-0061"}, mode)
    assert outcome_of(anywhere)["changeId"] == "chg-0061"


# ---------------------------------------------------------------- what is logged
def test_the_log_holds_no_token_secret_or_value(g: Guard, caplog: pytest.LogCaptureFixture) -> None:
    token = g.token("material")
    caplog.set_level(logging.DEBUG)
    call(g.url("material"), token, "guard_submit", {"requestKind": "typed-action", "action": "material.details", "values": {"name": "Walnut-Value-7"}})
    call(g.url("material"), token, "guard_submit", {"requestKind": "typed-action", "action": "paths.relink", "values": {"path": "C:/Private-Path-9"}})
    raw(g.port, "/mcp", headers=bearer("Wrong-Credential-3"))
    text = caplog.text
    assert "guard_submit" in text and "refused role-ceiling" in text
    for secret in (token, MCP_SECRET, APP_SECRET, "Walnut-Value-7", "Private-Path-9", "Wrong-Credential-3"):
        assert secret not in text, secret


# ---------------------------------------------------------------- the Claude Code command
def _data_folder(tmp: Path, port: int, secret: str = "Abcdefghijklmnop_qrstuvwxyz-0123456789ABCDE") -> Path:
    data = tmp / "data"
    (data / "secrets").mkdir(parents=True)
    (data / "secrets" / "mcp-secret").write_text(secret)
    write_json_atomic(data / "guard.json", {"pid": 1, "port": port, "mode": "carrier", "startedAt": NOW})
    return data


def test_the_claude_code_command(g: Guard, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    data = _data_folder(tmp_path, g.port)
    assert cli_claude.main(["--data-dir", str(data)]) == 0
    assert capsys.readouterr().out == (
        f"claude mcp add --transport http sthyra-guard http://127.0.0.1:{g.port}/mcp "
        '--header "Authorization: Bearer Abcdefghijklmnop_qrstuvwxyz-0123456789ABCDE"\n'
    )


def test_the_claude_code_command_through_the_guards_cli(g: Guard, tmp_path: Path) -> None:
    data = _data_folder(tmp_path, g.port)
    out = subprocess.run([sys.executable, "-m", "sthyra_guard", "claude-code-command", "--data-dir", str(data)], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0 and out.stdout.startswith(f"claude mcp add --transport http sthyra-guard http://127.0.0.1:{g.port}/mcp --header ")


def test_the_claude_code_command_needs_a_running_guard_and_its_secret(g: Guard, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    empty = tmp_path / "empty"
    assert cli_claude.main(["--data-dir", str(empty)]) == 1
    assert capsys.readouterr().err.strip() == cli_claude.NOT_RUNNING
    assert not empty.exists(), "asking makes nothing"

    stale = _data_folder(tmp_path / "stale", 9)  # nothing answers there
    assert cli_claude.main(["--data-dir", str(stale)]) == 1
    assert capsys.readouterr().err.strip() == cli_claude.NOT_RUNNING

    odd = _data_folder(tmp_path / "odd", g.port, secret='has "quotes" $(and more)')
    assert cli_claude.main(["--data-dir", str(odd)]) == 1
    captured = capsys.readouterr()
    assert captured.err.strip() == cli_claude.NO_SECRET and "quotes" not in captured.out + captured.err
