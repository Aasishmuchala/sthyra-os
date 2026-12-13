"""The sample world onto disk (C5, C6), loaded back as a Guard; and the kernel's members on it."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fakes import FakeMaxLink, row

from sthyra_guard import registry
from sthyra_guard.areas._stubs import NOT_BUILT, not_built_handler
from sthyra_guard.clock import FixedClock, iso_from_ms, ms_from_iso
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel, locked_targets, not_found
from sthyra_guard.world import WorldScene, create_world, load_guard, open_guard, read_world, shift_timestamps, world_options

NOW = "2026-12-09T10:00:00.000Z"


def _world_state(contract_dir: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    world = read_world(contract_dir)
    state = world["state"]
    state.pop("scene")
    return world, state


# ---------------------------------------------------------------- the world on disk
def test_a_new_world_holds_the_sample_state(world: GuardKernel, contract_dir: Path) -> None:
    _, expected = _world_state(contract_dir)
    for key, value in expected.items():
        assert world.state[key] == value, key
    assert set(world.state) >= set(expected)


def test_history_is_the_worlds_per_project_oldest_first(world: GuardKernel, contract_dir: Path) -> None:
    source, _ = _world_state(contract_dir)
    for project in world.state["projects"]:
        wanted = [e for e in source["history"] if e["projectId"] == project["id"]]
        assert world.store.read_history(project["id"]) == wanted


def test_the_c6_files_are_written(world: GuardKernel) -> None:
    config = world.config
    folder = config.stand_in_dir / "projects" / "veranza"
    root = folder / ".sthyra"
    for rel in ("project.json", "rules.json", "locked-set.json", "conversation/messages.jsonl", "conversation/plans.json", "spend/2026-12.json"):
        assert (root / rel).is_file(), rel
    for change in (c for c in world.state["changes"] if c["projectId"] == "veranza"):
        assert (root / "changes" / change["id"] / "change.json").is_file()
    for record in (r for r in world.state["records"] if r["projectId"] == "veranza"):
        assert (root / "changes" / record["changeId"] / "record.json").is_file()
    for session in (s for s in world.state["sessions"] if s["projectId"] == "veranza"):
        assert (root / "sessions" / f"{session['id']}.json").is_file()
    history = sorted(p.name for p in (root / "history").iterdir())
    assert history and all(name.startswith("seat-0") and name.endswith(".jsonl") for name in history)
    index = json.loads((folder / "Scenes" / "_sthyra_recovery" / "index.json").read_text())
    assert [p["id"] for p in index["points"]] == [p["id"] for p in world.state["recoveryPoints"] if p["projectId"] == "veranza"]
    registry = json.loads((config.workstation_dir / "projects.json").read_text())
    assert [r["id"] for r in registry["projects"]] == ["veranza", "alder", "birchfield", "cedar"]
    for name in ("settings", "seats", "connectors", "extensions", "standards"):
        assert (config.workstation_dir / f"{name}.json").is_file(), name


def test_the_locked_set_file_names_the_locked_objects(world: GuardKernel, contract_dir: Path) -> None:
    scene = read_world(contract_dir)["state"]["scene"]
    locked = [o for o in scene if o["projectId"] == "veranza" and o["locked"]]
    data = json.loads((world.config.stand_in_dir / "projects" / "veranza" / ".sthyra" / "locked-set.json").read_text())
    assert len(data["objects"]) == len(locked) == 312
    first = locked[0]
    assert data["objects"][first["id"]] == {"name": first["name"], "fingerprint": first["fingerprint"]}
    assert data["meta"] == world.state["lockedSets"]["veranza"]
    assert world.locked_count("veranza") == 312


def test_a_restart_loads_the_same_guard(world: GuardKernel) -> None:
    world.store.append_history({"projectId": "cedar", "kind": "rule", "summary": "A line before the restart."})
    world.state["theme"] = "dark"
    world.persist()
    again = load_guard(world.config, clock=FixedClock.at(NOW))
    assert again.state == world.state
    for project in world.state["projects"]:
        assert again.store.read_history(project["id"]) == world.store.read_history(project["id"])


def test_list_order_survives_a_restart(world: GuardKernel) -> None:
    order = [c["id"] for c in world.state["changes"]]
    assert order != sorted(order), "the sample's order is not sorted, so a sorted load would show"
    again = load_guard(world.config, clock=FixedClock.at(NOW))
    assert [c["id"] for c in again.state["changes"]] == order


def test_removed_items_do_not_come_back(world: GuardKernel) -> None:
    quote = world.state["quotes"][0]
    world.state["quotes"] = []
    world.persist()
    again = load_guard(world.config, clock=FixedClock.at(NOW))
    assert again.state["quotes"] == []
    assert not (world.stores.folder_of(quote["projectId"]) / ".sthyra" / "quotes" / f"{quote['id']}.json").exists()


def test_new_state_keys_and_removed_areas_survive_a_restart_as_they_are(world: GuardKernel) -> None:
    world.state["holdingScans"] = {"h-1": "waiting"}
    world.state["areas"]["film"] = {"apps": []}
    del world.state["areas"]["delivery"]
    world.persist()
    again = load_guard(world.config, clock=FixedClock.at(NOW))
    assert again.state["holdingScans"] == {"h-1": "waiting"}
    assert again.state["areas"]["film"] == {"apps": []}
    assert "delivery" not in again.state["areas"]


def test_timestamps_move_with_the_worlds_now(config: GuardConfig, contract_dir: Path) -> None:
    later = "2027-01-15T08:30:00.000Z"
    kernel = create_world(config, clock=FixedClock.at(later), options={"now": later}, scene_sink=None)
    _, original = _world_state(contract_dir)
    offset = ms_from_iso(later) - ms_from_iso(NOW)
    p0 = original["projects"][0]
    assert kernel.state["projects"][0]["lastActivityAt"] == iso_from_ms(ms_from_iso(p0["lastActivityAt"]) + offset)
    assert kernel.state["projects"][0]["name"] == p0["name"]
    assert kernel.now() == later
    assert (kernel.config.stand_in_dir / "projects" / "veranza" / ".sthyra" / "spend" / "2027-01.json").is_file()
    assert kernel.state["spendLines"] == original["spendLines"]


def test_shift_timestamps_touches_only_iso_strings() -> None:
    value = {"at": "2026-12-09T10:00:00.000Z", "text": "at 10:00", "id": "2026", "n": [["2026-12-09T09:00:00.000Z"]]}
    shift_timestamps(value, 60_000)
    assert value == {"at": "2026-12-09T10:01:00.000Z", "text": "at 10:00", "id": "2026", "n": [["2026-12-09T09:01:00.000Z"]]}


def test_world_options_are_checked() -> None:
    assert world_options({"now": NOW, "applyStepMs": 0, "failAreas": ["scene"], "setupComplete": False, "initialTheme": "dark", "latencyMs": 5}) == {
        "now": NOW,
        "applyStepMs": 0,
        "failAreas": ["scene"],
        "setupComplete": False,
        "initialTheme": "dark",
    }
    for bad in ({"now": "yesterday"}, {"applyStepMs": True}, {"failAreas": "scene"}, {"setupComplete": "no"}, {"initialTheme": "blue"}, []):
        with pytest.raises(GuardError):
            world_options(bad)


def test_options_shape_the_new_world(config: GuardConfig) -> None:
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "initialTheme": "dark", "setupComplete": False, "applyStepMs": 0}, scene_sink=None)
    assert kernel.state["theme"] == "dark"
    assert "setup" not in kernel.state["areas"]
    assert kernel.apply_step_ms == 0
    assert kernel.world_created is True


def test_the_scene_goes_to_the_sink(config: GuardConfig, contract_dir: Path) -> None:
    received: list[WorldScene] = []
    create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=received.append)
    (scene,) = received
    assert len(scene.scene) == len(read_world(contract_dir)["state"]["scene"])
    assert [w["id"] for w in scene.max_windows][:2] == ["mw-01", "mw-02"]
    assert len(scene.free_scripts) == 3
    assert scene.folders["veranza"] == config.stand_in_dir / "projects" / "veranza"


def test_a_first_start_with_the_carrier_has_no_sample_projects(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "carrier", mode="carrier", contract_dir=contract_dir)
    kernel = open_guard(config, clock=FixedClock.at(NOW))
    assert kernel.state["projects"] == [] and kernel.state["changes"] == []
    assert [s["id"] for s in kernel.state["seats"]] == ["seat-01"]
    assert kernel.state["roles"] and all(k["present"] is False for k in kernel.state["keys"])
    kernel.state["theme"] = "dark"
    kernel.persist()
    assert open_guard(config, clock=FixedClock.at(NOW)).state["theme"] == "dark"


def test_a_first_start_with_the_stand_in_writes_the_world(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "stand-in", mode="stand-in", contract_dir=contract_dir)
    kernel = open_guard(config, clock=FixedClock.at(NOW))
    assert [p["id"] for p in kernel.state["projects"]] == ["veranza", "alder", "birchfield", "cedar"]
    kernel.state["projects"][0]["name"] = "Renamed"
    kernel.persist()
    assert open_guard(config, clock=FixedClock.at(NOW)).state["projects"][0]["name"] == "Renamed"


# ---------------------------------------------------------------- the kernel
def test_areas_made_on_first_use(world: GuardKernel) -> None:
    for name in ("removedObjects", "sceneEdits", "restoreTakenOut"):
        assert name not in world.state["areas"]
    edits = world.scene_edits()
    assert edits == [] and world.state["areas"]["sceneEdits"] is edits
    world.record_scene_edit({"projectId": "veranza", "kind": "add", "objectId": "obj-1"})
    assert world.state["areas"]["sceneEdits"] == [{"projectId": "veranza", "kind": "add", "objectId": "obj-1", "seq": 1}]
    assert world.area("removedObjects", list) == []


def test_project_and_lookups_answer_the_sample_sentences(world: GuardKernel) -> None:
    assert world.project("veranza")["name"] == "Trifecta Veranza"
    with pytest.raises(GuardError) as e:
        world.project("nope")
    assert (e.value.code, e.value.message) == ("not-found", "There is no Project with the id nope.")
    with pytest.raises(GuardError) as e:
        world.change("chg-9999")
    assert e.value.message == "There is no Change chg-9999."
    with pytest.raises(GuardError) as e:
        world.quote_of("q-9999")
    assert e.value.message == "There is no Quote q-9999."
    with pytest.raises(GuardError) as e:
        not_found(world, "Workflow", "wf-9")
    assert e.value.message == "There is no Workflow wf-9."


def test_person_is_the_current_seats(world: GuardKernel) -> None:
    assert world.person() == {"seatId": "seat-01", "name": "Meera"}


def test_require_not_archived(world: GuardKernel) -> None:
    world.state["projects"][3]["archived"] = True
    with pytest.raises(GuardError) as e:
        world.require_not_archived("cedar")
    assert e.value.code == "project-archived"
    assert e.value.message == "Cedar Row is archived. Bring it back before asking for work in it."


def test_max_problems_read_the_windows(world: GuardKernel) -> None:
    assert world.max_connection("veranza") == "connected"
    assert world.max_problem("veranza") is None
    assert world.max_problem("alder")["code"] == "max-busy"
    assert world.max_problem("cedar") == {"code": "max-not-connected", "reason": "3ds Max is not connected. Cedar Row has no Attached Scene."}
    world.state["maxRunning"] = False
    assert world.instances_view() == []
    with pytest.raises(GuardError) as e:
        world.require_max("veranza")
    assert e.value.code == "max-unavailable"
    assert e.value.details == {"refusalCode": "max-not-connected"}
    assert e.value.message == "3ds Max is not running. Open it, then ask again."


def test_max_status_view(world: GuardKernel) -> None:
    status = world.max_status_view("veranza")
    assert status["connection"] == "connected"
    assert status["maxRunning"] is True
    assert [i["id"] for i in status["instances"]] == [w["id"] for w in world.state["maxWindows"]]
    assert status["instances"][2]["inProject"] is False


def test_session_is_made_when_missing(world: GuardKernel) -> None:
    world.state["sessions"] = [s for s in world.state["sessions"] if s["projectId"] != "cedar"]
    counter = world.state["counters"]["other"]
    session = world.session("cedar")
    assert session["id"] == f"session-{counter:04d}"
    assert session["startedAt"] == NOW and session["state"] == "active"
    assert world.session("cedar") is session


def test_say_task_touch_and_events(world: GuardKernel) -> None:
    seen: list[dict[str, Any]] = []
    stop = world.subscribe(seen.append)
    message = world.say("veranza", {"kind": "guard"}, [{"type": "text", "text": "Hello."}])
    assert message["id"] == "msg-1000" and world.state["messages"][-1] is message
    task = world.task.add({"projectId": "veranza", "title": "T", "role": None, "link": {"kind": "change", "id": "chg-0147"}})
    assert world.state["tasks"][0] is task and world.state["taskChange"][task["id"]] == "chg-0147"
    world.task.update(task["id"], {"state": "done"})
    world.touch("veranza", "Did a thing")
    stop()
    world.touch("veranza", "Not heard")
    assert seen == [
        {"topic": "conversation", "projectId": "veranza"},
        {"topic": "tasks", "projectId": "veranza"},
        {"topic": "tasks", "projectId": "veranza"},
        {"topic": "projects", "projectId": "veranza"},
    ]
    with pytest.raises(GuardError):
        world.task.update("task-nope", {})


def test_sync_tasks_follows_the_change(world: GuardKernel) -> None:
    change = world.change("chg-0147")
    task = world.task.add({"projectId": "veranza", "title": change["title"], "role": change["role"], "link": {"kind": "change", "id": change["id"]}})
    for state, detail in (("awaiting-verdict", "Waiting for Keep or Reverse"), ("kept", "Kept"), ("rejected", "Rejected. Nothing changed in the scene.")):
        world.sync_tasks({**change, "state": state})
        assert task["detail"] == detail
    world.sync_tasks({**change, "state": "applying", "applyProgress": {"step": 1, "of": 3, "label": "Assigning"}})
    assert task["progress"] == 0.25 and task["detail"] == "Assigning"


def test_record_refusal_writes_history_and_touches(world: GuardKernel) -> None:
    refusal = {"code": "locked-set", "reason": "A is in the Locked Set.", "objectNames": ["A"]}
    world.record_refusal("veranza", refusal, {"person": world.person(), "role": "material", "level": "change"}, "a move")
    last = world.store.read_history("veranza")[-1]
    assert (last["kind"], last["summary"], last["role"], last["level"]) == ("refusal", "A is in the Locked Set.", "material", "change")
    assert world.project("veranza")["lastActivityText"] == "Refused by the Guard: a move"


def test_submit_and_quote_wait_for_their_hooks(world: GuardKernel) -> None:
    world._submit = None
    world._quote = None
    # Not a GuardError: a kernel without its submit path is the Guard's own fault (C2's "could not finish").
    with pytest.raises(RuntimeError):
        world.submit({"projectId": "veranza"})
    with pytest.raises(RuntimeError):
        world.quote({"projectId": "veranza"})
    world.install_submit(lambda k, request: {"status": "done", "level": "look", "rows": []})
    assert world.submit({})["status"] == "done"


def test_listeners_and_registered_requests(world: GuardKernel) -> None:
    changes: list[str] = []
    stop = world.on_change(lambda c: changes.append(c["id"]))
    world.notify_change({"id": "chg-1"})
    stop()
    world.notify_change({"id": "chg-2"})
    assert changes == ["chg-1"]
    world.register_requests("Free Script", [{"id": "r1", "projectId": "veranza", "label": "L", "run": lambda: []}])
    assert world.registered[0]["group"] == "Free Script"


def test_mark_orders_ids(world: GuardKernel) -> None:
    world.mark("rp-1")
    world.mark("chg-1")
    assert world.state["sequence"] == {"rp-1": 1, "chg-1": 2}


def test_reply_answers_a_copy(world: GuardKernel) -> None:
    project = world.reply(lambda: world.project("veranza"))
    project["name"] = "changed"
    assert world.project("veranza")["name"] == "Trifecta Veranza"


def test_guard_facade_calls_other_methods(world: GuardKernel) -> None:
    with registry.overriding("library.folders", lambda k: [{"id": "lf-1"}]):
        assert world.guard().library.folders() == [{"id": "lf-1"}]
    with registry.overriding("library.folders", not_built_handler):
        with pytest.raises(GuardError) as e:
            world.guard().library.folders()
    assert e.value.message == NOT_BUILT


def test_fail_areas_make_a_member_not_answer(config: GuardConfig) -> None:
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "failAreas": ["scene", "tools"]}, scene_sink=None)
    with registry.overriding("scene.objects", lambda k, pid, query=None: {"rows": []}):
        with pytest.raises(GuardError) as e:
            kernel.call("scene.objects", ["veranza"])
        assert e.value.message == "The Guard did not answer."
        with pytest.raises(GuardError):
            kernel.guard().scene.objects("veranza")
    with registry.overriding("tools.checkDecision", lambda k, change_id: {"changeId": change_id, "state": "kept"}):
        assert kernel.call("tools.checkDecision", ["chg-0147"]) == {"changeId": "chg-0147", "state": "kept"}


# ---------------------------------------------------------------- the scene through the Max link
def _linked(world: GuardKernel) -> FakeMaxLink:
    link = FakeMaxLink()
    rows = [row(f"fk-{n:04d}", f"Object_{n}", "ARCH") for n in range(1, 1201)]
    rows[0]["props"]["Bump amount"] = "0.3"
    locked_id = next(iter(world.state["lockedObjects"]["veranza"]))
    rows.append(row(locked_id, "Locked_One", "ARCH_Structure"))
    link.add_window("mw-01", rows)
    world.max_link = link
    return link


def test_objects_are_read_through_the_max_link_in_pages(world: GuardKernel) -> None:
    link = _linked(world)
    objects = world.objects("veranza")
    assert len(objects) == 1201
    assert link.count("objects.list") == 3, "1,201 objects in pages of at most 500"
    locked_id = next(iter(world.state["lockedObjects"]["veranza"]))
    locked = next(o for o in objects if o["id"] == locked_id)
    assert locked["locked"] is True and locked["fingerprint"] == world.state["lockedObjects"]["veranza"][locked_id]["fingerprint"]
    assert objects[0] == {
        "id": "fk-0001",
        "projectId": "veranza",
        "name": "Object_1",
        "layer": "ARCH",
        "locked": False,
        "kind": "geometry",
        "origin": "modelled",
        "fingerprint": None,
        "props": {"Material": "None", "Layer": "ARCH", "Position": "0, 0, 0", "Bump amount": "0.3"},
    }


def test_the_last_scene_read_stands_while_max_is_gone(world: GuardKernel) -> None:
    link = _linked(world)
    assert len(world.objects("veranza")) == 1201
    link.gone = True
    assert len(world.objects("veranza")) == 1201
    assert world.objects("cedar") == []


def test_scene_object_and_live_items(world: GuardKernel) -> None:
    link = _linked(world)
    assert world.scene_object("veranza", "fk-0001")["name"] == "Object_1"
    assert link.count("object.details") == 1 and link.count("objects.list") == 0
    with pytest.raises(GuardError) as e:
        world.scene_object("veranza", "obj-none")
    assert e.value.message == "There is no object obj-none in this Project's scene."
    change = {
        "projectId": "veranza",
        "kind": "set-property",
        "items": [
            {"objectId": "fk-0001", "objectName": "Object_1", "property": "Bump amount", "before": "0.1", "after": "0.5", "locked": False},
            {"objectId": "obj-gone", "objectName": "Gone", "property": "Bump amount", "before": "0.1", "after": "0.5", "locked": False},
        ],
    }
    live = world.live_items(change)
    assert live[0]["before"] == "0.3" and live[1] == change["items"][1]
    view = world.change_view({**change, "standingApproval": None})
    assert view["standingApproval"] == {"eligible": True, "reason": None}


def test_locked_targets_reads_the_lock_live(world: GuardKernel) -> None:
    _linked(world)
    locked_id = next(iter(world.state["lockedObjects"]["veranza"]))
    change = {
        "projectId": "veranza",
        "kind": "transform",
        "items": [{"objectId": locked_id, "objectName": "Locked_One", "property": "Position", "before": "0, 0, 0", "after": "1, 0, 0", "locked": False}],
    }
    assert locked_targets(world, change) == ["Locked_One"]


def test_add_objects_takes_ids_from_the_counter(world: GuardKernel) -> None:
    counter = world.state["counters"]["other"]
    count = world.project("cedar")["objectCount"]
    added = world.add_objects("cedar", [{"name": "Tree_01", "layer": "Sthyra_Planting", "material": "Leaves"}, {"name": "Tree_02", "layer": "Sthyra_Planting", "kind": "helper"}])
    assert [o["id"] for o in added] == [f"obj-{counter:04d}", f"obj-{counter + 1:04d}"]
    assert added[0]["props"] == {"Material": "Leaves", "Layer": "Sthyra_Planting", "Position": "0, 0, 0", "Rotation": "0, 0, 0", "Scale": "100, 100, 100"}
    assert added[1]["kind"] == "helper" and added[1]["origin"] == "merged-asset"
    assert [o["id"] for o in world.objects("cedar")] == [o["id"] for o in added]
    assert world.scene_edits()[-1]["objectId"] == added[1]["id"]
    if count is not None:
        assert world.project("cedar")["objectCount"] == count + 2


# ---------------------------------------------------------------- the lock
def test_unlocked_lets_another_thread_in(world: GuardKernel) -> None:
    order: list[str] = []
    entered = threading.Event()

    def other() -> None:
        with world.lock:
            order.append("other")

    with world.lock:
        with world.lock:
            thread = threading.Thread(target=other)
            thread.start()
            time.sleep(0.05)
            assert order == [], "the other thread waits while the lock is held"
            with world.unlocked():
                thread.join(2)
                entered.set()
            assert world.lock.depth == 2
    assert order == ["other"] and entered.is_set()


def test_wait_lets_the_lock_go(world: GuardKernel) -> None:
    got_in = threading.Event()

    def other() -> None:
        with world.lock:
            got_in.set()

    with world.lock:
        thread = threading.Thread(target=other)
        thread.start()
        world.wait(100)
        assert got_in.is_set()
    thread.join(2)
