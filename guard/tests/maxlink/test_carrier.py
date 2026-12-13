"""CarrierMaxLink over a carrier in this process: every C3 path, each carrier code, events, launch and hostile values."""

from __future__ import annotations

import json
import threading
import time

import pytest

from sthyra_guard.maxlink.carrier import CARRIER_CODES, MESSAGES, CarrierMaxLink, MaxLaunchError
from sthyra_guard.maxlink.protocol import MAX_CALL_ERROR_CODES, MaxLink

SECRET = "the request said 'Brass_Gold' in Wall_07"


def ok(result):
    assert result["ok"], result
    return result["value"]


def test_the_link_meets_c3(link):
    assert isinstance(link, MaxLink)


def test_instances_lists_each_window_by_pid(carrier, link):
    carrier.add(4100, file_name="North.max")
    carrier.add(4200, file_name="South.max")
    got = link.instances()
    assert got == [
        {"id": "max-4100", "pid": 4100, "fileName": "North.max", "path": "C:/Projects/North.max", "maxVersion": "2026",
         "renderer": "V-Ray 7", "state": "connected"},
        {"id": "max-4200", "pid": 4200, "fileName": "South.max", "path": "C:/Projects/South.max", "maxVersion": "2026",
         "renderer": "V-Ray 7", "state": "connected"},
    ]
    described = len(carrier.action_calls())
    assert described == 2 and all(json.loads(c["request"])["action"] == "scene.summary" for c in carrier.action_calls())
    link.instances()
    assert len(carrier.action_calls()) == described


def test_no_windows_and_a_failed_listing(carrier, link):
    assert link.instances() == []
    carrier.add(4100)
    link.instances()
    carrier.listing_fails = True
    assert [i["pid"] for i in link.instances()] == [4100]


def test_a_call_reaches_only_the_window_meant(carrier, link):
    north, south = carrier.add(4100, file_name="North.max"), carrier.add(4200, file_name="South.max")
    link.instances()
    before = north.scene.fingerprints(None)
    r = link.call("max-4200", "object.transform", {"ids": ["a1"], "position": [5, 0, 0]}, undo_label="Move the wall", timeout_s=45)
    assert r == {"ok": True, "value": {"before": {"a1": {"Position": "0, 0, 0", "Rotation": "0, 0, 0", "Scale": "100, 100, 100"}}},
                 "error": None, "undo": "committed"}
    assert north.scene.fingerprints(None) == before
    assert south.scene.get_objects(["a1"])[0]["props"]["Position"] == "5, 0, 0"
    assert south.scene.undo_last() == "Move the wall"
    last = carrier.action_calls()[-1]
    assert last["pid"] == 4200 and last["timeout_s"] == 45
    assert json.loads(last["request"]) == {"v": 1, "action": "object.transform", "values": {"ids": ["a1"], "position": [5, 0, 0]},
                                           "undoLabel": "Move the wall"}


def test_answers_are_the_entry_points_answers(carrier, link, scene_factory):
    from sthyra_max.entry import MaxSide

    carrier.add(4100)
    twin = MaxSide(scene_factory())
    link.instances()
    for action, values in [("scene.summary", {}), ("objects.list", {"offset": 0, "limit": 2}), ("selection.read", {}),
                           ("material.details", {"name": "Concrete"}), ("lights.list", {}), ("layer.create", {"name": "New"}),
                           ("material.assign", {"ids": ["a1"], "material": "Glass"}), ("scene.fingerprints", {})]:
        expected = json.loads(twin.run_action(json.dumps({"v": 1, "action": action, "values": values, "undoLabel": "Step"})))
        expected.pop("v")
        assert link.call("max-4100", action, values, undo_label="Step") == expected, action


def test_max_side_refusals_pass_through(carrier, link):
    window = carrier.add(4100)
    link.instances()
    before = window.scene.to_dict()
    assert link.call("max-4100", "script.run", {"code": "x"})["error"]["code"] == "unknown-action"
    r = link.call("max-4100", "material.assign", {"ids": ["a1", "ghost"], "material": "Glass"})
    assert r["error"]["code"] == "unknown-object" and r["undo"] == "cancelled" and not r["ok"] and r["value"] is None
    assert link.call("max-4100", "objects.list", {"offset": -1, "limit": 10})["error"]["code"] == "bad-values"
    assert window.scene.to_dict() == before


