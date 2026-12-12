"""MaxmcpCarrierClient against a stand-in for the carrier's package (nothing of the real carrier is imported or run)."""

from __future__ import annotations

import json
import threading
import types

import pytest

from sthyra_guard.maxlink.carrier import CarrierMaxLink
from sthyra_guard.maxlink.carrier_client import (
    CarrierClient,
    MaxmcpCarrierClient,
    normalise_instances,
    normalise_reply,
)


class MaxToolError(Exception):
    pass


class CodedError(Exception):
    code = "MAX_NOT_RESPONDING"


class FakeTools:
    """What the guessed `maxmcp.mx.tools` offers: the routing tools and run_python."""

    def __init__(self) -> None:
        self.log: list[tuple] = []
        self.instances: object = {"ok": True, "result": [{"pid": 4100, "title": "A.max - Autodesk 3ds Max 2026", "minimized": False, "foreground": True}]}
        self.select_reply: object = {"ok": True, "result": {"pid": 4100}}
        self.run_replies: list[object] = []
        self.selected: int | None = None

    def list_max_instances(self):
        self.log.append(("list",))
        return self.instances

    def select_max_instance(self, *, pid):
        self.log.append(("select", pid))
        self.selected = pid
        return self.select_reply

    def run_python(self, *, code, timeout_s, where, expected_pid):
        self.log.append(("run", code, timeout_s, where, expected_pid, self.selected))
        reply = self.run_replies.pop(0) if self.run_replies else {"ok": True, "result": "{}", "ran_in": "max"}
        if isinstance(reply, BaseException):
            raise reply
        return reply


def client_with(tools: FakeTools, platform: str = "win32") -> tuple[MaxmcpCarrierClient, list[str]]:
    imported: list[str] = []

    def import_module(name):
        imported.append(name)
        return types.SimpleNamespace(tools=tools)

    return MaxmcpCarrierClient(import_module=import_module, platform=platform), imported


def test_it_is_a_carrier_client():
    assert isinstance(MaxmcpCarrierClient(), CarrierClient)


def test_off_windows_nothing_is_imported():
    tools = FakeTools()
    client, imported = client_with(tools, platform="darwin")
    assert client.list_instances() == []
    r = client.run_python("x", expected_pid=1, timeout_s=5)
    assert r["ok"] is False and r["error"]["code"] == "TARGET_UNAVAILABLE" and r["error"]["request_sent"] is False
    assert imported == [] and tools.log == []


def test_a_missing_carrier_is_target_unavailable():
    def import_module(name):
        raise ModuleNotFoundError(name)

    client = MaxmcpCarrierClient(import_module=import_module, platform="win32")
    assert client.list_instances() == []
    assert client.run_python("x", expected_pid=1, timeout_s=5)["error"]["code"] == "TARGET_UNAVAILABLE"


def test_list_instances_imports_the_package_once():
    tools = FakeTools()
    client, imported = client_with(tools)
    assert client.list_instances() == [{"pid": 4100, "title": "A.max - Autodesk 3ds Max 2026", "minimized": False, "foreground": True}]
    client.list_instances()
    assert imported == ["maxmcp.mx"]


def test_run_python_selects_the_window_then_runs_inside_max():
    tools = FakeTools()
    client, _ = client_with(tools)
    assert client.run_python("code A", expected_pid=4100, timeout_s=130) == {"ok": True, "result": "{}", "ran_in": "max"}
    client.run_python("code B", expected_pid=4100, timeout_s=20)
    client.run_python("code C", expected_pid=4200, timeout_s=20)
    assert tools.log == [("select", 4100), ("run", "code A", 130, "max", 4100, 4100), ("run", "code B", 20, "max", 4100, 4100),
                         ("select", 4200), ("run", "code C", 20, "max", 4200, 4200)]


