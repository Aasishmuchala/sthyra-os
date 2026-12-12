"""3ds Max windows, sessions and `demo.*` (core/max_area.py), and the stand-in's wiring (world/scene_wiring.py)."""

from __future__ import annotations

import json
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"
PODIUM = "obj-vz-0007"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def look(k: GuardKernel, project_id: str = "veranza") -> dict[str, Any]:
    return call(k, "tools.submit", {"projectId": project_id, "role": "material", "requestKind": "typed-action", "action": "selection.read"})


def standin(k: GuardKernel) -> Any:
    return k.max_link.standin  # type: ignore[union-attr]


def answer(k: GuardKernel, window: str, action: str = "scene.summary") -> dict[str, Any]:
    """What the stand-in answers a C4 call, as the Guard sees it (C3 dicts)."""
    return k.max_link.call(window, action, {})  # type: ignore[union-attr]


# ---------------------------------------------------------------- the wiring
def test_each_window_has_its_scene_file_and_the_link_answers_as_c3_says(k: GuardKernel) -> None:
    root = k.config.stand_in_dir / "max"
    manifest = json.loads((root / "max.json").read_text(encoding="utf-8"))
    assert [i["id"] for i in manifest["instances"]] == ["mw-01", "mw-02", "mw-03", "mw-04", "mw-05", "mw-06"]
    assert len(manifest["freeScripts"]) == 3
    veranza = json.loads((root / "scenes" / "mw-01.json").read_text(encoding="utf-8"))
    assert len(veranza["objects"]) == 4812
    assert {"Terracotta_Ribbed_Red", "Travertine_Veranza_01"} <= {m["name"] for m in veranza["materials"]}
    summary = answer(k, "mw-01")
    assert summary["ok"] is True and summary["error"] is None and summary["undo"] == "none"
    assert summary["value"]["fileName"] == "Veranza_Tower_A_v14.max"
    assert {i["id"] for i in k.max_link.instances()} == {"mw-01", "mw-02", "mw-03", "mw-04", "mw-05", "mw-06"}  # type: ignore[union-attr]


def test_a_window_the_world_calls_busy_answers_busy_yet_its_scene_is_listed(k: GuardKernel) -> None:
    busy = answer(k, "mw-05")
    assert busy["ok"] is False and busy["error"]["code"] == "busy"
    assert len(k.objects("alder")) == 8
    assert call(k, "max.status", "alder")["connection"] == "busy"


def test_the_selection_is_the_guards_record_at_load(k: GuardKernel) -> None:
    ids = standin(k).scene("mw-01").selection()
    names = [o["name"] for o in k.objects("veranza") if o["id"] in ids]
    assert sorted(names) == sorted(k.state["maxStatus"]["veranza"]["selection"]["names"])