def test_a_failure_halfway_leaves_nothing(carrier, link):
    window = carrier.add(4100)
    link.instances()
    before = window.scene.fingerprints(None)
    window.scene.arm_failure(1)
    r = link.call("max-4100", "material.assign", {"ids": ["a1", "a2"], "material": "Glass"}, undo_label="Glass on walls")
    assert r["error"]["code"] == "failed" and r["undo"] == "cancelled"
    assert window.scene.fingerprints(None) == before and window.scene.dirty() is False


def test_free_scripts_go_through_their_own_entry_point(carrier, link):
    script = "for o in $Wall* do o.bump = 0.9"
    window = carrier.add(4100, scripts={script: [{"objectId": "a1", "property": "Bump amount", "after": "0.9"}]})
    link.instances()
    r = link.run_free_script("max-4100", "maxscript", script, undo_label="Free Script: bump", timeout_s=300)
    assert r == {"ok": True, "value": {"ran": True}, "error": None, "undo": "committed"}
    assert window.scene.get_objects(["a1"])[0]["props"]["Bump amount"] == "0.9"
    last = carrier.action_calls()[-1]
    assert last["entry"] == "run_free_script" and last["timeout_s"] == 300
    assert json.loads(last["request"]) == {"v": 1, "language": "maxscript", "code": script, "undoLabel": "Free Script: bump"}
    assert link.run_free_script("max-4100", "python", "print(1)", undo_label="x")["undo"] == "none"
    assert link.run_free_script("max-4100", "ruby", "x", undo_label="x")["error"]["code"] == "bad-values"


def test_default_timeouts_are_c3s(carrier, link):
    carrier.add(4100)
    link.instances()
    link.call("max-4100", "scene.dirty", {})
    link.run_free_script("max-4100", "python", "pass", undo_label="x")
    assert [c["timeout_s"] for c in carrier.action_calls()[-2:]] == [130, 600]


@pytest.mark.parametrize("code", sorted(CARRIER_CODES))
def test_each_carrier_code_maps_to_c3(carrier, link, code):
    carrier.add(4100)
    link.instances()
    carrier.then({"ok": False, "error": {"code": code, "message": SECRET, "request_sent": False}})
    r = link.call("max-4100", "scene.summary", {})
    assert r["ok"] is False and r["value"] is None and r["undo"] == "none"
    assert r["error"] == {"code": CARRIER_CODES[code], "message": MESSAGES[code]}
    assert r["error"]["code"] in MAX_CALL_ERROR_CODES


def test_c3s_table_of_carrier_codes():
    assert {k: CARRIER_CODES[k] for k in ("MAX_BUSY", "USER_BUSY", "BLOCKED_BY_DIALOG", "MAX_NOT_RESPONDING", "TARGET_UNAVAILABLE",
                                          "TARGET_MISMATCH", "REQUEST_OUTCOME_UNKNOWN", "BAD_PARAM")} == {
        "MAX_BUSY": "busy", "USER_BUSY": "busy", "BLOCKED_BY_DIALOG": "dialog", "MAX_NOT_RESPONDING": "not-responding",
        "TARGET_UNAVAILABLE": "gone", "TARGET_MISMATCH": "target-mismatch", "REQUEST_OUTCOME_UNKNOWN": "outcome-unknown",
        "BAD_PARAM": "bad-values"}


def test_the_carriers_words_never_reach_the_guard(carrier, link):
    carrier.add(4100)
    link.instances()
    for reply in ({"ok": False, "error": {"code": "MAX_BUSY", "message": SECRET}},
                  {"ok": False, "error": {"code": "PYTHON_ERROR", "message": SECRET}},
                  {"ok": False, "error": f"Traceback: result = run_action('{SECRET}')"}):
        carrier.then(reply)
        r = link.call("max-4100", "scene.summary", {})
        assert "Brass_Gold" not in json.dumps(r) and "Wall_07" not in json.dumps(r)


