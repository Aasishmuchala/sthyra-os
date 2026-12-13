"""Ring 1 end to end: the Guard `serve` runs, on a real server on 127.0.0.1 (port 0) in stand-in mode.

The AI reaches the Guard only through the `mcp` package's own client, on the loop's Role routes (tokens from
`ai.openTurn`) and on Claude Code's route (the MCP secret, naming a Role). The person reaches it only through `/rpc`
with the app secret. One walk covers a Look, an Add, a material assigned, approved, kept and reversed later from its
Change Record, a Locked Set refusal, an NDA refusal of a picture step, the cap reached, a Role ceiling refusal, a write
that fails halfway leaving the scene whole, and a restart that finds the Change, its record and History on disk.

Beside the walk: what `--mode` wires (the stand-in or the carrier), and that a `serve` process mounts MCP, the
Anthropic proxy and the approval page.
"""

from __future__ import annotations

import asyncio
import http.client
import json
import os
import re
import signal
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, Iterator

import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.shared._httpx_utils import create_mcp_http_client
from mcp_types import CallToolResult

from sthyra_guard import registry
from sthyra_guard.__main__ import open_served_guard
from sthyra_guard.config import GuardConfig
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.library.catalog_world import CATALOG, WorkstationCatalog
from sthyra_guard.maxlink.carrier import CarrierMaxLink
from sthyra_guard.secrets import ensure_secret
from sthyra_guard.server.app import ServerContext, ServerThread, create_app
from sthyra_guard.world.scene_wiring import StandInLink

PROJECT = "veranza"
NDA_PROJECT = "birchfield"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
LOCKED = "obj-vz-0007"  # Podium_Wall_East, in Trifecta Veranza's Locked Set
CRANE = "obj-vz-5120"
READY = re.compile(r"^GUARD READY port=(\d+) mode=stand-in$")


# ---------------------------------------------------------------- one served Guard
class Served:
    """The Guard `serve` would run on this data folder, on a server of its own in this process."""

    def __init__(self, data_dir: Path, contract_dir: Path) -> None:
        self.config = GuardConfig(data_dir=data_dir, mode="stand-in", contract_dir=contract_dir)
        self.config.data_dir.mkdir(parents=True, exist_ok=True)
        self.app_secret = ensure_secret(self.config.app_secret_path)
        self.mcp_secret = ensure_secret(self.config.mcp_secret_path)
        self.config.put_max_on_path()
        registry.load_handlers(self.config.contract_dir)
        registry.check(self.config.mode, self.config.contract_dir)
        self.kernel, self._close = open_served_guard(self.config)
        ctx = ServerContext(
            mode=self.config.mode,
            contract_dir=self.config.contract_dir,
            config=self.config,
            kernel=self.kernel,
            app_secret=self.app_secret,
            mcp_secret=self.mcp_secret,
        )
        self.app = create_app(ctx)
        self.server = ServerThread(self.app).start()

    @property
    def port(self) -> int:
        return self.server.port

    def stop(self) -> None:
        self.server.stop()
        self._close()

    # ----- the person: /rpc with the app secret
    def rpc(self, name: str, *args: Any) -> tuple[int, dict[str, Any]]:
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        body = json.dumps({"args": list(args)}).encode()
        connection.request("POST", f"/rpc/{name}", body=body, headers={"Authorization": f"Bearer {self.app_secret}", "Content-Type": "application/json"})
        response = connection.getresponse()
        payload = json.loads(response.read() or b"{}")
        connection.close()
        return response.status, payload

    def value(self, name: str, *args: Any) -> Any:
        status, payload = self.rpc(name, *args)
        assert status == 200 and payload["ok"], (name, status, payload)
        return payload.get("value")

    def refused(self, name: str, *args: Any) -> dict[str, Any]:
        status, payload = self.rpc(name, *args)
        assert status >= 400 and not payload["ok"], (name, status, payload)
        return payload["error"]

    # ----- the AI: the MCP client only
    def tool(self, url: str, credential: str, tool: str, arguments: dict[str, Any]) -> CallToolResult:
        async def work() -> CallToolResult:
            http = create_mcp_http_client(headers={"Authorization": f"Bearer {credential}"})
            async with Client(streamable_http_client(url, http_client=http), mode="legacy") as client:
                return await client.call_tool(tool, arguments)

        return asyncio.run(work())

    def mcp_status(self, credential: str, path: str) -> int:
        """The answer to an MCP initialize on `path` with this credential, read as plain HTTP."""
        initialize = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "walk", "version": "1"}},
        }
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Authorization": f"Bearer {credential}", "Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        connection.request("POST", path, body=json.dumps(initialize).encode(), headers=headers)
        response = connection.getresponse()
        response.read()
        connection.close()
        return response.status

    def submit(self, url: str, credential: str, request: dict[str, Any]) -> dict[str, Any]:
        result = self.tool(url, credential, "guard_submit", request)
        assert not result.is_error, result.content
        return json.loads(result.content[0].text)


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    return tmp_path / "data"