def test_recorded_fingerprints_are_kept_and_missing_ones_filled(config: GuardConfig) -> None:
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})
    check = call(k, "lockedSet.check", "birchfield")
    assert check["result"] == "differs"
    assert check["differing"] == [{"objectId": "obj-bf-0008", "objectName": "Chimney_Stack", "what": "Position"}]
    k.state["lockedObjects"]["veranza"][PODIUM]["fingerprint"] = None
    k.persist()
    again = load_guard(config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert again.state["lockedObjects"]["veranza"][PODIUM]["fingerprint"].startswith("Position=41200, 8650, 0|")


def test_a_world_with_no_scene_has_no_max_link(config: GuardConfig) -> None:
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
    assert k.max_link is None


def test_in_stand_in_mode_the_scene_outlives_a_restart(config: GuardConfig) -> None:
    serve = GuardConfig(data_dir=config.data_dir, mode="stand-in", contract_dir=config.contract_dir)
    k = create_world(serve, clock=FixedClock.at(NOW), options={"now": NOW})
    request = {"projectId": "veranza", "role": "material", "requestKind": "typed-action", "action": "material.create", "values": {"name": "Kept_Material"}}
    assert call(k, "tools.submit", request)["status"] == "done"
    k.persist()
    again = load_guard(serve, clock=FixedClock.at(NOW))
    assert again.max_link.call("mw-01", "material.details", {"name": "Kept_Material"})["ok"] is True  # type: ignore[union-attr]


# ---------------------------------------------------------------- demo.*
def test_set_max_connection_reaches_the_stand_in(k: GuardKernel) -> None:
    for state, code, refusal in (
        ("busy", "busy", "max-busy"),
        ("dialog-waiting", "dialog", "max-dialog"),
        ("not-responding", "not-responding", "max-not-responding"),
    ):
        call(k, "demo.setMaxConnection", "veranza", state)
        assert answer(k, "mw-01")["error"]["code"] == code
        assert look(k)["refusal"]["code"] == refusal
    call(k, "demo.setMaxConnection", "veranza", "connected")
    assert answer(k, "mw-01")["ok"] is True
    assert look(k)["status"] == "done"
    assert k.state["maxStatus"]["veranza"]["interrupted"] is True  # not responding interrupted the session
    assert rejected(k, "demo.setMaxConnection", "veranza", "asleep").code == "invalid-input"
    assert rejected(k, "demo.setMaxConnection", "cedar", "busy").code == "invalid-state"


def test_busy_text_is_kept_and_the_samples_text_is_the_default(k: GuardKernel) -> None:
    status = call(k, "demo.setMaxConnection", "veranza", "busy")
    assert status["busyText"] == "Saving the scene."
    assert call(k, "max.status", "alder")["busyText"] == "Rendering camera C02."


def test_max_closing_interrupts_every_attached_session_and_opening_frees_every_window(k: GuardKernel) -> None:
    call(k, "demo.setMaxRunning", False)
    assert call(k, "max.instances") == []
    assert answer(k, "mw-01")["error"]["code"] == "gone"
    for project_id in ("veranza", "alder", "birchfield"):
        assert k.session(project_id)["state"] == "interrupted"
    assert rejected(k, "session.resume", "veranza").code == "max-unavailable"
    call(k, "demo.setMaxRunning", True)
    assert answer(k, "mw-05")["ok"] is True  # alder's window comes back connected
    resumed = call(k, "session.resume", "veranza")
    assert resumed["standingApprovals"] == []
    assert resumed["state"] == "active"
    assert call(k, "max.status", "veranza")["interrupted"] is False


def test_disturb_moves_the_locked_object_in_3ds_max_and_marks_it(k: GuardKernel) -> None:
    call(k, "demo.disturbLockedObject", "veranza")
    moved = standin(k).scene("mw-01").get_objects([PODIUM])[0]
    assert moved["props"]["Position"] == "41200.01, 8650, 0"
    edit = k.scene_edits()[-1]
    assert (edit["kind"], edit["objectId"], edit["before"]) == ("write", PODIUM, "41200, 8650, 0")
    assert rejected(k, "demo.disturbLockedObject", "cedar").code == "invalid-state"


def test_scene_lock_is_the_samples(k: GuardKernel) -> None:
    status = call(k, "demo.setSceneLock", "veranza", True)
    assert status["sceneLock"] == {"person": {"seatId": "seat-02", "name": "Dev"}, "workstation": "WS-02", "since": NOW}
    assert call(k, "demo.setSceneLock", "veranza", False)["sceneLock"] is None


# ---------------------------------------------------------------- attach, detach, launch
def test_attach_starts_with_nothing_selected_in_3ds_max_too(k: GuardKernel) -> None:
    standin(k).scene("mw-02").select([])
    status = call(k, "max.attach", "cedar", "Cedar_Row_Massing_v02.max")
    assert status["attachedScene"]["fileName"] == "Cedar_Row_Massing_v02.max"
    assert status["selection"] == {"count": 0, "names": []}
    assert standin(k).scene("mw-02").selection() == []
    session = call(k, "session.get", "cedar")
    assert session["recoveryPoint"]["fileName"] == "Cedar_Row_Massing_v02_recovery_01.max"
    assert look(k, "cedar") == {"status": "done", "level": "look", "rows": []}


def test_attach_refusals_are_the_samples(k: GuardKernel) -> None:
    assert rejected(k, "max.attach", "cedar", "Nowhere.max").code == "not-found"
    assert rejected(k, "max.attach", "veranza", "Cedar_Row_Massing_v02.max").code == "invalid-state"
    assert rejected(k, "max.attach", "cedar", "Veranza_Podium_Landscape_v06.max").code == "scene-open-elsewhere"
    assert rejected(k, "max.attach", "cedar", "Untitled_test_scene.max").code == "scene-not-in-project"
    assert call(k, "max.attach", "cedar", "Untitled_test_scene.max", {"linkScene": True})["connection"] == "connected"


def test_detach_ends_the_session(k: GuardKernel) -> None:
    status = call(k, "max.detach", "birchfield")
    assert status["attachedScene"] is None
    assert status["connection"] == "not-connected"
    assert k.project("birchfield")["objectCount"] is None
    assert look(k, "birchfield")["refusal"]["code"] == "no-attached-scene"
    assert rejected(k, "max.detach", "birchfield").code == "invalid-state"


def test_launch_opens_a_window_the_stand_in_answers(k: GuardKernel) -> None:
    window = call(k, "max.launch", "veranza", "ex-vz-s4")
    assert window["fileName"] == "Veranza_Lobby_Interior_v03.max"
    assert window["id"].startswith("mw-")
    assert answer(k, window["id"])["ok"] is True
    assert rejected(k, "max.launch", "veranza", "ex-nowhere").code == "not-found"


def test_launch_with_max_closed_brings_the_windows_back(k: GuardKernel) -> None:
    call(k, "demo.setMaxRunning", False)
    window = call(k, "max.launch", "veranza", "ex-vz-s1")
    assert window["id"] == "mw-01"
    assert answer(k, "mw-01")["ok"] is True


# ---------------------------------------------------------------- sessions
def test_session_end_drops_the_standing_approvals(k: GuardKernel) -> None:
    old = call(k, "session.get", "veranza")
    following = call(k, "session.end", "veranza")
    assert following["id"] != old["id"]
    assert following["standingApprovals"] == []
    assert rejected(k, "session.revokeStandingApproval", "sa-nowhere").code == "not-found"
    assert rejected(k, "session.resume", "veranza").code == "invalid-state"