def test_busy_after_sending_is_outcome_unknown(carrier, link, clock):
    carrier.add(4100)
    link.instances()
    cases = [
        ({"code": "MAX_BUSY", "message": "", "request_sent": True}, 0, "outcome-unknown"),
        ({"code": "MAX_BUSY", "message": "", "retryable": False}, 0, "outcome-unknown"),
        ({"code": "MAX_BUSY", "message": "", "retryable": True}, 200, "busy"),
        ({"code": "MAX_BUSY", "message": ""}, 140, "outcome-unknown"),
        ({"code": "MAX_BUSY", "message": ""}, 10, "busy"),
        ({"code": "BLOCKED_BY_DIALOG", "message": "", "request_sent": True}, 0, "outcome-unknown"),
        ({"code": "BLOCKED_BY_DIALOG", "message": ""}, 140, "dialog"),
        ({"code": "USER_BUSY", "message": ""}, 140, "busy"),
    ]
    for error, seconds, expected in cases:
        def answer(window, entry, request, error=error, seconds=seconds):
            clock.advance(seconds)
            return {"ok": False, "error": error}

        carrier.then(answer)
        r = link.call("max-4100", "object.transform", {"ids": ["a1"], "position": [1, 1, 1]}, timeout_s=130)
        assert r["error"]["code"] == expected, (error, seconds)
        assert r["undo"] == "none"


def test_a_text_that_raised_in_max_is_failed_and_cancelled(carrier, link):
    carrier.add(4100)
    link.instances()
    carrier.then({"ok": False, "error": {"code": "MAXSCRIPT_INTERRUPTED", "message": SECRET}})
    assert link.call("max-4100", "scene.summary", {}) == {
        "ok": False, "value": None, "undo": "cancelled",
        "error": {"code": "failed", "message": "Max could not run the request, and its undo step was cancelled."}}
    carrier.then({"ok": False, "error": "ModuleNotFoundError: No module named 'sthyra_max'"})
    assert link.call("max-4100", "scene.summary", {})["error"]["code"] == "failed"
    carrier.then({"ok": False, "error": {"code": "PYTHON_ERROR", "message": "", "rollback_incomplete": True}})
    assert link.call("max-4100", "scene.summary", {})["error"]["code"] == "outcome-unknown"


@pytest.mark.parametrize("reply", [
    {"ok": True, "result": "not json", "ran_in": "max"},
    {"ok": True, "result": None, "ran_in": "max"},
    {"ok": True, "result": '{"v": 2, "ok": true, "value": 1, "error": null, "undo": "none"}'},
    {"ok": True, "result": '{"v": true, "ok": true, "value": 1, "error": null, "undo": "none"}'},
    {"ok": True, "result": '{"v": 1, "ok": true, "value": NaN, "error": null, "undo": "none"}'},
    {"ok": True, "result": '{"v": 1, "ok": "yes", "value": 1, "error": null, "undo": "none"}'},
    {"ok": True, "result": '{"v": 1, "ok": true, "value": 1, "error": null, "undo": "maybe"}'},
    {"ok": True, "result": '{"v": 1, "ok": true, "value": 1, "error": {"code": "x", "message": "y"}, "undo": "none"}'},
    {"ok": True, "result": '{"v": 1, "ok": false, "value": null, "error": "broken", "undo": "none"}'},
    {"ok": True, "result": "[1, 2]"},
    {"ok": "true", "result": "{}"},
    "garbage",
    lambda window, entry, request: None,
])
def test_an_answer_that_cannot_be_read_is_outcome_unknown(carrier, link, reply):
    carrier.add(4100)
    link.instances()
    carrier.then(reply)
    r = link.call("max-4100", "material.assign", {"ids": ["a1"], "material": "Glass"})
    assert r["error"]["code"] == "outcome-unknown" and r["undo"] == "none"


def test_an_unknown_max_side_code_becomes_failed(carrier, link):
    carrier.add(4100)
    link.instances()
    carrier.then({"ok": True, "result": '{"v": 1, "ok": false, "value": null, "error": {"code": "weird", "message": "Odd."}, "undo": "cancelled"}'})
    assert link.call("max-4100", "scene.summary", {})["error"] == {"code": "failed", "message": "Odd."}


def test_a_dict_result_is_read_like_text(carrier, link):
    carrier.add(4100)
    link.instances()
    carrier.then({"ok": True, "result": {"v": 1, "ok": True, "value": {"dirty": False}, "error": None, "undo": "none"}})
    assert link.call("max-4100", "scene.dirty", {}) == {"ok": True, "value": {"dirty": False}, "error": None, "undo": "none"}


def test_a_text_that_ran_outside_max(carrier, link):
    carrier.add(4100)
    link.instances()
    carrier.then({"ok": True, "result": '{"v": 1, "ok": true, "value": 1, "error": null, "undo": "none"}', "ran_in": "server"})
    assert link.call("max-4100", "scene.summary", {})["error"]["code"] == "failed"


