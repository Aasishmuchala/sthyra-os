import json
import threading

import pytest

from sthyra_max.memory_scene import MemorySceneApi
from sthyra_max.standin import StandInMaxLink
from sthyra_max.standin import faults
from conftest import small_world

SCRIPT = "move all walls"
FREE = [{"code": SCRIPT, "language": "python", "effects": [{"objectId": "a1", "property": "Bump amount", "after": "0.9"}]}]


@pytest.fixture
def link(tmp_path):
    f = tmp_path / "Test.json"
    f.write_text(json.dumps(small_world()))
    return StandInMaxLink([{"id": "max-1", "pid": 4242, "scene_file": str(f), "maxVersion": "2026.2", "renderer": "V-Ray 7"}], FREE)


def test_instances(link):
    [i] = link.instances()
    assert (i.id, i.pid, i.fileName, i.maxVersion, i.renderer, i.state) == ("max-1", 4242, "Test.max", "2026.2", "V-Ray 7", "connected")


def test_call_returns_the_contract_shapes(link):
    r = link.call("max-1", "scene.summary", {})
    assert r.ok and r.value["objectCount"] == 5 and r.error is None and r.undo == "none"
    r = link.call("max-1", "material.assign", {"ids": ["a1"], "material": "Glass"}, undo_label="Sthyra: assign")
    assert r.ok and r.undo == "committed" and r.value == {"before": {"a1": "Concrete"}}
    r = link.call("max-1", "nonsense", {})
    assert not r.ok and r.error.code == "unknown-action"
    r = link.call("max-1", "object.details", {"ids": ["zz"]})
    assert r.error.code == "unknown-object"
    assert link.call("max-1", "material.assign", {"ids": ["a1"]}).error.code == "bad-values"
    assert link.call("nope", "scene.summary", {}).error.code == "gone"


@pytest.mark.parametrize("state,code", [("busy", "busy"), ("dialog-waiting", "dialog"), ("not-responding", "not-responding")])
def test_states_refuse_calls_and_recover(link, state, code):
    events = []
    link.subscribe(events.append)
    faults.set_state(link, "max-1", state)
    assert link.instances()[0].state == state
    r = link.call("max-1", "material.assign", {"ids": ["a1"], "material": "Glass"})
    assert not r.ok and r.error.code == code and r.undo == "none"
    faults.set_state(link, "max-1", "connected")
    assert link.call("max-1", "scene.summary", {}).ok
    assert link.call("max-1", "object.details", {"ids": ["a1"]}).value["rows"][0]["props"]["Material"] == "Concrete"
    assert [e.kind for e in events] == [{"busy": "busy", "dialog-waiting": "dialog", "not-responding": "busy"}[state], "free"]


def test_set_running(link):
    events = []
    link.subscribe(events.append)
    faults.set_running(link, False)
    assert link.instances() == []
    assert link.call("max-1", "scene.summary", {}).error.code == "gone"
    assert link.run_free_script("max-1", "python", "x", undo_label="l").error.code == "gone"
    faults.set_running(link, True)
    assert len(link.instances()) == 1 and link.call("max-1", "scene.summary", {}).ok
    assert [e.kind for e in events] == ["gone", "started"] and events[0].instanceId == "max-1"


def test_fail_next_after_writes(link):
    before = link.call("max-1", "scene.fingerprints", {}).value
    faults.fail_next(link, "material.assign", after_writes=1)
    r = link.call("max-1", "material.assign", {"ids": ["a1", "a2"], "material": "Glass"})
    assert not r.ok and r.error.code == "failed" and r.undo == "cancelled"
    assert link.call("max-1", "scene.fingerprints", {}).value == before
    assert link.call("max-1", "material.assign", {"ids": ["a1", "a2"], "material": "Glass"}).undo == "committed"


def test_fail_next_does_not_leak_to_later_calls(link):
    faults.fail_next(link, "scene.summary", after_writes=5)
    assert link.call("max-1", "scene.summary", {}).ok
    assert link.call("max-1", "material.assign", {"ids": ["a1"], "material": "Glass"}).ok


def test_lose_reply_next(link):
    faults.lose_reply_next(link, "material.assign")
    r = link.call("max-1", "material.assign", {"ids": ["a1"], "material": "Glass"})
    assert not r.ok and r.error.code == "outcome-unknown"
    assert link.call("max-1", "object.details", {"ids": ["a1"]}).value["rows"][0]["props"]["Material"] == "Glass"
    assert link.call("max-1", "material.assign", {"ids": ["a2"], "material": "Glass"}).ok