@pytest.fixture
def served(data_dir: Path, contract_dir: Path) -> Iterator[Served]:
    guard = Served(data_dir, contract_dir)
    try:
        yield guard
    finally:
        guard.stop()


def scene(served: Served) -> Any:
    link = served.kernel.max_link
    assert isinstance(link, StandInLink)
    return link.standin.scene(link.standin_id("mw-01"))


def materials(served: Served, ids: list[str]) -> list[str]:
    rows = {r["objectId"]: r for r in served.value("scene.objects", PROJECT, {"text": "Facade_Cladding_West", "limit": 200})["rows"]}
    return [rows[i]["material"] for i in ids]


def entries_for(history: list[dict[str, Any]], change_id: str) -> list[str]:
    return [e["kind"] for e in history if e.get("changeId") == change_id]


# ---------------------------------------------------------------- the walk
def test_ring_one_end_to_end(served: Served, data_dir: Path, contract_dir: Path) -> None:
    turn = served.value("ai.openTurn", PROJECT)
    tokens = turn["roleTokens"]
    assert set(tokens) == {"coordinator", "material", "technical"}
    assert turn["mcpUrl"] == f"http://127.0.0.1:{served.port}/mcp"
    coordinator = (f"{turn['mcpUrl']}/role/coordinator", tokens["coordinator"])
    material = (f"{turn['mcpUrl']}/role/material", tokens["material"])
    claude_code = (turn["mcpUrl"], served.mcp_secret)

    # A Look: answered at once, nothing waits for a person.
    look = served.submit(*coordinator, {"requestKind": "typed-action", "action": "selection.read"})
    assert look["status"] == "done" and look["level"] == "look"
    assert [r["label"] for r in look["rows"]] == ["Facade_Cladding_West_T1", "Facade_Cladding_West_T2", "Facade_Cladding_West_Return"]

    # An Add: made in 3ds Max (the stand-in) at once, inside one undo group.
    add = served.submit(*material, {"requestKind": "typed-action", "action": "material.create", "values": {"name": "Walk_Oak"}})
    assert add == {"status": "done", "level": "add", "rows": [{"label": "Created", "value": "Walk_Oak"}]}
    assert scene(served).material_details("Walk_Oak")["name"] == "Walk_Oak"

    # A material assigned: the Change waits for a person; the AI can only ask how it stands.
    seeded = materials(served, WALL)
    asked = served.submit(*material, {"requestKind": "typed-action", "action": "material.assign", "objectIds": WALL, "values": {"material": "Walk_Oak"}})
    assert asked["status"] == "awaiting-decision"
    change_id = asked["changeId"]
    checked = served.tool(*material, "guard_check_decision", {"changeId": change_id})
    assert json.loads(checked.content[0].text)["state"] == "awaiting-approval"
    assert materials(served, WALL) == seeded, "nothing is written before a person approves"

    # The person approves, keeps, and later reverses it from its Change Record.
    assert served.value("decisions.approve", change_id)["state"] == "awaiting-verdict"
    assert materials(served, WALL) == ["Walk_Oak"] * 3
    assert served.value("decisions.keep", change_id)["state"] == "kept"
    record = served.value("changes.record", change_id)
    assert record["changeId"] == change_id and record["reversal"] == "from-record"
    assert [(i["objectId"], i["before"], i["after"]) for i in record["items"]] == [(i, b, "Walk_Oak") for i, b in zip(WALL, seeded)]
    reversed_change = served.value("decisions.reverse", change_id)
    assert (reversed_change["state"], reversed_change["reversedVia"]) == ("reversed", "change-record")
    assert materials(served, WALL) == seeded
    checked = served.tool(*material, "guard_check_decision", {"changeId": change_id})
    assert json.loads(checked.content[0].text)["state"] == "reversed"

    # A Locked Set refusal: a locked object is never moved, and History says so.
    position = scene(served)._objects[LOCKED].props["Position"]
    locked = served.submit(
        *claude_code,
        {"projectId": PROJECT, "role": "modelling", "requestKind": "typed-action", "action": "object.transform", "objectIds": [LOCKED], "values": {"position": "0, 0, 10"}},
    )
    assert locked["status"] == "refused" and locked["refusal"]["code"] == "locked-set"
    assert locked["refusal"]["objectNames"] == ["Podium_Wall_East"]
    assert scene(served)._objects[LOCKED].props["Position"] == position

    # An NDA refusal of a picture step: nothing leaves the studio for an NDA Project.
    nda = served.submit(
        *claude_code,
        {"projectId": NDA_PROJECT, "role": "visualisation", "requestKind": "typed-action", "action": "picture.generate", "paid": {"connectorId": "higgsfield", "amountCents": 40, "label": "One picture"}},
    )
    assert nda["status"] == "refused" and nda["refusal"]["code"] == "nda"
    assert "Birchfield House is an NDA Project" in nda["refusal"]["reason"]

    # The cap reached: the person sets the cap to what is spent; a paid step is refused and no headroom is offered.
    spent = served.value("projects.get", PROJECT)["spendCents"]
    assert served.value("projects.update", PROJECT, {"capCents": spent})["capCents"] == spent
    capped = served.submit(
        *claude_code,
        {"projectId": PROJECT, "role": "visualisation", "requestKind": "typed-action", "action": "picture.generate", "paid": {"connectorId": "higgsfield", "amountCents": 40, "label": "One picture"}},
    )
    assert capped["status"] == "refused" and capped["refusal"]["code"] == "cap-exceeded"
    assert served.value("ai.closeTurn", turn["turnId"])["costCents"] == 0
    # The closed turn's Role tokens are revoked; the next turn has no headroom.
    assert served.mcp_status(material[1], "/mcp/role/material") == 401
    turn = served.value("ai.openTurn", PROJECT)
    assert turn["headroomCents"] == 0
    tokens = turn["roleTokens"]
    coordinator = (f"{turn['mcpUrl']}/role/coordinator", tokens["coordinator"])
    material = (f"{turn['mcpUrl']}/role/material", tokens["material"])

    # A Role ceiling refusal: the Coordinator's token cannot assign a material, and History records it.
    ceiling = served.submit(*coordinator, {"requestKind": "typed-action", "action": "material.assign", "objectIds": WALL, "values": {"material": "Walk_Oak"}})
    assert ceiling["status"] == "refused" and ceiling["refusal"]["code"] == "role-ceiling"
    history = served.value("history.list", PROJECT)
    assert [e["kind"] for e in history[:2]] == ["refusal", "request"] and history[0]["role"] == "coordinator"

    # A write that fails halfway: one object written, then 3ds Max fails; the undo group leaves the scene whole.
    again = served.submit(*material, {"requestKind": "typed-action", "action": "material.assign", "objectIds": WALL, "values": {"material": "Walk_Oak"}})
    assert again["status"] == "awaiting-decision"
    failing_id = again["changeId"]
    prints = scene(served).fingerprints(None)
    link = served.kernel.max_link
    assert isinstance(link, StandInLink)
    link.standin.fail_next("material.assign", 1)
    failed = served.refused("decisions.approve", failing_id)
    assert failed["code"] == "max-unavailable" and "failed in 3ds Max and was cancelled. Nothing changed." in failed["message"]
    assert scene(served).fingerprints(None) == prints
    assert materials(served, WALL) == seeded
    assert served.value("changes.get", failing_id)["state"] == "awaiting-approval"

    history_before = served.value("history.list", PROJECT)
    assert entries_for(history_before, change_id)[:3] == ["reversed", "kept", "change-record"]

    # Restart the Guard: the Change, its Change Record and History are read back from disk.
    served.stop()
    project_folder = next(p.parents[3] for p in data_dir.rglob(f".sthyra/changes/{change_id}/change.json"))
    on_disk = project_folder / ".sthyra" / "changes" / change_id
    assert json.loads((on_disk / "change.json").read_text())["state"] == "reversed"
    assert json.loads((on_disk / "record.json").read_text())["id"] == record["id"]
    lines = [json.loads(line) for f in (project_folder / ".sthyra" / "history").glob("*.jsonl") for line in f.read_text().splitlines()]
    assert {"approval", "change-record", "kept", "reversed"} <= {e["kind"] for e in lines if e.get("changeId") == change_id}

    restarted = Served(data_dir, contract_dir)
    try:
        assert restarted.value("changes.get", change_id)["state"] == "reversed"
        assert restarted.value("changes.record", change_id) == record
        assert restarted.value("changes.get", failing_id)["state"] == "awaiting-approval"
        assert restarted.value("history.list", PROJECT) == history_before
        assert materials(restarted, WALL) == seeded
        assert restarted.value("projects.get", PROJECT)["capCents"] == spent
    finally:
        restarted.stop()
        # The fixture stops the first Guard again; stopping twice does nothing more.
        served.stop = lambda: None  # type: ignore[method-assign]