def test_a_carrier_that_raises_is_outcome_unknown(carrier, link):
    carrier.add(4100)
    link.instances()
    carrier.then(OSError("pipe closed"))
    assert link.call("max-4100", "scene.summary", {})["error"]["code"] == "outcome-unknown"


def test_no_answer_in_time_keeps_the_window_busy_until_max_answers(carrier, make_link):
    window = carrier.add(4100)
    link = make_link(pipe_wait_s=0.1, wait_beyond_s=0.1)
    link.instances()
    release, entered = threading.Event(), threading.Event()

    def stuck(w, entry, request):
        entered.set()
        release.wait(10)
        return {"ok": True, "result": w.side.run_action(request), "ran_in": "max"}

    carrier.then(stuck)
    started = time.monotonic()
    r = link.call("max-4100", "layer.create", {"name": "Late"}, timeout_s=0.1)
    assert r["error"]["code"] == "outcome-unknown" and time.monotonic() - started < 5
    assert entered.is_set()
    r = link.call("max-4100", "scene.summary", {})
    assert r["error"] == {"code": "busy", "message": "Max is busy with another request."}
    link.poll_once()
    assert carrier.drain_calls() == []
    release.set()
    for _ in range(100):
        if window.scene.to_dict()["layers"][-1]["name"] == "Late" and link.call("max-4100", "scene.dirty", {})["ok"]:
            break
        time.sleep(0.02)
    assert link.call("max-4100", "scene.dirty", {}) == {"ok": True, "value": {"dirty": True}, "error": None, "undo": "none"}


def test_unknown_and_vanished_windows_are_gone(carrier, link):
    carrier.add(4100)
    assert link.call("max-9999", "scene.summary", {}) == {
        "ok": False, "value": None, "undo": "none", "error": {"code": "gone", "message": "That Max window is not there any more."}}
    link.instances()
    carrier.remove(4100)
    assert link.call("max-4100", "scene.summary", {})["error"]["code"] == "gone"


def test_a_window_the_carrier_cannot_reach_is_gone(carrier, link):
    carrier.add(4100)
    link.instances()
    carrier.then({"ok": False, "error": {"code": "TARGET_UNAVAILABLE", "message": "restarting"}})
    assert link.call("max-4100", "scene.summary", {})["error"]["code"] == "gone"


@pytest.mark.parametrize("args", [
    ("layer.create", {"name": float("nan")}),
    ("layer.create", {"name": float("-inf")}),
    ("layer.create", {"name": object()}),
    ("layer.create", ["not", "a", "dict"]),
    (7, {}),
])
def test_values_that_cannot_be_sent_are_refused_before_sending(carrier, link, args):
    carrier.add(4100)
    link.instances()
    calls = len(carrier.action_calls())
    r = link.call("max-4100", *args)
    assert r["error"]["code"] == "bad-values" and r["undo"] == "none"
    assert len(carrier.action_calls()) == calls


def test_bad_free_script_arguments_are_refused_before_sending(carrier, link):
    carrier.add(4100)
    link.instances()
    calls = len(carrier.action_calls())
    assert link.run_free_script("max-4100", "python", None, undo_label="x")["error"]["code"] == "bad-values"  # type: ignore[arg-type]
    assert link.run_free_script("max-4100", "python", "x", undo_label=None)["error"]["code"] == "bad-values"  # type: ignore[arg-type]
    assert len(carrier.action_calls()) == calls


def test_hostile_values_round_trip_through_the_link(carrier, link, hostile):
    window = carrier.add(4100)
    link.instances()
    for n, value in enumerate(hostile):
        r = link.call("max-4100", "layer.create", {"name": value}, undo_label=value)
        assert r == {"ok": True, "value": {"name": value}, "error": None, "undo": "committed"}
        assert window.scene.undo_last() == value
        r = link.call("max-4100", "property.set", {"ids": ["a1"], "property": "Bump amount", "value": value}, undo_label="Bump")
        assert r["ok"], r
        assert window.scene.get_objects(["a1"])[0]["props"]["Bump amount"] == value
        assert ok(link.call("max-4100", "objects.list", {"offset": 0, "limit": 5, "search": value}))["total"] >= 0
        r = link.run_free_script("max-4100", "python", value, undo_label=value)
        assert r == {"ok": True, "value": {"ran": True}, "error": None, "undo": "none"}
        assert json.loads(carrier.action_calls()[-1]["request"])["code"] == value
    # The fake checked every text against the template; all of them had the same two lines around one literal.
    prefixes = {c["code"].split("(", 1)[0] for c in carrier.action_calls()}
    assert prefixes == {"import sthyra_max.entry as _sthyra_entry\nresult = _sthyra_entry.run_action",
                        "import sthyra_max.entry as _sthyra_entry\nresult = _sthyra_entry.run_free_script"}