def test_disturb_changes_the_fingerprint_outside_undo(link):
    before = link.call("max-1", "scene.fingerprints", {"ids": ["a1"]}).value["fingerprints"]["a1"]
    faults.disturb(link, "a1")
    after = link.call("max-1", "scene.fingerprints", {"ids": ["a1"]}).value["fingerprints"]["a1"]
    assert after != before
    assert link.call("max-1", "undo.last", {}).value == {"undone": None}
    assert link.call("max-1", "scene.fingerprints", {"ids": ["a1"]}).value["fingerprints"]["a1"] == after
    with pytest.raises(KeyError):
        faults.disturb(link, "ghost")


def test_free_script_through_the_link(link):
    r = link.run_free_script("max-1", "python", SCRIPT, undo_label="Free Script: walls")
    assert r.ok and r.undo == "committed"
    assert link.call("max-1", "object.details", {"ids": ["a1"]}).value["rows"][0]["props"]["Bump amount"] == "0.9"
    r = link.run_free_script("max-1", "python", "unknown code", undo_label="Free Script: ?")
    assert r.ok and r.undo == "none"
    faults.fail_next(link, "free-script", after_writes=1)
    assert link.run_free_script("max-1", "python", SCRIPT, undo_label="again").undo == "cancelled"


def test_events_from_the_scene(link, tmp_path):
    events = []
    off = link.subscribe(events.append)
    link.scene("max-1").select(["a2"])
    link.call("max-1", "scene.save-as-version", {"path": str(tmp_path / "v2.max")})
    link.call("max-1", "scene.open", {"path": str(tmp_path / "v2.max")})
    link.scene("max-1").reset()
    assert [(e.instanceId, e.kind) for e in events] == [("max-1", k) for k in ("selection-changed", "file-saved", "file-opened", "scene-reset")]
    assert events[0].detail == {"ids": ["a2"]}
    off()
    link.scene("max-1").select(["a1"])
    assert len(events) == 4


def test_launch_adds_an_instance(link, tmp_path):
    events = []
    link.subscribe(events.append)
    info = link.launch(str(tmp_path / "New_Scene.max"))
    assert info.fileName == "New_Scene.max" and info.id != "max-1" and len(link.instances()) == 2
    assert link.call(info.id, "scene.summary", {}).value["objectCount"] == 0
    assert events[-1].kind == "started" and events[-1].instanceId == info.id
    scene_file = tmp_path / "Real.json"
    scene_file.write_text(json.dumps(small_world()))
    assert link.call(link.launch(str(scene_file)).id, "scene.summary", {}).value["objectCount"] == 5


def test_two_windows_are_independent(link, tmp_path):
    other = link.launch(str(tmp_path / "Other.max")).id
    link.call("max-1", "layer.create", {"name": "Only_Here"})
    assert link.call(other, "objects.list", {}).value["layers"] == [{"name": "0", "total": 0}]


def test_scene_object_can_be_given_directly():
    scene = MemorySceneApi(small_world())
    link = StandInMaxLink([{"id": "m", "pid": 1, "scene": scene}])
    link.call("m", "material.assign", {"ids": ["a1"], "material": "Glass"})
    assert scene.get_objects(["a1"])[0]["props"]["Material"] == "Glass"


def test_concurrent_calls_do_not_interleave(link):
    errors = []

    def work(n):
        for _ in range(20):
            r = link.call("max-1", "object.transform", {"ids": ["a1", "a2"], "position": [n, n, n]}, undo_label="t")
            if not r.ok:
                errors.append(r)

    threads = [threading.Thread(target=work, args=(n,)) for n in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert errors == []
    rows = link.call("max-1", "object.details", {"ids": ["a1", "a2"]}).value["rows"]
    assert rows[0]["props"]["Position"] == rows[1]["props"]["Position"]


def test_no_guard_import():
    import sthyra_max, pathlib, re
    root = pathlib.Path(sthyra_max.__file__).parent
    assert not [p for p in root.rglob("*.py") if re.search(r"(import|from) sthyra_guard", p.read_text())]


def test_outside_connections_are_blocked():
    import socket
    s = socket.socket()
    try:
        with pytest.raises(OSError):
            s.connect(("93.184.216.34", 80))
    finally:
        s.close()
