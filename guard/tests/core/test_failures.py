"""Architecture 4.8, the failure table, driven through the stand-in's faults: a write that fails halfway, a reply that
is lost either way, 3ds Max gone in the middle of a write, a second approval while one applies, and a Reverse after a
person changed the object."""

from __future__ import annotations

import threading
import time
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
SEEDED_WALL = ["Terracotta_Ribbed_Red", "Terracotta_Ribbed_Red", "Terracotta_Ribbed_Dark"]
NEW_WALL = ["Travertine_Veranza_01"] * 3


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


def standin(k: GuardKernel) -> Any:
    return k.max_link.standin  # type: ignore[union-attr]


def scene(k: GuardKernel) -> Any:
    return standin(k).scene("mw-01")


def materials(k: GuardKernel) -> list[str]:
    return [scene(k)._objects[i].props["Material"] for i in WALL]


def prints(k: GuardKernel) -> dict[str, Any]:
    return scene(k).fingerprints(None)


def history(k: GuardKernel) -> list[dict[str, Any]]:
    return call(k, "history.list", "veranza")


# ---------------------------------------------------------------- failed halfway
def test_a_write_that_fails_after_one_write_changes_nothing_and_puts_the_change_back(k: GuardKernel) -> None:
    title = k.change("chg-0147")["title"]
    before = prints(k)
    standin(k).fail_next("material.assign", 1)
    error = rejected(k, "decisions.approve", "chg-0147")
    assert error.code == "max-unavailable"
    assert error.message.startswith(f"{title} failed in 3ds Max and was cancelled. Nothing changed. ")
    assert prints(k) == before
    assert materials(k) == SEEDED_WALL
    change = k.change("chg-0147")
    assert change["state"] == "awaiting-approval"
    assert change["recordId"] is None
    assert not any(r["changeId"] == "chg-0147" for r in k.state["records"])
    entry = history(k)[0]
    assert entry["kind"] == "refusal"
    assert f"{title} failed in 3ds Max and was cancelled. Nothing changed" in entry["summary"]
    assert entry["summary"].endswith("It waits for a decision again.")
    # It can be decided again, and then it applies.
    assert call(k, "decisions.approve", "chg-0147")["state"] == "awaiting-verdict"


def test_a_write_that_fails_before_it_begins_is_a_cancelled_write(k: GuardKernel) -> None:
    standin(k).fail_next("material.assign", 0)
    error = rejected(k, "decisions.approve", "chg-0147")
    assert error.code == "max-unavailable"
    assert "failed in 3ds Max and was cancelled. Nothing changed." in error.message
    assert k.change("chg-0147")["state"] == "awaiting-approval"
    assert materials(k) == SEEDED_WALL


# ---------------------------------------------------------------- the reply lost
def test_a_lost_reply_after_the_write_is_settled_as_written_with_a_notice(k: GuardKernel) -> None:
    standin(k).lose_reply_next("material.assign")
    change = call(k, "decisions.approve", "chg-0147")
    assert change["state"] == "awaiting-verdict"
    assert change["recordId"] == "cr-0147"
    assert materials(k) == NEW_WALL
    texts = [b.get("text", "") for m in k.state["messages"][-3:] for b in m["blocks"]]
    assert any("3ds Max did not confirm chg-0147, but the scene shows it was written." in t for t in texts)
    # The record reverses as any other.
    assert call(k, "decisions.reverse", "chg-0147")["state"] == "reversed"
    assert materials(k) == SEEDED_WALL


def test_a_lost_reply_of_a_write_that_did_not_happen_puts_the_change_back(k: GuardKernel) -> None:
    before = prints(k)
    standin(k).fail_next("material.assign", 1)
    standin(k).lose_reply_next("material.assign")
    error = rejected(k, "decisions.approve", "chg-0147")
    assert error.code == "max-unavailable"
    assert "the scene shows nothing was written" in error.message
    assert prints(k) == before
    assert k.change("chg-0147")["state"] == "awaiting-approval"
    assert history(k)[0]["kind"] == "refusal"