# ----- events -----


def collect(link):
    seen = []
    off = link.subscribe(seen.append)
    return seen, off


def test_scene_events_arrive_in_order_with_the_window(carrier, link, tmp_path):
    window = carrier.add(4100)
    other = carrier.add(4200, file_name="Other.max")
    link.instances()
    seen, _ = collect(link)
    window.scene.select(["a2"])
    assert ok(link.call("max-4100", "scene.save-as-version", {"path": str(tmp_path / "v2.max")}))["file"].endswith("v2.max")
    window.scene.open(str(tmp_path / "v2.max"))
    window.scene.reset()
    other.scene.select(["a3"])
    link.poll_once()
    assert [(e["instanceId"], e["kind"]) for e in seen] == [
        ("max-4100", "selection-changed"), ("max-4100", "file-saved"), ("max-4100", "file-opened"), ("max-4100", "scene-reset"),
        ("max-4200", "selection-changed")]
    assert seen[0]["detail"] == {"ids": ["a2"]} and seen[1]["detail"]["fileName"] == "v2.max"
    assert all(c["code"] == "import json as _sthyra_json\nimport sthyra_max.events as _sthyra_events\n"
               "result = _sthyra_json.dumps(_sthyra_events.drain())\n" for c in carrier.drain_calls())
    link.poll_once()
    assert len(seen) == 5


def test_file_events_keep_the_window_list_current(carrier, link, tmp_path):
    window = carrier.add(4100)
    link.instances()
    ok(link.call("max-4100", "scene.save-as-version", {"path": str(tmp_path / "Next_v3.max")}))
    link.poll_once()
    assert link.instances()[0]["fileName"] == "Next_v3.max"
    window.scene.reset()
    link.poll_once()
    assert link.instances()[0]["fileName"] is None


def test_dropped_events_are_counted(carrier, link):
    window = carrier.add(4100, limit=2)
    link.instances()
    seen, _ = collect(link)
    for ids in (["a1"], ["a2"], ["a3"], ["a1", "a2"], ["a2", "a3"]):
        window.scene.select(ids)
    link.poll_once()
    assert [e["detail"]["ids"] for e in seen] == [["a1", "a2"], ["a2", "a3"]]
    assert link.dropped_events("max-4100") == 3 and link.dropped_events("max-4200") == 0


def test_state_events_on_each_change_only(carrier, link):
    carrier.add(4100)
    link.instances()
    seen, _ = collect(link)
    carrier.then({"ok": False, "error": {"code": "MAX_BUSY", "message": "rendering", "request_sent": False}}, drains=True)
    link.poll_once()
    assert link.instances()[0]["state"] == "busy"
    carrier.then({"ok": False, "error": {"code": "MAX_BUSY", "message": "rendering", "request_sent": False}}, drains=True)
    link.poll_once()
    carrier.then({"ok": False, "error": {"code": "BLOCKED_BY_DIALOG", "message": "Save changes?"}}, drains=True)
    link.poll_once()
    assert link.instances()[0]["state"] == "dialog-waiting"
    carrier.then({"ok": False, "error": {"code": "MAX_NOT_RESPONDING", "message": ""}}, drains=True)
    link.poll_once()
    assert link.instances()[0]["state"] == "not-responding"
    link.poll_once()
    assert link.instances()[0]["state"] == "connected"
    assert [(e["kind"], e["detail"]) for e in seen] == [
        ("busy", {"state": "busy"}), ("dialog", {"state": "dialog-waiting"}), ("busy", {"state": "not-responding"}),
        ("free", {"state": "connected"})]


def test_a_busy_call_marks_the_window_busy(carrier, link):
    carrier.add(4100)
    link.instances()
    seen, _ = collect(link)
    carrier.then({"ok": False, "error": {"code": "USER_BUSY", "message": ""}})
    link.call("max-4100", "scene.summary", {})
    assert link.instances()[0]["state"] == "busy"
    link.call("max-4100", "scene.summary", {})
    assert [e["kind"] for e in seen] == ["busy", "free"]


