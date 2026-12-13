import json
import threading

import pytest

import sthyra_max.entry as entry
from sthyra_max import events
from sthyra_max.events import DROPPED, EventQueue
from sthyra_max.memory_scene import MemorySceneApi
from conftest import small_world


@pytest.fixture(autouse=True)
def _fresh_binding():
    """Each test starts and ends with nothing bound and nothing queued."""
    def clear():
        if entry._stop_listening is not None:
            entry._stop_listening()
        entry._stop_listening = None
        entry._bound = None
        events.drain()

    clear()
    yield
    clear()


def test_drain_returns_oldest_first_and_clears():
    q = EventQueue()
    q.push("selection-changed", {"ids": ["a1"]})
    q.push("file-saved", {"fileName": "v.max"})
    assert q.drain() == [{"kind": "selection-changed", "detail": {"ids": ["a1"]}},
                         {"kind": "file-saved", "detail": {"fileName": "v.max"}}]
    assert q.drain() == []


def test_full_queue_drops_the_oldest_and_counts_them_in_the_next_drain():
    q = EventQueue(limit=3)
    for n in range(5):
        q.push("selection-changed", {"ids": [str(n)]})
    got = q.drain()
    assert got[0] == {"kind": DROPPED, "detail": {"count": 2}}
    assert [e["detail"]["ids"] for e in got[1:]] == [["2"], ["3"], ["4"]]
    q.push("scene-reset", {})
    assert q.drain() == [{"kind": "scene-reset", "detail": {}}]


def test_limit_must_hold_one_event():
    for bad in (0, -1, True, 2.5, "3"):
        with pytest.raises(ValueError):
            EventQueue(limit=bad)


def test_many_threads_lose_nothing_but_what_is_counted():
    q = EventQueue(limit=500)
    collected = []

    def push(t):
        for n in range(400):
            q.push("selection-changed", {"ids": [f"{t}-{n}"]})

    def drainer(stop):
        while not stop.is_set():
            collected.extend(q.drain())

    stop = threading.Event()
    d = threading.Thread(target=drainer, args=(stop,))
    d.start()
    pushers = [threading.Thread(target=push, args=(t,)) for t in range(8)]
    for p in pushers:
        p.start()
    for p in pushers:
        p.join()
    stop.set()
    d.join()
    collected.extend(q.drain())
    dropped = sum(e["detail"]["count"] for e in collected if e["kind"] == DROPPED)
    kept = [e for e in collected if e["kind"] != DROPPED]
    assert len(kept) + dropped == 8 * 400
    assert len({e["detail"]["ids"][0] for e in kept}) == len(kept)
    # Each thread's own events stay in the order it pushed them.
    for t in range(8):
        mine = [int(e["detail"]["ids"][0].split("-")[1]) for e in kept if e["detail"]["ids"][0].startswith(f"{t}-")]
        assert mine == sorted(mine)


def test_details_become_plain_json():
    q = EventQueue()
    q.push("selection-changed", {"ids": ("a1",), "when": object()})
    q.push("file-saved", {"gamma": float("nan")})
    q.push("file-opened", "not a dict")
    q.push("scene-reset", None)
    got = q.drain()
    assert got[0]["detail"]["ids"] == ["a1"] and isinstance(got[0]["detail"]["when"], str)
    assert [e["detail"] for e in got[1:]] == [{}, {}, {}]
    json.dumps(got, allow_nan=False)


def test_a_pushed_detail_cannot_be_changed_afterwards():
    q = EventQueue()
    detail = {"ids": ["a1"]}
    q.push("selection-changed", detail)
    detail["ids"].append("a2")
    assert q.drain()[0]["detail"] == {"ids": ["a1"]}


def test_bind_queues_the_bound_scenes_events(tmp_path):
    scene = MemorySceneApi(small_world())
    entry.bind(scene)
    scene.select(["a2", "ghost"])
    reply = json.loads(entry.run_action(json.dumps({"v": 1, "action": "scene.save-as-version", "values": {"path": str(tmp_path / "v.max")}})))
    assert reply["ok"]
    scene.open(str(tmp_path / "v.max"))
    scene.reset()
    got = events.drain()
    assert [e["kind"] for e in got] == ["selection-changed", "file-saved", "file-opened", "scene-reset"]
    assert got[0]["detail"] == {"ids": ["a2"]} and got[1]["detail"]["fileName"] == "v.max"
    assert events.drain() == []


def test_binding_another_scene_stops_the_first():
    first, second = MemorySceneApi(small_world()), MemorySceneApi(small_world())
    entry.bind(first)
    entry.bind(second)
    first.select(["a1"])
    assert events.drain() == []
    second.select(["a3"])
    assert events.drain() == [{"kind": "selection-changed", "detail": {"ids": ["a3"]}}]


def test_the_scene_keeps_its_other_listeners():
    scene = MemorySceneApi(small_world())
    seen = []
    scene.on("selection-changed", seen.append)
    entry.bind(scene)
    scene.select(["a1"])
    assert seen == [{"ids": ["a1"]}] and len(events.drain()) == 1


def test_a_scene_that_cannot_report_events_still_binds():
    class Deaf(MemorySceneApi):
        def on(self, kind, callback):
            if kind == "selection-changed":
                raise RuntimeError("no callbacks here")
            return super().on(kind, callback)

    scene = Deaf(small_world())
    side = entry.bind(scene)
    assert side.scene is scene
    assert json.loads(entry.run_action(json.dumps({"v": 1, "action": "scene.dirty", "values": {}})))["ok"]
    scene.select(["a1"])
    scene.reset()
    assert [e["kind"] for e in events.drain()] == ["scene-reset"]


def test_drain_is_json_text_the_carrier_can_carry():
    scene = MemorySceneApi(small_world())
    entry.bind(scene)
    scene.select(["a1"])
    text = json.dumps(events.drain(), allow_nan=False)
    assert json.loads(text) == [{"kind": "selection-changed", "detail": {"ids": ["a1"]}}]


def test_the_emitter_is_unchanged():
    emitter = events.EventEmitter()
    seen = []
    off = emitter.on("file-saved", seen.append)
    emitter.emit("file-saved", {"fileName": "a.max"})
    off()
    emitter.emit("file-saved", {"fileName": "b.max"})
    assert seen == [{"fileName": "a.max"}]
    with pytest.raises(ValueError):
        emitter.on("nonsense", seen.append)
