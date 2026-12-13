"""`python -m sthyra_guard`: the READY lines, guard.json, the secrets, a restart, the log, the lazy commands."""

from __future__ import annotations

import http.client
import importlib.util
import json
import os
import re
import signal
import stat
import subprocess
import sys
import threading
from pathlib import Path
from typing import Iterator

import pytest

READY = re.compile(r"^GUARD READY port=(\d+) mode=(stand-in|carrier)$")
TEST_READY = re.compile(r"^GUARD TEST READY port=(\d+)$")


def _start(*args: str) -> subprocess.Popen[str]:
    return subprocess.Popen(
        [sys.executable, "-m", "sthyra_guard", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env={**os.environ, "PYTHONUNBUFFERED": "1"},
    )


def _first_line(process: subprocess.Popen[str], seconds: float = 30) -> str:
    box: list[str] = []
    reader = threading.Thread(target=lambda: box.append(process.stdout.readline()))  # type: ignore[union-attr]
    reader.start()
    reader.join(seconds)
    if not box:
        process.kill()
        raise AssertionError("no READY line: " + (process.stderr.read() if process.stderr else ""))
    return box[0].rstrip("\n")


def _stop(process: subprocess.Popen[str]) -> int:
    process.send_signal(signal.SIGTERM)
    try:
        return process.wait(20)
    except subprocess.TimeoutExpired:
        process.kill()
        raise


def _get(port: int, path: str, headers: dict[str, str] | None = None, method: str = "GET", body: bytes | None = None) -> tuple[int, bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    connection.request(method, path, body=body, headers=headers or {})
    response = connection.getresponse()
    payload = response.read()
    connection.close()
    return response.status, payload


@pytest.fixture
def served(tmp_path: Path) -> Iterator[tuple[subprocess.Popen[str], int, Path]]:
    data = tmp_path / "data"
    process = _start("serve", "--data-dir", str(data), "--port", "0", "--mode", "stand-in")
    line = _first_line(process)
    match = READY.match(line)
    assert match, line
    assert match.group(2) == "stand-in"
    yield process, int(match.group(1)), data
    if process.poll() is None:
        _stop(process)


def test_test_server_prints_its_ready_line() -> None:
    process = _start("test-server", "--port", "0")
    try:
        line = _first_line(process)
        match = TEST_READY.match(line)
        assert match, line
        status, body = _get(int(match.group(1)), "/health")
        assert status == 200 and json.loads(body)["mode"] == "test"
        status, body = _get(int(match.group(1)), "/_test/worlds", method="POST", body=b"{}")
        assert status == 200 and "worldId" in json.loads(body)
    finally:
        assert _stop(process) == 0


def test_serve_prints_ready_and_keeps_guard_json_and_secrets(served: tuple[subprocess.Popen[str], int, Path]) -> None:
    process, port, data = served
    running = json.loads((data / "guard.json").read_text())
    assert running["pid"] == process.pid and running["port"] == port and running["mode"] == "stand-in"
    assert re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$", running["startedAt"])
    for name in ("app-secret", "mcp-secret"):
        path = data / "secrets" / name
        assert stat.S_IMODE(path.stat().st_mode) == 0o600, name
        assert len(path.read_text()) >= 40
    assert stat.S_IMODE((data / "secrets").stat().st_mode) == 0o700
    secret = (data / "secrets" / "app-secret").read_text()
    assert _get(port, "/rpc/_describe")[0] == 401
    status, body = _get(port, "/rpc/_describe", {"Authorization": f"Bearer {secret}"})
    assert status == 200 and json.loads(body)["source"] == "stand-in"
    status, body = _get(port, "/rpc/projects.list", {"Authorization": f"Bearer {secret}"}, method="POST", body=b'{"args": []}')
    assert status in (200, 400)
    assert (data / "workstation" / "projects.json").is_file()
    assert _stop(process) == 0
    assert not (data / "guard.json").exists()
    logs = list((data / "logs").glob("guard-*.log"))
    assert logs
    log_text = logs[0].read_text()
    assert "projects.list" in log_text and secret not in log_text


def test_a_second_guard_on_the_same_folder_is_refused(served: tuple[subprocess.Popen[str], int, Path]) -> None:
    _, _, data = served
    second = _start("serve", "--data-dir", str(data), "--port", "0", "--mode", "stand-in")
    assert second.wait(30) == 1
    assert "already runs" in (second.stderr.read() if second.stderr else "")


def test_a_restart_loads_from_disk(served: tuple[subprocess.Popen[str], int, Path]) -> None:
    process, _, data = served
    secret = (data / "secrets" / "app-secret").read_text()
    assert _stop(process) == 0
    again = _start("serve", "--data-dir", str(data), "--port", "0", "--mode", "stand-in")
    try:
        match = READY.match(_first_line(again))
        assert match
        assert (data / "secrets" / "app-secret").read_text() == secret, "the secret is made once"
        assert _get(int(match.group(1)), "/rpc/_describe", {"Authorization": f"Bearer {secret}"})[0] == 200
    finally:
        assert _stop(again) == 0


def test_print_app_secret_path(tmp_path: Path) -> None:
    out = subprocess.run([sys.executable, "-m", "sthyra_guard", "print-app-secret-path", "--data-dir", str(tmp_path)], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == str(tmp_path / "secrets" / "app-secret")
    assert not (tmp_path / "secrets").exists(), "printing the path makes nothing"


@pytest.mark.parametrize(("command", "module"), [("claude-code-command", "sthyra_guard.cli_claude"), ("approval-url", "sthyra_guard.cli_approval")])
def test_commands_with_their_own_module_have_it(tmp_path: Path, command: str, module: str) -> None:
    if importlib.util.find_spec(module) is not None:
        return
    out = subprocess.run([sys.executable, "-m", "sthyra_guard", command, "--data-dir", str(tmp_path)], capture_output=True, text=True)
    assert out.returncode == 1 and out.stderr.strip() == f"This Guard has no {module} module."


def test_the_test_upstream_needs_the_environment(tmp_path: Path) -> None:
    env = {k: v for k, v in os.environ.items() if k != "STHYRA_ALLOW_TEST_UPSTREAM"}
    out = subprocess.run(
        [sys.executable, "-m", "sthyra_guard", "serve", "--data-dir", str(tmp_path), "--test-anthropic-upstream", "http://127.0.0.1:9"],
        capture_output=True,
        text=True,
        env=env,
        timeout=30,
    )
    assert out.returncode == 2
    out = subprocess.run(
        [sys.executable, "-m", "sthyra_guard", "serve", "--data-dir", str(tmp_path), "--test-anthropic-upstream", "https://api.example.com"],
        capture_output=True,
        text=True,
        env={**env, "STHYRA_ALLOW_TEST_UPSTREAM": "1"},
        timeout=30,
    )
    assert out.returncode == 2
