"""Free Scripts (core/freescript.py): the Recovery Point at approval, the run in 3ds Max, and the after-check of the
Locked Set, with the step undone or the Recovery Point offered."""

from __future__ import annotations

import threading
import time
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core.freescript import SCRIPT_COLLAPSE, SCRIPT_PIVOT, SCRIPT_RENAME
from sthyra_guard.core.recovery import point_file
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
PODIUM = "obj-vz-0007"
MULLIONS = "obj-vz-0071"


def make(config: GuardConfig, step_ms: int = 0) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": step_ms})


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return make(config)


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def scene(k: GuardKernel) -> Any:
    return k.max_link.standin.scene("mw-01")  # type: ignore[union-attr]


def free_script(k: GuardKernel, script: str, project_id: str = "veranza") -> str:
    out = call(
        k,
        "tools.submit",
        {"projectId": project_id, "role": "technical", "requestKind": "free-script", "action": "free-script.propose", "values": {"script": script, "purpose": "Test"}},
    )
    assert out["status"] == "awaiting-decision", out
    return out["changeId"]


def send_sample(k: GuardKernel, suggestion_id: str) -> str:
    call(k, "conversation.send", "veranza", {"text": "", "suggestionId": suggestion_id})
    blocks = k.state["messages"][-1]["blocks"]
    block = next(b for b in blocks if b["type"] == "change")
    return block["changeId"]


def test_the_three_sample_requests_are_registered_as_free_scripts(k: GuardKernel) -> None:
    ours = [r["request"] for r in k.registered if r["group"] == "Free Script"]
    assert [r["id"] for r in ours] == ["veranza-fs-rename", "veranza-fs-pivot", "veranza-fs-collapse"]
    assert all(r["role"] == "technical" and r["projectId"] == "veranza" for r in ours)
    groups = list(dict.fromkeys(r["group"] for r in k.registered))
    assert groups.index("Free Script") < len(groups)


def test_a_free_script_with_no_locked_set_effect_is_applied_after_a_point_taken_at_approval(k: GuardKernel) -> None:
    points_before = len(call(k, "recovery.list", "veranza"))
    change_id = send_sample(k, "veranza-fs-rename")
    change = k.change(change_id)
    assert change["strictest"] is True
    assert change["script"]["lineCount"] == len(change["script"]["code"].split("\n"))
    # Never at request: no point yet.
    assert len(call(k, "recovery.list", "veranza")) == points_before
    applied = call(k, "decisions.approve", change_id)
    assert applied["state"] == "awaiting-verdict"
    assert applied["reversible"] is False
    assert applied["afterCheck"]["lockedSet"] == "unchanged"
    assert applied["afterCheck"]["declared"] == "not-declared"
    assert applied["afterCheck"]["action"] == "none"
    point = next(p for p in call(k, "recovery.list", "veranza") if p["id"] == applied["recoveryPointId"])
    assert point["reason"] == "before-free-script" and point["changeId"] == change_id
    assert point_file(k, point).is_file()
    assert scene(k)._objects["obj-vz-2041"].props["Name"] == "Facade_West_L01_Facade_Cladding_West_T1"
    effects = k.state["scriptEffects"][change_id]
    assert {"objectId": "obj-vz-2041", "property": "Name", "before": "Facade_Cladding_West_T1", "after": "Facade_West_L01_Facade_Cladding_West_T1"} in effects
    text = k.state["messages"][-1]["blocks"][0]["text"]
    assert text.endswith("A Free Script has no Change Record; the Recovery Point taken before it stands in.")


def test_a_free_script_that_moves_a_locked_object_is_undone_by_the_after_check(k: GuardKernel) -> None:
    pivot = scene(k)._objects[PODIUM].props.get("Pivot")
    change_id = send_sample(k, "veranza-fs-pivot")
    out = call(k, "decisions.approve", change_id)
    assert out["state"] == "reversed"
    assert out["reversedVia"] == "after-check"
    assert [d["objectName"] for d in out["afterCheck"]["differing"]] == ["Podium_Wall_East"]
    assert out["afterCheck"]["differing"][0]["what"] == "Pivot"
    assert out["afterCheck"]["action"] == "undone"
    assert scene(k)._objects[PODIUM].props.get("Pivot") == pivot
    assert scene(k)._objects[PODIUM].props["Position"] == "41200, 8650, 0"
    history = call(k, "history.list", "veranza")
    assert history[0]["kind"] == "refusal" and change_id in history[0]["summary"]
    assert call(k, "lockedSet.check", "veranza")["result"] == "unchanged"