def test_a_refused_selection_is_returned_and_nothing_runs():
    tools = FakeTools()
    tools.select_reply = {"ok": False, "error": {"code": "TARGET_UNAVAILABLE", "message": "not up yet"}}
    client, _ = client_with(tools)
    r = client.run_python("x", expected_pid=4100, timeout_s=5)
    assert r == {"ok": False, "error": {"code": "TARGET_UNAVAILABLE", "message": "not up yet"}}
    assert [e[0] for e in tools.log] == ["select"]
    tools.select_reply = {"ok": True, "result": {}}
    client.run_python("x", expected_pid=4100, timeout_s=5)
    assert [e[0] for e in tools.log] == ["select", "select", "run"]


@pytest.mark.parametrize("code", ["TARGET_MISMATCH", "TARGET_UNAVAILABLE", "AMBIGUOUS"])
def test_a_target_error_selects_again_next_time(code):
    tools = FakeTools()
    tools.run_replies = [{"ok": False, "error": {"code": code, "message": ""}}]
    client, _ = client_with(tools)
    assert client.run_python("x", expected_pid=4100, timeout_s=5)["error"]["code"] == code
    client.run_python("x", expected_pid=4100, timeout_s=5)
    assert [e[0] for e in tools.log] == ["select", "run", "select", "run"]


def test_a_selection_that_moved_is_made_again_once():
    tools = FakeTools()
    client, _ = client_with(tools)
    client.run_python("first", expected_pid=4100, timeout_s=5)
    tools.run_replies = [{"ok": False, "error": {"code": "TARGET_MISMATCH", "message": ""}}, {"ok": True, "result": "again"}]
    assert client.run_python("second", expected_pid=4100, timeout_s=5) == {"ok": True, "result": "again"}
    assert [e[:2] for e in tools.log] == [("select", 4100), ("run", "first"), ("run", "second"), ("select", 4100), ("run", "second")]
    tools.run_replies = [{"ok": False, "error": {"code": "TARGET_MISMATCH", "message": ""}}] * 2
    assert client.run_python("third", expected_pid=4100, timeout_s=5)["error"]["code"] == "TARGET_MISMATCH"
    assert [e[:2] for e in tools.log][-3:] == [("run", "third"), ("select", 4100), ("run", "third")]


def test_exceptions_become_codes():
    tools = FakeTools()
    tools.run_replies = [MaxToolError("run_python() got an unexpected keyword"), CodedError("hung"), RuntimeError("pipe")]
    client, _ = client_with(tools)
    first = client.run_python("x", expected_pid=4100, timeout_s=5)
    assert first["error"]["code"] == "BAD_PARAM" and first["error"]["request_sent"] is False
    assert client.run_python("x", expected_pid=4100, timeout_s=5)["error"]["code"] == "MAX_NOT_RESPONDING"
    assert client.run_python("x", expected_pid=4100, timeout_s=5)["error"]["code"] == "REQUEST_OUTCOME_UNKNOWN"
    assert [e[0] for e in tools.log].count("select") == 3