def test_a_lost_reply_when_the_targets_hold_something_else_offers_the_recovery_point(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    link = k.max_link
    real_call = link.call  # type: ignore[union-attr]

    def call_then_meddle(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        result = real_call(instance, action, values, **kw)
        if action == "material.assign" and values.get("material") == "Travertine_Veranza_01":
            # A person assigns another material to one of the targets before the Guard reads them again.
            scene(k).set_property(["obj-vz-2042"], "Material", "Brick_Clinker_Grey")
            return {"ok": False, "value": None, "error": {"code": "outcome-unknown", "message": "The answer did not arrive."}, "undo": "none"}
        return result

    monkeypatch.setattr(link, "call", call_then_meddle)
    change = call(k, "decisions.approve", "chg-0147")
    assert change["state"] == "awaiting-verdict"
    assert change["recordId"] is None
    assert change["reversible"] is False
    assert change["afterCheck"]["action"] == "recovery-point-offered"
    assert [d["objectName"] for d in change["afterCheck"]["differing"]] == ["Facade_Cladding_West_T2"]
    assert "Restore Recovery Point Veranza_Tower_A_v14_recovery_09.max instead." in change["notReversibleReason"]


# ---------------------------------------------------------------- 3ds Max gone mid-write
class GoneMidWrite:
    """The Max link, except that 3ds Max goes away during one action: after doing the work, or before."""

    def __init__(self, link: Any, action: str, *, does_work: bool) -> None:
        self._link = link
        self._action = action
        self._does_work = does_work
        self.standin = link.standin

    def __getattr__(self, name: str) -> Any:
        return getattr(self._link, name)

    def call(self, instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        if action == self._action:
            self._action = ""
            if self._does_work:
                self._link.call(instance, action, values, **kw)
            self.standin.set_running(False)
            return {"ok": False, "value": None, "error": {"code": "gone", "message": "That Max window is not there any more."}, "undo": "none"}
        return self._link.call(instance, action, values, **kw)


@pytest.mark.parametrize("does_work", [True, False])
def test_3ds_max_gone_mid_write_interrupts_the_session_and_settles_when_it_is_back(k: GuardKernel, does_work: bool) -> None:
    link = k.max_link
    k.max_link = GoneMidWrite(link, "material.assign", does_work=does_work)  # type: ignore[assignment]
    error = rejected(k, "decisions.approve", "chg-0147")
    assert error.code == "max-unavailable"
    assert error.details and error.details.get("unconfirmed") is True
    change = k.change("chg-0147")
    assert change["state"] == "applying"
    assert k.session("veranza")["state"] == "interrupted"
    # Nothing that would pull the scene away is allowed meanwhile.
    assert rejected(k, "recovery.take", "veranza").code in ("invalid-state", "max-unavailable")

    # 3ds Max is back; resuming the session settles the write first.
    standin(k).set_running(True)
    call(k, "session.resume", "veranza")
    change = k.change("chg-0147")
    if does_work:
        assert change["state"] == "awaiting-verdict"
        assert change["recordId"] == "cr-0147"
        assert history(k)[1]["summary"].startswith("Change Record cr-0147 written") or any(
            e["summary"].startswith("Change Record cr-0147 written") for e in history(k)[:4]
        )
    else:
        assert change["state"] == "awaiting-approval"
        assert materials(k) == SEEDED_WALL
        assert any(e["kind"] == "refusal" and "nothing was written" in e["summary"] for e in history(k)[:4])
    assert "chg-0147" not in k.state["areas"].get("unconfirmedApplies", {})


@pytest.mark.parametrize("does_work", [True, False])
def test_3ds_max_gone_mid_write_under_a_standing_approval_puts_nothing_back_until_it_is_back(k: GuardKernel, does_work: bool) -> None:
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})
    link = k.max_link
    k.max_link = GoneMidWrite(link, "material.assign", does_work=does_work)  # type: ignore[assignment]
    request = {
        "projectId": "veranza",
        "role": "material",
        "requestKind": "typed-action",
        "action": "material.assign",
        "objectIds": WALL,
        "groupName": "West facade cladding",
        "values": {"material": "Travertine_Veranza_02_Warm"},
    }
    error = rejected(k, "tools.submit", request)
    assert error.code == "max-unavailable"
    assert error.details and error.details.get("unconfirmed") is True
    change_id = error.details["changeId"]
    change = k.change(change_id)
    assert change["state"] == "applying"
    assert change["approvalVia"] == "standing-approval"
    # Not put back: whether it was written is not known, so History says nothing about it yet.
    assert not any(e.get("changeId") == change_id and e["kind"] in ("refusal", "approval", "change-record") for e in history(k))
    assert change_id in k.state["areas"]["unconfirmedApplies"]
    assert any(t["link"] == {"kind": "change", "id": change_id} and t["state"] == "running" for t in k.state["tasks"])

    standin(k).set_running(True)
    call(k, "session.resume", "veranza")
    change = k.change(change_id)
    if does_work:
        assert change["state"] == "awaiting-verdict"
        assert materials(k) == ["Travertine_Veranza_02_Warm"] * 3
    else:
        assert change["state"] == "awaiting-approval"
        assert materials(k) == NEW_WALL
        assert any(e.get("changeId") == change_id and e["kind"] == "refusal" and "nothing was written" in e["summary"] for e in history(k))
    assert change_id not in k.state["areas"].get("unconfirmedApplies", {})


# ---------------------------------------------------------------- one approval at a time
def test_a_second_approval_while_the_change_applies_is_refused(config: GuardConfig) -> None:
    k = make(config, step_ms=150)
    caught: list[BaseException] = []
    results: list[Any] = []

    def approve() -> None:
        try:
            results.append(call(k, "decisions.approve", "chg-0147"))
        except BaseException as error:  # noqa: BLE001 - kept for the assertion
            caught.append(error)

    worker = threading.Thread(target=approve)
    worker.start()
    deadline = time.monotonic() + 5
    while k.change("chg-0147")["state"] != "applying" and time.monotonic() < deadline:
        time.sleep(0.005)
    error = rejected(k, "decisions.approve", "chg-0147")
    assert error.code == "invalid-state"
    assert error.message == "chg-0147 is not waiting for a decision."
    assert rejected(k, "recovery.restore", "rp-0073", {"confirm": True}).message == (
        "chg-0147 is being applied. Wait until it is applied before you restore a Recovery Point."
    )
    worker.join(10)
    assert not caught
    assert results[0]["state"] == "awaiting-verdict"
    assert materials(k) == NEW_WALL


# ---------------------------------------------------------------- Reverse after a person's change
def test_reverse_after_the_person_changed_the_object_asks_before_overwriting(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    scene(k).set_property(["obj-vz-2043"], "Material", "Brick_Clinker_Grey")
    error = rejected(k, "decisions.reverse", "chg-0147")
    assert error.code == "objects-differ"
    assert error.message == "Facade_Cladding_West_Return changed again since this Change."
    assert error.details == {"objectNames": ["Facade_Cladding_West_Return"]}
    assert k.change("chg-0147")["state"] == "awaiting-verdict"
    assert scene(k)._objects["obj-vz-2043"].props["Material"] == "Brick_Clinker_Grey"
    assert call(k, "decisions.reverse", "chg-0147", {"confirmDiffering": True})["state"] == "reversed"
    assert materials(k) == SEEDED_WALL


def test_a_reverse_that_fails_in_3ds_max_leaves_the_change_as_it_was(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    standin(k).fail_next("material.assign", 1)
    error = rejected(k, "decisions.reverse", "chg-0147")
    assert error.code == "max-unavailable"
    assert k.change("chg-0147")["state"] == "awaiting-verdict"
    assert materials(k) == NEW_WALL
