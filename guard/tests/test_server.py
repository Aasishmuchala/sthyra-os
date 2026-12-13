"""The server of C2 over real HTTP on 127.0.0.1: auth, describe, SSE, /media, the test routes, the host check."""

from __future__ import annotations

import http.client
import json
import os
import socket
import time
from pathlib import Path
from typing import Any, Iterator

import pytest

from sthyra_guard import registry
from sthyra_guard.areas._stubs import NOT_BUILT, not_built_handler
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import UNDEFINED
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server.app import ServerContext, ServerThread, create_app, media_path
from sthyra_guard.server.test_routes import Worlds
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
SECRET = "app-secret-for-tests"


def request(
    port: int,
    method: str,
    path: str,
    body: Any = None,
    headers: dict[str, str] | None = None,
    raw: bytes | None = None,
) -> tuple[int, dict[str, str], bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    connection.request(method, path, body=data, headers=headers or {})
    response = connection.getresponse()
    payload = response.read()
    connection.close()
    return response.status, {k.lower(): v for k, v in response.getheaders()}, payload


def auth(extra: dict[str, str] | None = None) -> dict[str, str]:
    return {"Authorization": f"Bearer {SECRET}", **(extra or {})}


def _serve(tmp: Path, contract_dir: Path, mode: str) -> tuple[ServerThread, GuardKernel]:
    config = GuardConfig(data_dir=tmp / "data", mode=mode, contract_dir=contract_dir)  # type: ignore[arg-type]
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
    ctx = ServerContext(mode=mode, contract_dir=contract_dir, config=config, kernel=kernel, app_secret=SECRET, ping_s=0.2)  # type: ignore[arg-type]
    return ServerThread(create_app(ctx)).start(), kernel


@pytest.fixture(scope="module")
def stand_in(tmp_path_factory: pytest.TempPathFactory, contract_dir: Path) -> Iterator[tuple[ServerThread, GuardKernel]]:
    server, kernel = _serve(tmp_path_factory.mktemp("stand-in"), contract_dir, "stand-in")
    yield server, kernel
    server.stop()


@pytest.fixture(scope="module")
def carrier(tmp_path_factory: pytest.TempPathFactory, contract_dir: Path) -> Iterator[ServerThread]:
    server, _ = _serve(tmp_path_factory.mktemp("carrier"), contract_dir, "carrier")
    yield server
    server.stop()


@pytest.fixture(scope="module")
def test_server(tmp_path_factory: pytest.TempPathFactory, contract_dir: Path) -> Iterator[ServerThread]:
    worlds = Worlds(contract_dir, root=tmp_path_factory.mktemp("worlds"), max_worlds=3)
    ctx = ServerContext(mode="test", contract_dir=contract_dir, worlds=worlds, ping_s=0.2)
    server = ServerThread(create_app(ctx)).start()
    yield server
    server.stop()
    worlds.close()


# ---------------------------------------------------------------- auth and describe
def test_health_needs_no_secret(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    status, _, body = request(stand_in[0].port, "GET", "/health")
    assert status == 200 and json.loads(body) == {"ok": True, "applying": False, "mode": "stand-in"}


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", "/rpc/_describe"), ("POST", "/rpc/projects.list"), ("GET", "/events"), ("GET", "/media/grab.png")],
)
def test_401_without_the_secret(stand_in: tuple[ServerThread, GuardKernel], method: str, path: str) -> None:
    port = stand_in[0].port
    for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": SECRET}, {"Authorization": "Basic " + SECRET}):
        status, _, body = request(port, method, path, body={"args": []} if method == "POST" else None, headers=headers)
        assert status == 401, headers
        assert json.loads(body)["ok"] is False
        assert SECRET.encode() not in body


def test_describe_in_stand_in_mode(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    status, _, body = request(stand_in[0].port, "GET", "/rpc/_describe", headers=auth())
    described = json.loads(body)
    assert status == 200
    assert described["source"] == "stand-in" and described["demo"] is True
    assert described["clock"] == {"fixedAt": NOW, "offsetMs": 0}
    methods = described["methods"]
    assert len(methods) > 150 and "demo.setMaxRunning" in methods
    assert not any(m.startswith("tools.") or m.startswith("ai.") for m in methods)


def test_describe_with_the_carrier(carrier: ServerThread) -> None:
    described = json.loads(request(carrier.port, "GET", "/rpc/_describe", headers=auth())[2])
    assert described["source"] == "max" and described["demo"] is False
    assert not any(m.startswith(("tools.", "demo.")) for m in described["methods"])
    status, _, body = request(carrier.port, "POST", "/rpc/demo.setMaxRunning", body={"args": [False]}, headers=auth())
    assert status == 404 and json.loads(body)["error"]["message"] == "The Guard has no such method."


def test_the_ais_surface_is_not_on_rpc(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    for name in ("tools.submit", "tools.checkDecision"):
        status, _, body = request(stand_in[0].port, "POST", f"/rpc/{name}", body={"args": [{}]}, headers=auth())
        assert status == 404 and json.loads(body) == {"ok": False, "error": {"code": "not-found", "message": "The Guard has no such method."}}


def test_app_internal_methods_are_answered(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    with registry.overriding("ai.openTurn", lambda k, project_id: {"turnId": "turn-1"}):
        status, _, body = request(stand_in[0].port, "POST", "/rpc/ai.openTurn", body={"args": ["veranza"]}, headers=auth())
    assert (status, json.loads(body)) == (200, {"ok": True, "value": {"turnId": "turn-1"}})


def test_values_and_errors_over_the_wire(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    port = stand_in[0].port
    with registry.overriding("rules.dismiss", lambda k, rule_id: UNDEFINED), registry.overriding("changes.record", lambda k, cid: None):
        assert json.loads(request(port, "POST", "/rpc/rules.dismiss", body={"args": ["r"]}, headers=auth())[2]) == {"ok": True}
        assert json.loads(request(port, "POST", "/rpc/changes.record", body={"args": ["c"]}, headers=auth())[2]) == {"ok": True, "value": None}
    with registry.overriding("changes.get", lambda k, cid: k.change(cid)):
        status, _, body = request(port, "POST", "/rpc/changes.get", body={"args": ["chg-9999"]}, headers=auth())
    assert status == 404 and json.loads(body)["error"]["message"] == "There is no Change chg-9999."


def test_a_body_the_guard_cannot_read_is_refused(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    port = stand_in[0].port
    for raw in (b"not json", b'{"args": NaN}', b'{"args": [Infinity]}', b'[1, 2]', b'{"args": {"a": 1}}'):
        status, _, body = request(port, "POST", "/rpc/projects.list", raw=raw, headers=auth())
        assert status == 400 and json.loads(body)["error"]["code"] == "invalid-input", raw


def test_only_this_workstation_by_its_loopback_name(stand_in: tuple[ServerThread, GuardKernel], test_server: ServerThread) -> None:
    port = stand_in[0].port
    assert request(port, "GET", "/health", headers={"Host": "evil.example"})[0] == 403
    assert request(port, "GET", "/health", headers={"Host": f"localhost:{port}"})[0] == 200
    assert request(test_server.port, "GET", "/health", headers={"Host": f"localhost:{test_server.port}"})[0] == 403
    assert request(test_server.port, "GET", "/health")[0] == 200


# ---------------------------------------------------------------- events
def _read_until(response: http.client.HTTPResponse, wanted: bytes, seconds: float = 5) -> bytes:
    seen = b""
    deadline = time.monotonic() + seconds
    while wanted not in seen and time.monotonic() < deadline:
        chunk = response.read1(65536)
        if not chunk:
            break
        seen += chunk
    return seen


def _open_events(port: int, headers: dict[str, str]) -> tuple[http.client.HTTPConnection, http.client.HTTPResponse]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    connection.request("GET", "/events", headers=headers)
    response = connection.getresponse()
    assert response.status == 200
    assert response.getheader("content-type", "").startswith("text/event-stream")
    return connection, response


def test_events_are_delivered(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    server, kernel = stand_in
    connection, response = _open_events(server.port, auth())
    try:
        assert b": ping" in _read_until(response, b": ping")

        def set_theme(k: GuardKernel, theme: str) -> Any:
            k.store.emit(["settings"])
            k.store.emit(["projects", "history"], "veranza")
            return UNDEFINED

        with registry.overriding("settings.setTheme", set_theme):
            request(server.port, "POST", "/rpc/settings.setTheme", body={"args": ["dark"]}, headers=auth())
        seen = _read_until(response, b'"topic":"history"')
        frames = [f for f in seen.decode().split("\n\n") if f.startswith("event: guard")]
        assert frames == [
            'event: guard\ndata: {"topic":"settings"}',
            'event: guard\ndata: {"topic":"projects","projectId":"veranza"}',
            'event: guard\ndata: {"topic":"history","projectId":"veranza"}',
        ]
    finally:
        connection.close()


def test_events_ping_while_quiet(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    connection, response = _open_events(stand_in[0].port, auth())
    try:
        seen = _read_until(response, b": ping\n\n: ping\n\n", seconds=3)
        assert seen.count(b": ping") >= 2
    finally:
        connection.close()


# ---------------------------------------------------------------- media
def test_media_serves_the_guards_own_pictures(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    server, kernel = stand_in
    data = kernel.config.data_dir
    (data / "media").mkdir(exist_ok=True)
    (data / "media" / "grab-0001.png").write_bytes(b"\x89PNG grab")
    (data / "library" / "thumbnails").mkdir(parents=True, exist_ok=True)
    (data / "library" / "thumbnails" / "t1.jpg").write_bytes(b"thumb")
    status, _, body = request(server.port, "GET", "/media/grab-0001.png", headers=auth())
    assert (status, body) == (200, b"\x89PNG grab")
    assert request(server.port, "GET", "/media/thumbnails/t1.jpg", headers=auth())[2] == b"thumb"
    assert request(server.port, "GET", "/media/missing.png", headers=auth())[0] == 404


def test_media_refuses_traversal(stand_in: tuple[ServerThread, GuardKernel]) -> None:
    server, kernel = stand_in
    data = kernel.config.data_dir
    (data / "secrets").mkdir(exist_ok=True)
    (data / "secrets" / "app-secret").write_text(SECRET)
    (data / "media").mkdir(exist_ok=True)
    outside = data / "outside.txt"
    outside.write_text("outside")
    link = data / "media" / "escape.txt"
    if not link.exists():
        os.symlink(outside, link)
    for path in (
        "/media/../secrets/app-secret",
        "/media/%2e%2e/secrets/app-secret",
        "/media/..%2fsecrets%2fapp-secret",
        "/media/thumbnails/../../secrets/app-secret",
        "/media//etc/passwd",
        "/media/%2Fetc%2Fpasswd",
        "/media/..\\secrets\\app-secret",
        "/media/escape.txt",
        "/media/.hidden",
        "/media/thumbnails",
    ):
        status, _, body = request(server.port, "GET", path, headers=auth())
        assert status in (400, 404), path
        assert SECRET.encode() not in body and b"outside" not in body and b"root:" not in body, path


def test_media_path_stays_inside(tmp_path: Path) -> None:
    (tmp_path / "media" / "a").mkdir(parents=True)
    (tmp_path / "media" / "a" / "b.png").write_bytes(b"x")
    assert media_path(tmp_path, "a/b.png") == (tmp_path / "media" / "a" / "b.png").resolve()
    for bad in ("../x", "a/../../x", "/etc/passwd", "a\\b.png", "a/./b.png", "", "a/b.png\x00"):
        assert media_path(tmp_path, bad) is None, bad


# ---------------------------------------------------------------- the test server
def test_worlds_are_made_used_and_deleted(test_server: ServerThread) -> None:
    port = test_server.port
    status, _, body = request(port, "POST", "/_test/worlds", body={"now": NOW, "applyStepMs": 0, "latencyMs": 0})
    assert status == 200
    world_id = json.loads(body)["worldId"]
    headers = {"X-Sthyra-World": world_id}
    described = json.loads(request(port, "GET", "/rpc/_describe", headers=headers)[2])
    assert described["clock"] == {"fixedAt": NOW, "offsetMs": 0} and "tools.submit" in described["methods"]
    with registry.overriding("projects.list", lambda k: k.reply(lambda: [p["id"] for p in k.state["projects"]])):
        status, _, body = request(port, "POST", "/rpc/projects.list", body={"args": []}, headers=headers)
    assert (status, json.loads(body)) == (200, {"ok": True, "value": ["veranza", "alder", "birchfield", "cedar"]})
    with registry.overriding("tools.submit", not_built_handler):
        status, _, body = request(port, "POST", "/rpc/tools.submit", body={"args": [{}]}, headers=headers)
    assert (status, json.loads(body)["error"]["message"]) == (400, NOT_BUILT)
    assert request(port, "POST", "/rpc/projects.list", body={"args": []})[0] == 400
    assert request(port, "POST", "/rpc/projects.list", body={"args": []}, headers={"X-Sthyra-World": "w-9999"})[0] == 404
    assert request(port, "DELETE", f"/_test/worlds/{world_id}")[0] == 200
    assert request(port, "DELETE", f"/_test/worlds/{world_id}")[0] == 404
    assert request(port, "POST", "/rpc/projects.list", body={"args": []}, headers=headers)[0] == 404


def test_worlds_keep_their_own_state(test_server: ServerThread) -> None:
    port = test_server.port
    first = json.loads(request(port, "POST", "/_test/worlds", body={"initialTheme": "dark"})[2])["worldId"]
    second = json.loads(request(port, "POST", "/_test/worlds", body={})[2])["worldId"]
    with registry.overriding("settings.get", lambda k: {"theme": k.state["theme"]}):
        a = json.loads(request(port, "POST", "/rpc/settings.get", body={"args": []}, headers={"X-Sthyra-World": first})[2])
        b = json.loads(request(port, "POST", "/rpc/settings.get", body={"args": []}, headers={"X-Sthyra-World": second})[2])
    assert a["value"]["theme"] == "dark" and b["value"]["theme"] == "light"
    described = json.loads(request(port, "GET", "/rpc/_describe", headers={"X-Sthyra-World": second})[2])
    assert described["clock"]["fixedAt"] is None


def test_bad_world_options_are_refused(test_server: ServerThread) -> None:
    status, _, body = request(test_server.port, "POST", "/_test/worlds", body={"initialTheme": "blue"})
    assert status == 400 and json.loads(body)["error"]["code"] == "invalid-input"


def test_old_worlds_are_let_go(test_server: ServerThread) -> None:
    port = test_server.port
    ids = [json.loads(request(port, "POST", "/_test/worlds", body={"now": NOW})[2])["worldId"] for _ in range(4)]
    assert request(port, "GET", "/rpc/_describe", headers={"X-Sthyra-World": ids[0]})[0] == 404
    assert request(port, "GET", "/rpc/_describe", headers={"X-Sthyra-World": ids[-1]})[0] == 200


def test_world_events_need_the_world(test_server: ServerThread) -> None:
    port = test_server.port
    world_id = json.loads(request(port, "POST", "/_test/worlds", body={"now": NOW})[2])["worldId"]
    assert request(port, "GET", "/events")[0] == 400
    connection, response = _open_events(port, {"X-Sthyra-World": world_id})
    try:
        with registry.overriding("settings.setTheme", lambda k, theme: k.store.emit(["settings"]) or UNDEFINED):
            request(port, "POST", "/rpc/settings.setTheme", body={"args": ["dark"]}, headers={"X-Sthyra-World": world_id})
        assert b'data: {"topic":"settings"}' in _read_until(response, b'"topic":"settings"')
    finally:
        connection.close()


# ---------------------------------------------------------------- rule 4
def test_outside_connections_are_blocked_in_tests() -> None:
    with pytest.raises(OSError, match="tests reach only 127.0.0.1"):
        socket.create_connection(("192.0.2.1", 80), timeout=1)
    with pytest.raises(OSError, match="tests reach only 127.0.0.1"):
        socket.getaddrinfo("example.com", 443)