def test_a_free_script_undo_cannot_put_back_offers_its_recovery_point(k: GuardKernel) -> None:
    change_id = send_sample(k, "veranza-fs-collapse")
    out = call(k, "decisions.approve", change_id)
    assert out["state"] == "awaiting-verdict"
    assert out["afterCheck"]["action"] == "recovery-point-offered"
    assert [d["objectName"] for d in out["afterCheck"]["differing"]] == ["Mullion_Grid_Tower_A"]
    keep = rejected(k, "decisions.keep", change_id)
    assert keep.code == "locked-set"
    assert keep.message == "The Locked Set differs. Restore the Recovery Point taken before this Free Script."
    call(k, "recovery.restore", out["recoveryPointId"], {"confirm": True})
    settled = k.change(change_id)
    assert settled["state"] == "reversed"
    assert settled["reversedVia"] == "recovery-point"
    assert scene(k)._objects[MULLIONS].props.get("Vertices") != "96,480"
    assert call(k, "lockedSet.check", "veranza")["result"] == "unchanged"


def test_taking_the_present_state_as_locked_lets_it_be_kept(k: GuardKernel) -> None:
    change_id = free_script(k, SCRIPT_COLLAPSE)
    call(k, "decisions.approve", change_id)
    assert rejected(k, "decisions.keep", change_id).code == "locked-set"
    call(k, "lockedSet.refingerprint", "veranza", [MULLIONS], {"confirm": True})
    assert call(k, "decisions.keep", change_id)["state"] == "kept"


def test_a_free_script_applies_in_four_steps(config: GuardConfig) -> None:
    k = make(config, step_ms=60)
    change_id = free_script(k, SCRIPT_RENAME)
    seen: list[Any] = []

    def approve() -> None:
        call(k, "decisions.approve", change_id)

    worker = threading.Thread(target=approve)
    worker.start()
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        change = k.change(change_id)
        if change["state"] == "applying" and change.get("applyProgress"):
            seen.append(dict(change["applyProgress"]))
            break
        time.sleep(0.002)
    worker.join(10)
    assert seen and seen[0]["of"] == 4 and seen[0]["label"] == "Taking a Recovery Point"
    assert k.change(change_id)["state"] == "awaiting-verdict"


def test_a_free_script_on_busy_max_takes_no_point(k: GuardKernel) -> None:
    call(k, "demo.setMaxConnection", "alder", "connected")
    change_id = free_script(k, SCRIPT_RENAME, "alder")
    call(k, "demo.setMaxConnection", "alder", "busy")
    before = call(k, "recovery.list", "alder")
    assert rejected(k, "decisions.approve", change_id).code == "max-unavailable"
    assert call(k, "recovery.list", "alder") == before
    assert k.change(change_id)["state"] == "awaiting-approval"


def test_one_character_changed_has_no_seeded_effect(k: GuardKernel) -> None:
    change_id = free_script(k, SCRIPT_PIVOT.replace("Podium_Wall_East", "Podium_Wall_Eest"))
    out = call(k, "decisions.approve", change_id)
    assert out["state"] == "awaiting-verdict"
    assert out["afterCheck"]["lockedSet"] == "unchanged"
    collapse = free_script(k, f"{SCRIPT_COLLAPSE} ")
    assert call(k, "decisions.approve", collapse)["afterCheck"]["action"] == "none"


def test_a_free_script_that_fails_halfway_drops_its_point_and_waits_again(k: GuardKernel) -> None:
    change_id = free_script(k, SCRIPT_COLLAPSE)
    points = [p["id"] for p in call(k, "recovery.list", "veranza")]
    k.max_link.standin.fail_next("free-script", 1)  # type: ignore[union-attr]
    error = rejected(k, "decisions.approve", change_id)
    assert error.code == "max-unavailable"
    assert "failed in 3ds Max and was cancelled. Nothing changed." in error.message
    assert [p["id"] for p in call(k, "recovery.list", "veranza")] == points
    assert k.change(change_id)["state"] == "awaiting-approval"
    assert k.change(change_id)["recoveryPointId"] is None
    assert scene(k)._objects[MULLIONS].props.get("Vertices") != "96,480"