def test_windows_that_start_and_go(carrier, link):
    carrier.add(4100)
    seen, _ = collect(link)
    link.poll_once()
    assert seen == []
    carrier.add(4200)
    link.poll_once()
    carrier.remove(4100)
    link.poll_once()
    assert [(e["instanceId"], e["kind"]) for e in seen] == [("max-4200", "started"), ("max-4100", "gone")]
    assert [i["id"] for i in link.instances()] == ["max-4200"]


def test_unreadable_drains_are_skipped(carrier, link):
    window = carrier.add(4100)
    link.instances()
    seen, _ = collect(link)
    for reply in ({"ok": True, "result": "not json"}, {"ok": True, "result": '{"kind": "x"}'}, {"ok": True, "result": "[]", "ran_in": "server"}):
        carrier.then(reply, drains=True)
        link.poll_once()
    carrier.then({"ok": True, "result": json.dumps([7, {"kind": "nonsense"}, {"kind": "dropped", "detail": {"count": True}},
                                                   {"kind": "selection-changed", "detail": "bad"}])}, drains=True)
    link.poll_once()
    assert seen == [{"instanceId": "max-4100", "kind": "selection-changed", "detail": {}}]
    assert link.dropped_events("max-4100") == 0
    window.scene.select(["a1"])
    link.poll_once()
    assert seen[-1]["detail"] == {"ids": ["a1"]}


def test_a_listener_that_fails_does_not_stop_the_others(carrier, link):
    window = carrier.add(4100)
    link.instances()
    link.subscribe(lambda e: 1 / 0)
    seen, off = collect(link)
    window.scene.select(["a1"])
    link.poll_once()
    assert len(seen) == 1
    off()
    window.scene.select(["a2"])
    link.poll_once()
    assert len(seen) == 1


def test_events_are_collected_in_the_background(carrier, make_link):
    window = carrier.add(4100)
    link = make_link(poll_interval_s=0.01, monotonic=time.monotonic)
    arrived = threading.Event()
    link.subscribe(lambda e: arrived.set() if e["kind"] == "selection-changed" else None)
    window.scene.select(["a3"])
    assert arrived.wait(5)
    link.close()


# ----- launch -----


def test_launch_waits_for_the_new_window(carrier, make_link, clock, tmp_path):
    carrier.add(4100)
    asked = []
    checks = []

    def launcher(path):
        asked.append(path)
        return 4300

    def sleep(seconds):
        checks.append(seconds)
        clock.advance(seconds)
        if len(checks) == 3:
            carrier.add(4300, file_name="Opened.max")

    link = make_link(launcher=launcher, sleep=sleep)
    seen, _ = collect(link)
    scene_path = str(tmp_path / "Opened.max")
    info = link.launch(scene_path)
    assert asked == [scene_path]
    assert info == {"id": "max-4300", "pid": 4300, "fileName": "Opened.max", "path": "C:/Projects/Opened.max", "maxVersion": "2026",
                    "renderer": "V-Ray 7", "state": "connected"}
    assert ("max-4300", "started") in [(e["instanceId"], e["kind"]) for e in seen]
    assert ("max-4100", "started") not in [(e["instanceId"], e["kind"]) for e in seen]


def test_launch_takes_the_new_window_when_the_pid_differs(carrier, make_link):
    carrier.add(4100)
    link = make_link(launcher=lambda path: (carrier.add(5555, file_name="Child.max"), 1234)[1])
    assert link.launch("C:/Projects/Child.max")["id"] == "max-5555"


def test_launch_gives_up_in_time(carrier, make_link):
    link = make_link(launch_timeout_s=10)
    with pytest.raises(MaxLaunchError):
        link.launch("C:/Projects/Never.max")


def test_the_real_launcher_needs_max(monkeypatch):
    from sthyra_guard.maxlink import carrier as module

    monkeypatch.setenv("STHYRA_MAX_EXE", "/nonexistent/3dsmax.exe")
    with pytest.raises(MaxLaunchError):
        module.start_max("C:/Projects/A.max")


def test_a_link_with_no_poller_starts_no_thread(carrier, link):
    before = {t.name for t in threading.enumerate()}
    link.subscribe(lambda e: None)
    assert "sthyra-carrier-events" not in {t.name for t in threading.enumerate()} - before
    assert isinstance(link, CarrierMaxLink)
