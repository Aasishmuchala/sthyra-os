"""The Locked Set and the scene table (core/lockedset.py) on a world wired to the stand-in for 3ds Max."""

from __future__ import annotations

from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core.lockedset import first_three
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
PODIUM = "obj-vz-0007"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def scene(k: GuardKernel, window: str = "mw-01") -> Any:
    return k.max_link.standin.scene(window)  # type: ignore[union-attr]


def locked_file(k: GuardKernel, project_id: str = "veranza") -> dict[str, Any]:
    k.persist()
    return k.stores.project(project_id).read_locked_set()["objects"]


def test_get_reads_the_locked_set(k: GuardKernel) -> None:
    view = call(k, "lockedSet.get", "veranza")
    assert view["count"] == 312
    assert len(view["examples"]) == 20
    assert all(set(e) == {"objectId", "name", "layer"} for e in view["examples"])
    assert [p["id"] for p in view["proposals"]] == ["lsp-0007"]
    assert call(k, "lockedSet.get", "birchfield")["count"] == 5 + 91
    assert rejected(k, "lockedSet.get", "nowhere").code == "not-found"


def test_accepting_the_proposal_locks_its_objects_with_their_fingerprints(k: GuardKernel) -> None:
    view = call(k, "lockedSet.acceptProposal", "lsp-0007")
    assert view["count"] == 326
    assert view["proposals"] == []
    entry = locked_file(k)["obj-vz-4105"]
    assert entry["name"] == "Balcony_Railing_L05"
    assert entry["fingerprint"].startswith("Position=")
    assert rejected(k, "lockedSet.acceptProposal", "lsp-0007").code == "not-found"


def test_dismissing_a_proposal_locks_nothing(k: GuardKernel) -> None:
    assert call(k, "lockedSet.dismissProposal", "lsp-0007")["count"] == 312


def test_lock_and_unlock_write_the_locked_set_file(k: GuardKernel) -> None:
    view = call(k, "lockedSet.lock", "veranza", WALL)
    assert view["count"] == 315
    assert set(WALL) <= set(locked_file(k))
    view = call(k, "lockedSet.unlock", "veranza", WALL[:1])
    assert view["count"] == 314
    assert view["unlockedRecently"] == [{"objectId": WALL[0], "name": "Facade_Cladding_West_T1", "layer": "ARCH_Facade"}]
    assert WALL[0] not in locked_file(k)
    again = call(k, "lockedSet.lock", "veranza", WALL[:1])
    assert again["unlockedRecently"] == []


def test_lock_layer_and_lock_selection(k: GuardKernel) -> None:
    assert rejected(k, "lockedSet.lockLayer", "veranza", "NO_SUCH_LAYER").code == "not-found"
    before = call(k, "lockedSet.get", "veranza")["count"]
    after = call(k, "lockedSet.lockLayer", "veranza", "ARCH_Facade")["count"]
    assert after > before
    crane = next(o["id"] for o in k.objects("veranza") if o["name"] == "Site_Crane_Temp")
    scene(k).select([crane])  # selected by hand in 3ds Max: the Guard's record follows
    call(k, "lockedSet.lockSelection", "veranza")
    assert locked_file(k)[crane]["name"] == "Site_Crane_Temp"
    scene(k).select([])
    assert rejected(k, "lockedSet.lockSelection", "veranza").code == "invalid-state"


def test_a_check_compares_every_locked_object_and_needs_max(k: GuardKernel) -> None:
    check = call(k, "lockedSet.check", "veranza")
    assert check == {"checkedAt": NOW, "result": "unchanged", "objectsChecked": 312, "seconds": 3.1, "differing": []}
    assert rejected(k, "lockedSet.check", "alder").code == "max-unavailable"


def test_a_hand_edit_differs_until_a_person_takes_its_present_state(k: GuardKernel) -> None:
    scene(k).disturb(PODIUM)
    check = call(k, "lockedSet.check", "veranza")
    assert check["result"] == "differs"
    assert check["differing"] == [{"objectId": PODIUM, "objectName": "Podium_Wall_East", "what": "Position"}]
    assert rejected(k, "lockedSet.refingerprint", "veranza", [PODIUM], {"confirm": False}).code == "confirmation-needed"
    call(k, "lockedSet.refingerprint", "veranza", [PODIUM], {"confirm": True})
    assert call(k, "lockedSet.check", "veranza")["result"] == "unchanged"
    assert locked_file(k)[PODIUM]["fingerprint"].startswith("Position=41200.01, 8650, 0|")
    assert rejected(k, "lockedSet.refingerprint", "veranza", WALL, {"confirm": True}).code == "invalid-input"


def test_the_scene_table_pages_and_filters(k: GuardKernel) -> None:
    page = call(k, "scene.objects", "veranza", {"text": " podium_wall ", "limit": 2})
    assert page["limit"] == 2 and page["offset"] == 0
    assert all("podium_wall" in r["name"].lower() for r in page["rows"])
    assert page["partialNote"] is None
    locked = call(k, "scene.objects", "veranza", {"locked": True, "limit": 500})
    assert locked["total"] == 312
    selected = call(k, "scene.objects", "veranza", {"selectedOnly": True})
    assert [r["name"] for r in selected["rows"]] == ["Facade_Cladding_West_T1", "Facade_Cladding_West_T2", "Facade_Cladding_West_Return"]
    alder = call(k, "scene.objects", "alder")
    assert alder["partialNote"] == "The sample scene lists 8 of 2,946 objects."
    big = call(k, "scene.objects", "veranza", {"limit": 1000, "offset": -4})
    assert (big["limit"], big["offset"]) == (200, 0)
    assert call(k, "scene.objects", "cedar")["rows"] == []


def test_first_three() -> None:
    assert first_three([]) == ""
    assert first_three(["a"]) == "a"
    assert first_three(["a", "b", "c"]) == "a, b and c"
    assert first_three(["a", "b", "c", "d", "e"]) == "a, b, c and 2 more"