def test_select_and_run_never_interleave_across_threads():
    tools = FakeTools()
    client, _ = client_with(tools)

    def work(pid):
        for _ in range(200):
            client.run_python(f"for {pid}", expected_pid=pid, timeout_s=5)

    threads = [threading.Thread(target=work, args=(pid,)) for pid in (4100, 4200, 4300)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    runs = [e for e in tools.log if e[0] == "run"]
    assert len(runs) == 600 and all(e[4] == e[5] and e[1] == f"for {e[4]}" for e in runs)


@pytest.mark.parametrize("raw, expected", [
    ({"ok": True, "result": "x", "ran_in": "max", "note": None}, {"ok": True, "result": "x", "ran_in": "max"}),
    ('{"ok": true, "result": 3}', {"ok": True, "result": 3}),
    (b'{"ok": false, "error": "MAX_BUSY"}', {"ok": False, "error": {"code": "MAX_BUSY", "message": "MAX_BUSY"}}),
    ('{"ok": true, "result": NaN}', {"ok": False, "error": {"code": "UNREADABLE_REPLY", "message": "The carrier's answer was not JSON."}}),
    ("not json", {"ok": False, "error": {"code": "UNREADABLE_REPLY", "message": "The carrier's answer was not JSON."}}),
    ({"result": 1}, {"ok": False, "error": {"code": "UNREADABLE_REPLY", "message": "The carrier's answer had no ok field."}}),
    ({"ok": 1}, {"ok": False, "error": {"code": "UNREADABLE_REPLY", "message": "The carrier's answer had no ok field."}}),
    ({"ok": False, "error": "Traceback (most recent call last): boom"},
     {"ok": False, "error": {"code": "UNKNOWN", "message": "Traceback (most recent call last): boom"}}),
    ({"ok": False, "error": {"code": "MAX_BUSY", "message": "rendering", "request_sent": False, "retryable": True}},
     {"ok": False, "error": {"code": "MAX_BUSY", "message": "rendering", "request_sent": False, "retryable": True}}),
    ({"ok": False, "error": {"code": "MAX_BUSY"}, "request_sent": True},
     {"ok": False, "error": {"code": "MAX_BUSY", "message": "", "request_sent": True}}),
    ({"ok": False, "error": {"code": "not a code!", "message": 5}}, {"ok": False, "error": {"code": "UNKNOWN", "message": ""}}),
    ({"ok": False}, {"ok": False, "error": {"code": "UNKNOWN", "message": ""}}),
])
def test_replies_are_normalised(raw, expected):
    assert normalise_reply(raw) == expected
    assert normalise_reply(normalise_reply(raw)) == normalise_reply(raw)


@pytest.mark.parametrize("raw, pids", [
    ([{"pid": 1}, {"pid": 2}], [1, 2]),
    ({"ok": True, "result": [{"pid": 3}]}, [3]),
    ({"ok": True, "result": {"instances": [{"pid": 4}]}}, [4]),
    ('[{"pid": 5}]', [5]),
    ([{"pid": True}, {"pid": "6"}, {"pid": -1}, {"pid": 0}, "row", {"title": "no pid"}, {"pid": 7}], [7]),
    ("not json", []),
    ({"ok": False, "error": "x"}, []),
    (None, []),
])
def test_instance_lists_are_normalised(raw, pids):
    assert [r["pid"] for r in normalise_instances(raw)] == pids


def test_the_link_works_end_to_end_through_the_client(carrier):
    """CarrierMaxLink -> MaxmcpCarrierClient -> a stand-in for the carrier's tools -> the Max-side entry points."""
    window = carrier.add(4100)

    class CarrierTools:
        def __init__(self):
            self.selected = None

        def list_max_instances(self):
            return json.dumps({"ok": True, "result": carrier.list_instances()})

        def select_max_instance(self, *, pid):
            self.selected = pid
            return {"ok": pid in carrier.windows}

        def run_python(self, *, code, timeout_s, where, expected_pid):
            assert where == "max" and expected_pid == self.selected
            return carrier.run_python(code, expected_pid=expected_pid, timeout_s=timeout_s)

    client = MaxmcpCarrierClient(import_module=lambda name: types.SimpleNamespace(tools=CarrierTools()), platform="win32")
    link = CarrierMaxLink(client, poll_interval_s=None)
    try:
        assert link.instances()[0]["fileName"] == "Test.max"
        r = link.call("max-4100", "material.assign", {"ids": ["a1"], "material": "Glass"}, undo_label="Glass on the wall")
        assert r["ok"] and r["value"] == {"before": {"a1": "Concrete"}} and r["undo"] == "committed"
        assert window.scene.undo_last() == "Glass on the wall"
        seen = []
        link.subscribe(seen.append)
        window.scene.select(["a2"])
        link.poll_once()
        assert seen == [{"instanceId": "max-4100", "kind": "selection-changed", "detail": {"ids": ["a2"]}}]
    finally:
        link.close()
