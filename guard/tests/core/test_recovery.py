"""Recovery Points (core/recovery.py): real files beside the scene, the five kept, and a restore that puts a point's
file back in 3ds Max after a point of the present state."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig, default_contract_dir
from sthyra_guard.core.freescript import SCRIPT_COLLAPSE
from sthyra_guard.core.recovery import format_date_time, point_file, take_point
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
SEEDED_WALL = ["Terracotta_Ribbed_Red", "Terracotta_Ribbed_Red", "Terracotta_Ribbed_Dark"]
NEW_WALL = ["Travertine_Veranza_01"] * 3
TODAY_POINT = "rp-0073"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def scene(k: GuardKernel) -> Any:
    return k.max_link.standin.scene("mw-01")  # type: ignore[union-attr]


def materials(k: GuardKernel) -> list[str]:
    return [o["props"]["Material"] for o in k.objects("veranza") if o["id"] in WALL]


def recovery_entries(k: GuardKernel) -> int:
    return len([e for e in call(k, "history.list", "veranza") if e["kind"] == "recovery-point"])


def test_the_seeded_points_newest_first_and_the_session_names_the_newest(k: GuardKernel) -> None:
    points = call(k, "recovery.list", "veranza")
    assert [p["reason"] for p in points] == ["session-start", "session-start", "before-free-script"]
    assert points[0]["id"] == call(k, "session.get", "veranza")["recoveryPointId"]
    assert points[2]["changeId"] == "chg-0128"
    assert len(call(k, "recovery.list", "alder")) == 1
    assert call(k, "recovery.list", "cedar") == []


def test_taking_a_point_saves_a_real_file_from_3ds_max(k: GuardKernel) -> None:
    before = recovery_entries(k)
    point = call(k, "recovery.take", "veranza")
    assert point["reason"] == "by-person"
    assert point["fileName"] == "Veranza_Tower_A_v14_recovery_10.max"
    assert point["folder"].endswith("\\_sthyra_recovery")
    file = point_file(k, point)
    assert file.is_file() and file.parent.name == "_sthyra_recovery"
    assert point["sizeBytes"] == file.stat().st_size
    # Test mode never writes the stand-in's scene back to its file, so the point is always saved from 3ds Max.
    assert point["method"] == "saved-from-max"
    assert recovery_entries(k) == before + 1
    assert call(k, "history.list", "veranza")[0]["summary"] == f"Took Recovery Point {point['fileName']} of Veranza_Tower_A_v14.max."


def test_an_unchanged_scene_in_stand_in_mode_is_copied_as_a_file(tmp_path: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="stand-in", contract_dir=default_contract_dir())
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})
    # The world's areas wrote into the scene after it was loaded; it is taken as saved, as 3ds Max would after a save.
    scene(k)._dirty = False
    point = call(k, "recovery.take", "veranza")
    assert point["method"] == "file-copy"
    assert point_file(k, point).read_bytes() == Path(scene(k).summary()["path"]).read_bytes()
    call(k, "decisions.approve", "chg-0147")
    after = call(k, "recovery.take", "veranza")
    assert after["method"] == "saved-from-max"


def test_at_most_five_are_kept_and_the_dropped_files_are_removed(k: GuardKernel) -> None:
    taken = [call(k, "recovery.take", "veranza") for _ in range(5)]
    points = call(k, "recovery.list", "veranza")
    assert len(points) == 5
    assert [p["id"] for p in points] == [p["id"] for p in reversed(taken)]
    for point in taken:
        assert point_file(k, point).is_file()
    call(k, "recovery.take", "veranza")
    assert not point_file(k, taken[0]).exists()
    assert len(call(k, "recovery.list", "veranza")) == 5


def test_restoring_a_point_puts_its_file_back_after_a_point_of_the_present_state(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    call(k, "decisions.keep", "chg-0147")
    preview = call(k, "recovery.preview", TODAY_POINT)
    assert "chg-0147" in [c["id"] for c in preview["changes"]]
    assert preview["ownWorkNote"].startswith(f"Anything done in 3ds Max since {format_date_time('2026-12-09T09:15:00.000Z')}")
    assert preview["ownWorkNote"].endswith("is discarded.")
    error = rejected(k, "recovery.restore", TODAY_POINT, {"confirm": False})
    assert error.code == "confirmation-needed"
    assert materials(k) == NEW_WALL
    before = recovery_entries(k)
    out = call(k, "recovery.restore", TODAY_POINT, {"confirm": True})
    assert out["reversedChangeIds"] == ["chg-0147"]
    assert materials(k) == SEEDED_WALL
    change = k.change("chg-0147")
    assert change["state"] == "reversed" and change["reversedVia"] == "recovery-point"
    newest = call(k, "recovery.list", "veranza")[0]
    assert newest["reason"] == "before-restore"
    assert point_file(k, newest).is_file()
    assert recovery_entries(k) == before + 2
    assert any(t["link"] and t["link"]["id"] == "chg-0147" and t["detail"] == "Reversed by a Recovery Point" for t in call(k, "tasks.list", "veranza"))

    # The point taken before the restore brings back what the restore took out.
    preview_back = call(k, "recovery.preview", newest["id"])
    assert "Restoring it brings back what the restore of Veranza_Tower_A_v14_recovery_09.max took out: chg-0147." in preview_back["ownWorkNote"]
    back = call(k, "recovery.restore", newest["id"], {"confirm": True})
    assert back["reversedChangeIds"] == []
    assert materials(k) == NEW_WALL
    assert k.change("chg-0147")["state"] == "kept"


def test_restoring_the_same_point_twice_never_drops_it(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    first = call(k, "recovery.restore", TODAY_POINT, {"confirm": True})
    second = call(k, "recovery.restore", TODAY_POINT, {"confirm": True})
    assert second["reversedChangeIds"] == []
    assert second["beforeRestore"]["id"] != first["beforeRestore"]["id"]
    assert len(call(k, "recovery.list", "veranza")) <= 5
    assert materials(k) == SEEDED_WALL


def test_the_oldest_of_five_restored_is_kept(k: GuardKernel) -> None:
    call(k, "recovery.take", "veranza")
    call(k, "recovery.take", "veranza")
    five = call(k, "recovery.list", "veranza")
    oldest = five[-1]
    out = call(k, "recovery.restore", oldest["id"], {"confirm": True})
    after = call(k, "recovery.list", "veranza")
    assert len(after) == 5
    assert oldest["id"] in [p["id"] for p in after]
    assert "chg-0128" in out["reversedChangeIds"]
    assert k.change("chg-0128")["reversedVia"] == "recovery-point"


def test_a_restore_drops_the_standing_approvals(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})
    assert call(k, "recovery.preview", TODAY_POINT)["standingApprovals"] == 1
    call(k, "recovery.restore", TODAY_POINT, {"confirm": True})
    assert call(k, "session.get", "veranza")["standingApprovals"] == []
    notice = k.state["messages"][-1]["blocks"][0]
    assert notice["type"] == "notice" and "and 1 Standing Approval was dropped" in notice["text"]


def test_unknown_points_and_projects_without_a_scene(k: GuardKernel) -> None:
    assert rejected(k, "recovery.preview", "rp-9999").code == "not-found"
    assert rejected(k, "recovery.restore", "rp-9999", {"confirm": True}).code == "not-found"
    assert rejected(k, "recovery.take", "cedar").code == "invalid-state"


def test_busy_max_refuses_take_and_restore_and_changes_nothing(k: GuardKernel) -> None:
    before = call(k, "recovery.list", "alder")
    assert rejected(k, "recovery.take", "alder").code == "max-unavailable"
    assert rejected(k, "recovery.restore", before[0]["id"], {"confirm": True}).code == "max-unavailable"
    assert call(k, "recovery.list", "alder") == before


def test_a_session_start_point_3ds_max_cannot_make_is_listed_without_a_file(k: GuardKernel) -> None:
    with k.lock:
        k.max_link.standin.set_state("mw-01", "busy")  # type: ignore[union-attr]
        point = take_point(k, "veranza", "session-start", None)
        assert not point_file(k, point).exists()
        with pytest.raises(GuardError) as caught:
            take_point(k, "veranza", "by-person", None)
        assert caught.value.code == "max-unavailable"
        assert caught.value.message.startswith("A Recovery Point of Veranza_Tower_A_v14.max could not be taken: 3ds Max is busy")
        k.max_link.standin.set_state("mw-01", "connected")  # type: ignore[union-attr]
    assert call(k, "recovery.list", "veranza")[0]["id"] == point["id"]


def test_restore_and_take_are_refused_while_a_change_applies(k: GuardKernel) -> None:
    with k.lock:
        k.change("chg-0147")["state"] = "applying"
    assert rejected(k, "recovery.take", "veranza").message == "chg-0147 is being applied. Wait until it is applied before you take a Recovery Point."
    assert rejected(k, "recovery.restore", TODAY_POINT, {"confirm": True}).code == "invalid-state"


def test_the_point_a_free_script_waits_on_is_kept_beside_the_five(k: GuardKernel) -> None:
    out = call(
        k,
        "tools.submit",
        {"projectId": "veranza", "role": "technical", "requestKind": "free-script", "action": "free-script.propose",
         "values": {"script": SCRIPT_COLLAPSE, "purpose": "Test"}},
    )
    applied = call(k, "decisions.approve", out["changeId"])
    assert applied["afterCheck"]["action"] == "recovery-point-offered"
    for _ in range(5):
        call(k, "recovery.take", "veranza")
    ids = [p["id"] for p in call(k, "recovery.list", "veranza")]
    assert applied["recoveryPointId"] in ids
    assert len([i for i in ids if i != applied["recoveryPointId"]]) == 5
    restored = call(k, "recovery.restore", applied["recoveryPointId"], {"confirm": True})
    assert out["changeId"] in restored["reversedChangeIds"]