# ---------------------------------------------------------------- what --mode wires
def test_stand_in_mode_wires_the_stand_in(data_dir: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=data_dir, mode="stand-in", contract_dir=contract_dir)
    config.put_max_on_path()
    kernel, close = open_served_guard(config)
    try:
        assert isinstance(kernel.max_link, StandInLink)
        assert kernel.runtime.get("stand-in") is not None
        assert [i["id"] for i in kernel.max_link.instances()][:1] == ["mw-01"]
    finally:
        close()


def test_carrier_mode_wires_the_carrier_and_closes_it(data_dir: Path, contract_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    config = GuardConfig(data_dir=data_dir, mode="carrier", contract_dir=contract_dir)
    closed: list[str] = []
    real_close = CarrierMaxLink.close

    def close_link(self: CarrierMaxLink) -> None:
        closed.append("link")
        real_close(self)

    monkeypatch.setattr(CarrierMaxLink, "close", close_link)
    kernel, close = open_served_guard(config)
    assert isinstance(kernel.max_link, CarrierMaxLink)
    assert kernel.runtime.get("stand-in") is None
    catalog = kernel.runtime.get(CATALOG)
    assert isinstance(catalog, WorkstationCatalog)
    # Off Windows the carrier is not there: no Max window is found, and nothing is sent anywhere.
    assert kernel.max_link.instances() == []
    catalog.index.folders()  # the index is opened
    close()
    assert closed == ["link"]
    with pytest.raises(Exception):
        catalog.index.db.query("SELECT 1")


def test_the_kernel_answers_through_the_stand_in_after_a_restart(data_dir: Path, contract_dir: Path) -> None:
    first = Served(data_dir, contract_dir)
    try:
        assert first.value("max.status", PROJECT)["connection"] == "connected"
    finally:
        first.stop()
    second = Served(data_dir, contract_dir)
    try:
        assert second.value("max.status", PROJECT)["connection"] == "connected"
        assert isinstance(second.kernel, GuardKernel) and isinstance(second.kernel.max_link, StandInLink)
    finally:
        second.stop()


# ---------------------------------------------------------------- what a `serve` process mounts
def _start(*args: str) -> subprocess.Popen[str]:
    return subprocess.Popen(
        [sys.executable, "-m", "sthyra_guard", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env={**os.environ, "PYTHONUNBUFFERED": "1"},
    )


def _first_line(process: subprocess.Popen[str], seconds: float = 60) -> str:
    box: list[str] = []
    reader = threading.Thread(target=lambda: box.append(process.stdout.readline()))  # type: ignore[union-attr]
    reader.start()
    reader.join(seconds)
    if not box:
        process.kill()
        raise AssertionError("no READY line: " + (process.stderr.read() if process.stderr else ""))
    return box[0].rstrip("\n")


def _status(port: int, method: str, path: str) -> int:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    connection.request(method, path, body=b"{}" if method == "POST" else None, headers={"Content-Type": "application/json"})
    response = connection.getresponse()
    response.read()
    connection.close()
    return response.status


def approval_page_path() -> str | None:
    """Where the approval page answers (server/approval_page.py, `PREFIX`), once that module exists."""
    try:
        from sthyra_guard.server import approval_page
    except ModuleNotFoundError:
        return None
    return f"{approval_page.PREFIX}/"


def test_serve_mounts_mcp_the_proxy_and_the_approval_page(tmp_path: Path) -> None:
    process = _start("serve", "--data-dir", str(tmp_path / "data"), "--port", "0", "--mode", "stand-in")
    try:
        match = READY.match(_first_line(process))
        assert match, "the READY line names stand-in mode"
        port = int(match.group(1))
        # Mounted routes refuse a caller without credentials; a route that is not there would answer 404.
        assert _status(port, "POST", "/mcp") == 401
        assert _status(port, "POST", "/mcp/role/coordinator") == 401
        assert _status(port, "POST", "/anthropic/turn-0/v1/messages") in (401, 403)
        assert _status(port, "GET", "/rpc/_describe") == 401
        page = approval_page_path()
        assert page is not None, "server/approval_page.py (T25) is not there yet"
        # Without the cookie the page refuses (403); not mounted, it would be 404.
        assert _status(port, "GET", page) == 403
    finally:
        process.send_signal(signal.SIGTERM)
        try:
            process.wait(20)
        except subprocess.TimeoutExpired:
            process.kill()
            raise
