"""The T29 review's should-fix 1 to 5 and minor 2, moved from the review's scratch tests and fixed (T31).

1. A Standing Approval's write is claimed (`applying`) before the kernel lock is let go: a Reject or a second Approve
   while 3ds Max works meets a refusal, and nothing is written after a decision no longer allows it.
2. Reverse is claimed the same way: Keep, a second Reverse or a restore during its write are refused.
3. After an Extension Command, the take-back reads the scene again: "not applied" only when undo put it back.
4. A Reverse that fails partway reads its targets again: "Nothing changed" only when they are as before it.
5. A Change a stopped Guard left `applying` is settled when the Guard starts again, or when 3ds Max answers.
6. (minor 2) An AI `scene.save-as-version` never writes over a file beside the open scene.

Each concurrency test performs the person's second decision on another thread at the moment the Guard waits on 3ds
Max, as a second click in the app or on the approval page would.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Callable

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core import apply as apply_module
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server import rpc
from sthyra_guard.world import create_world
from sthyra_guard.world.loader import load_guard

NOW = "2026-12-09T10:00:00.000Z"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
SEEDED_WALL = ["Terracotta_Ribbed_Red", "Terracotta_Ribbed_Red", "Terracotta_Ribbed_Dark"]
NEW_WALL = ["Travertine_Veranza_01"] * 3
WARM_WALL = ["Travertine_Veranza_02_Warm"] * 3
CRANE = "obj-vz-5120"
OPTIONS = {"now": NOW, "applyStepMs": 0}
STANDING_REQUEST = {
    "projectId": "veranza",
    "role": "material",
    "requestKind": "typed-action",
    "action": "material.assign",
    "objectIds": WALL,
    "groupName": "West facade cladding",
    "values": {"material": "Travertine_Veranza_02_Warm"},
}


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options=OPTIONS)


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def scene(k: GuardKernel) -> Any:
    return k.max_link.standin.scene("mw-01")  # type: ignore[union-attr]


def materials(k: GuardKernel) -> list[str]:
    return [scene(k)._objects[i].props["Material"] for i in WALL]


def kinds_of(k: GuardKernel, change_id: str) -> list[str]:
    return [e["kind"] for e in call(k, "history.list", "veranza") if e.get("changeId") == change_id]


def notices(k: GuardKernel) -> list[str]:
    return [b.get("text", "") for m in k.state["messages"] if m["projectId"] == "veranza" for b in m["blocks"] if b.get("type") == "notice"]


def on_other_thread(fn: Callable[[], Any]) -> list[Any]:
    """Runs fn on another thread and waits: it finishes only if the kernel lock is free (as during a Max call)."""
    out: list[Any] = []

    def run() -> None:
        try:
            out.append(fn())
        except BaseException as error:  # noqa: BLE001 - kept for the assertion
            out.append(error)

    t = threading.Thread(target=run)
    t.start()
    t.join(10)
    assert not t.is_alive(), "the kernel lock was held"
    return out


def hook(monkeypatch: pytest.MonkeyPatch, k: GuardKernel, when: Callable[[str, dict[str, Any]], bool], then: Callable[[], Any]) -> list[Any]:
    """Runs `then` on another thread the first time the Guard sends an action `when` accepts, before 3ds Max does it."""
    link = k.max_link
    real = link.call  # type: ignore[union-attr]
    fired: list[Any] = []
    armed = [True]

    def wrapped(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        if armed[0] and when(action, values):
            armed[0] = False
            fired.extend(on_other_thread(then))
        return real(instance, action, values, **kw)

    monkeypatch.setattr(link, "call", wrapped)
    return fired


# ---------------------------------------------------------------- 1. a Standing Approval's write is claimed
def test_a_reject_while_a_standing_approval_write_is_prepared_meets_a_refusal(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    """T29 test 1, adapted: the write is claimed before the lock is let go, so the Reject is refused (the Guard's own
    sentence) instead of being accepted and then overwritten. A rejected Change is never written."""
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})
    assert materials(k) == NEW_WALL

    # The person rejects the new Change the moment it appears, while the Guard saves the old material for its record.
    fired = hook(monkeypatch, k, lambda a, v: a == "material.save-to-file", lambda: call(k, "decisions.reject", k.state["changes"][-1]["id"]))
    out = call(k, "tools.submit", STANDING_REQUEST)
    assert out["status"] == "applied-under-standing-approval"
    change_id = out["changeId"]
    assert len(fired) == 1 and isinstance(fired[0], GuardError), fired
    assert fired[0].code == "invalid-state"
    assert fired[0].message == f"{change_id} is not waiting for a decision."
    change = k.change(change_id)
    kinds = kinds_of(k, change_id)
    # No rejection was taken, so the write stands, once: no History says both rejected and written.
    assert "rejection" not in kinds, kinds
    assert kinds.count("change-record") == 1 and kinds.count("approval") == 1, kinds
    assert change["state"] == "awaiting-verdict"
    assert materials(k) == WARM_WALL
    assert not k.applying()
    assert change_id not in k.state["areas"].get("unconfirmedApplies", {})


def test_a_second_approve_while_a_standing_approval_write_is_prepared_is_refused(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})
    fired = hook(monkeypatch, k, lambda a, v: a == "material.save-to-file", lambda: call(k, "decisions.approve", k.state["changes"][-1]["id"]))
    out = call(k, "tools.submit", STANDING_REQUEST)
    change_id = out["changeId"]
    assert isinstance(fired[0], GuardError) and fired[0].message == f"{change_id} is not waiting for a decision.", fired
    kinds = kinds_of(k, change_id)
    assert kinds.count("approval") == 1 and kinds.count("change-record") == 1, kinds
    assert k.change(change_id)["state"] == "awaiting-verdict"
    assert materials(k) == WARM_WALL


def test_a_change_no_longer_applying_when_3ds_max_answers_has_its_write_taken_back(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    """The re-check after the write refuses a Change that is not `applying` any more: nothing stays written after a
    decision that slipped past (a claim does not let one through; this is the backstop)."""
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})

    def decide_behind_the_claim() -> None:
        with k.lock:
            k.state["changes"][-1]["state"] = "rejected"

    hook(monkeypatch, k, lambda a, v: a == "material.assign", decide_behind_the_claim)
    error = rejected(k, "tools.submit", STANDING_REQUEST)
    change = k.state["changes"][-1]
    assert error.message == f"{change['id']} is no longer being applied, so what was written is taken back."
    # The write is taken back and the decision taken meanwhile stands: nothing says it waits for a decision again.
    assert change["state"] == "rejected"
    assert change["recordId"] is None
    assert materials(k) == NEW_WALL
    assert not any(e.get("changeId") == change["id"] and e["kind"] in ("refusal", "change-record") for e in call(k, "history.list", "veranza"))


# ---------------------------------------------------------------- 2. a Reverse is claimed
def test_keep_during_a_reverse_leaves_one_verdict(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    call(k, "decisions.approve", "chg-0147")
    fired = hook(monkeypatch, k, lambda a, v: a == "material.assign", lambda: call(k, "decisions.keep", "chg-0147"))
    call(k, "decisions.reverse", "chg-0147")
    kinds = kinds_of(k, "chg-0147")
    # Keep is refused while Reverse writes; the Change does not end both kept and reversed.
    assert not ("kept" in kinds and "reversed" in kinds), (fired, kinds, k.change("chg-0147")["state"])
    assert isinstance(fired[0], GuardError) and fired[0].message == "chg-0147 is not waiting for Keep or Reverse.", fired
    assert k.change("chg-0147")["state"] == "reversed"
    assert materials(k) == SEEDED_WALL


def test_a_second_reverse_while_the_first_writes_is_refused(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    change_id = call(k, "tools.submit", {"projectId": "veranza", "role": "modelling", "requestKind": "typed-action",
                                        "action": "object.transform", "objectIds": [CRANE], "values": {"position": "1, 2, 3"}})["changeId"]
    call(k, "decisions.approve", change_id)
    fired = hook(monkeypatch, k, lambda a, v: a == "object.transform", lambda: call(k, "decisions.reverse", change_id))
    call(k, "decisions.reverse", change_id)
    kinds = kinds_of(k, change_id)
    assert kinds.count("reversed") == 1, (fired, kinds)
    assert isinstance(fired[0], GuardError) and fired[0].code == "invalid-state", fired


def test_a_restore_during_a_reverse_is_refused_as_a_reverse(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    call(k, "decisions.approve", "chg-0147")
    seen: list[bool] = []

    def restore_meanwhile() -> Any:
        seen.append(k.applying())
        return call(k, "recovery.restore", "rp-0073", {"confirm": True})

    fired = hook(monkeypatch, k, lambda a, v: a == "material.assign", restore_meanwhile)
    call(k, "decisions.reverse", "chg-0147")
    assert isinstance(fired[0], GuardError), fired
    assert fired[0].message == "chg-0147 is being reversed. Wait until it is reversed before you restore a Recovery Point."
    assert seen == [True]  # /health reports the Reverse as work in progress
    assert not k.applying()
    assert k.change("chg-0147")["state"] == "reversed"


def test_a_reverse_refused_before_it_writes_leaves_the_change_as_it_was(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    scene(k).set_property(["obj-vz-2043"], "Material", "Brick_Clinker_Grey")
    assert rejected(k, "decisions.reverse", "chg-0147").code == "objects-differ"
    change = k.change("chg-0147")
    assert change["state"] == "awaiting-verdict" and change["applyProgress"] is None
    assert "chg-0147" not in k.state["areas"].get("unconfirmedApplies", {})
    assert not k.applying()
    assert call(k, "decisions.keep", "chg-0147")["state"] == "kept"


# ---------------------------------------------------------------- 3. the Extension Command take-back
def _extension_change(k: GuardKernel) -> str:
    out = k.call("tools.submit", [{"projectId": "veranza", "role": "material", "requestKind": "extension-command",
                                   "action": "matforge.assign", "objectIds": WALL, "values": {"material": "Travertine_Honed_MatForge"}}])
    return str(out["changeId"])


def _switch_off_during_the_run(monkeypatch: pytest.MonkeyPatch, k: GuardKernel, *, undo_works: bool) -> None:
    link = k.max_link
    real = link.call  # type: ignore[union-attr]

    def call_max(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        if action == "undo.last" and not undo_works:
            # The last undo step was not the Extension's (an empty step the carrier left, question 9).
            return {"ok": True, "value": {"undone": True}, "error": None, "undo": "none"}
        result = real(instance, action, values, **kw)
        if action == "extension.run":
            # The person switches the Extension off while 3ds Max runs it (the kernel lock is let go).
            on_other_thread(lambda: k.call("hub.setExtensionEnabled", ["matforge", False]))
        return result

    monkeypatch.setattr(link, "call", call_max)


def test_an_undo_that_did_not_put_the_scene_back_is_not_reported_as_nothing_changed(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    seeded = materials(k)
    change_id = _extension_change(k)
    _switch_off_during_the_run(monkeypatch, k, undo_works=False)
    with pytest.raises(GuardError) as caught:
        k.call("decisions.approve", [change_id])
    now = materials(k)
    change = k.change(change_id)
    last = k.call("history.list", ["veranza"])[0]["summary"]
    # The scene holds the Extension's write; the Guard must not say nothing changed and offer the Change again.
    assert not (now != seeded and change["state"] == "awaiting-approval"), (caught.value.code, change["state"], now, last)
    assert caught.value.code == "extension-off"
    assert caught.value.details and caught.value.details.get("written") is True
    assert "not applied" not in caught.value.message and "Nothing changed" not in caught.value.message
    assert caught.value.message.startswith(f"MatForge is switched off in the Hub. {change_id} was written before that, and undo did not take it back.")
    assert "Restore Recovery Point" in caught.value.message
    assert change["state"] == "awaiting-verdict"
    assert change["reversible"] is False
    assert change["afterCheck"]["action"] == "recovery-point-offered"
    assert change["notReversibleReason"] == caught.value.message
    assert "refusal" not in kinds_of(k, change_id)
    assert not k.applying()


def test_an_undo_that_put_the_scene_back_still_says_not_applied(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    change_id = _extension_change(k)
    _switch_off_during_the_run(monkeypatch, k, undo_works=True)
    error = rejected(k, "decisions.approve", change_id)
    assert error.code == "extension-off"
    assert k.change(change_id)["state"] == "awaiting-approval"
    assert materials(k) == SEEDED_WALL
    assert call(k, "history.list", "veranza")[0]["summary"].startswith(f"{change_id} was not applied: MatForge is switched off in the Hub.")


def test_a_typed_write_undo_did_not_take_back_keeps_its_change_record(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    """A Change that names its targets: undo did nothing and writing the values back failed, so the write stands with
    its Change Record and the person decides Keep or Reverse."""
    change_id = call(k, "tools.submit", {"projectId": "veranza", "role": "modelling", "requestKind": "typed-action",
                                        "action": "object.transform", "objectIds": [CRANE], "values": {"position": "1, 2, 3"}})["changeId"]
    link = k.max_link
    real = link.call  # type: ignore[union-attr]
    transforms = [0]

    def call_max(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        if action == "undo.last":
            return {"ok": True, "value": {"undone": True}, "error": None, "undo": "none"}
        if action == "object.transform":
            transforms[0] += 1
            if transforms[0] > 1:
                return {"ok": False, "value": None, "error": {"code": "failed", "message": "x"}, "undo": "cancelled"}
            result = real(instance, action, values, **kw)
            on_other_thread(lambda: k.call("session.end", ["veranza"]))
            return result
        return real(instance, action, values, **kw)

    monkeypatch.setattr(link, "call", call_max)
    error = rejected(k, "decisions.approve", change_id)
    change = k.change(change_id)
    assert error.details and error.details.get("written") is True
    assert "Keep or Reverse it" in error.message
    assert change["state"] == "awaiting-verdict"
    assert change["recordId"] is not None
    assert kinds_of(k, change_id).count("change-record") == 1


# ---------------------------------------------------------------- 4. a Reverse that fails partway
def _second_assign_fails(monkeypatch: pytest.MonkeyPatch, k: GuardKernel, *, undo_works: bool) -> None:
    link = k.max_link
    real = link.call  # type: ignore[union-attr]
    assigns = [0]

    def call_max(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        if action == "undo.last" and not undo_works:
            return {"ok": True, "value": {"undone": True}, "error": None, "undo": "none"}  # not the Guard's step
        if action == "material.assign":
            assigns[0] += 1
            if assigns[0] == 2:
                return {"ok": False, "value": None, "error": {"code": "failed", "message": "x"}, "undo": "cancelled"}
        return real(instance, action, values, **kw)

    monkeypatch.setattr(link, "call", call_max)


def test_a_reverse_that_fails_halfway_does_not_trust_undo_alone(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    k.call("decisions.approve", ["chg-0147"])  # two old materials: the reverse is two writes
    applied = materials(k)
    _second_assign_fails(monkeypatch, k, undo_works=False)
    with pytest.raises(GuardError) as caught:
        k.call("decisions.reverse", ["chg-0147"])
    now = materials(k)
    # "Nothing changed" must be true of the scene.
    assert not ("Nothing changed" in caught.value.message and now != applied), (caught.value.message, applied, now)
    assert now != applied
    assert caught.value.message == (
        "Reversing chg-0147 failed in 3ds Max partway, and undo did not put the scene back: Facade_Cladding_West_T1 and "
        "Facade_Cladding_West_T2 are not as before the Reverse. x Look at the scene, then Reverse chg-0147 again or restore "
        "Recovery Point Veranza_Tower_A_v14_recovery_09.max."
    )
    assert caught.value.details == {"objectNames": ["Facade_Cladding_West_T1", "Facade_Cladding_West_T2"], "differs": True}
    change = k.change("chg-0147")
    assert change["state"] == "awaiting-verdict" and change["reversible"] is True
    entry = call(k, "history.list", "veranza")[0]
    assert entry["kind"] == "refusal" and entry["summary"] == caught.value.message
    assert notices(k)[-1] == caught.value.message
    assert not k.applying()


def test_a_reverse_that_fails_halfway_and_is_undone_says_nothing_changed(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    k.call("decisions.approve", ["chg-0147"])
    _second_assign_fails(monkeypatch, k, undo_works=True)
    error = rejected(k, "decisions.reverse", "chg-0147")
    assert error.message == "Reversing chg-0147 failed in 3ds Max and was cancelled. Nothing changed. x"
    assert materials(k) == NEW_WALL
    assert k.change("chg-0147")["state"] == "awaiting-verdict"


# ---------------------------------------------------------------- 5. a Change left applying by a stopped Guard
def _stop_during(
    monkeypatch: pytest.MonkeyPatch, k: GuardKernel, action: str, start: Callable[[], Any]
) -> tuple[threading.Thread, threading.Event]:
    """Starts `start` on a worker and holds it inside the Max call `action` (3ds Max is writing); a call made meanwhile
    writes the state to disk, as /rpc does. The Guard process stops here: the caller loads a new Guard."""
    link = k.max_link
    real = link.call  # type: ignore[union-attr]
    in_max = threading.Event()
    release = threading.Event()

    def slow(instance: str, name: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        if name == action and not in_max.is_set():
            in_max.set()
            release.wait(20)
        return real(instance, name, values, **kw)

    monkeypatch.setattr(link, "call", slow)
    worker = threading.Thread(target=lambda: _quiet(start))
    worker.start()
    assert in_max.wait(10)
    rpc.dispatch(k, "changes.get", ["chg-0147"])
    return worker, release


def _quiet(fn: Callable[[], Any]) -> None:
    try:
        fn()
    except Exception:  # noqa: BLE001 - the stopped Guard's answer is not looked at
        pass


def _on_disk(k: GuardKernel, change_id: str) -> dict[str, Any]:
    return json.loads(k.stores.project("veranza").paths.change_json(change_id).read_text(encoding="utf-8"))  # type: ignore[no-any-return]


def _again(config: GuardConfig) -> GuardKernel:
    return load_guard(config, clock=FixedClock.at(NOW), options=OPTIONS)


def test_a_change_applying_when_the_guard_stops_is_settled_after_a_restart(config: GuardConfig, k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    worker, release = _stop_during(monkeypatch, k, "material.assign", lambda: k.call("decisions.approve", ["chg-0147"]))
    assert _on_disk(k, "chg-0147")["state"] == "applying"
    try:
        # The Guard starts again from its data folder.
        again = _again(config)
        change = again.call("changes.get", ["chg-0147"])
        stuck = change["state"] == "applying"
        assert not stuck, (change["state"], change.get("applyProgress"), "applying() =", again.applying())
        # The scene shows nothing was written: it waits for a decision again, and the person is told.
        assert change["state"] == "awaiting-approval"
        assert not again.applying()  # /health stops reporting applying
        assert "chg-0147" not in again.state["areas"].get("unconfirmedApplies", {})
        assert notices(again)[-1] == "The Guard stopped while chg-0147 was being written. The scene shows nothing was written, so it waits for a decision again."
        assert kinds_of(again, "chg-0147")[0] == "refusal"
        decided: list[str] = []
        for method, arg in (("recovery.take", "veranza"), ("decisions.reject", "chg-0147")):
            again.call(method, [arg])
            decided.append(method)
        assert again.change("chg-0147")["state"] == "rejected"
    finally:
        release.set()
        worker.join(20)


def test_a_change_the_guard_left_applying_waits_while_3ds_max_cannot_be_read(config: GuardConfig, k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    worker, release = _stop_during(monkeypatch, k, "material.assign", lambda: k.call("decisions.approve", ["chg-0147"]))
    away = [True]
    real_problem = GuardKernel.max_problem

    def problem(self: GuardKernel, project_id: str) -> dict[str, str] | None:
        if away[0]:
            return {"code": "max-not-connected", "reason": "3ds Max is not running. Open it, then ask again."}
        return real_problem(self, project_id)

    monkeypatch.setattr(GuardKernel, "max_problem", problem)
    try:
        again = _again(config)
        change = again.change("chg-0147")
        # Not known: it stays settle-able, and the person is told.
        assert change["state"] == "applying"
        assert change["applyProgress"]["label"] == "Waiting for 3ds Max to say whether it was written"
        assert again.state["areas"]["unconfirmedApplies"]["chg-0147"]["sent"] is True
        assert notices(again)[-1].startswith("The Guard stopped while chg-0147 was being written, and 3ds Max does not answer now")
        assert rejected(again, "decisions.approve", "chg-0147").code == "invalid-state"

        # 3ds Max answers again: the next step that needs the scene settles it first, so nothing is blocked for ever.
        away[0] = False
        point = again.call("recovery.take", ["veranza"])
        assert point["projectId"] == "veranza"
        assert again.change("chg-0147")["state"] == "awaiting-approval"
        assert not again.applying()
        assert again.call("decisions.approve", ["chg-0147"])["state"] == "awaiting-verdict"
        assert materials(again) == NEW_WALL
    finally:
        release.set()
        worker.join(20)


def test_a_change_the_guard_stopped_during_the_apply_steps_goes_back(config: GuardConfig, k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    """Stopped while the apply steps waited, before anything was sent to 3ds Max: put back without reading 3ds Max."""
    in_wait = threading.Event()
    release = threading.Event()

    def wait(ms: float) -> None:
        with k.unlocked():
            in_wait.set()
            release.wait(20)

    monkeypatch.setattr(k, "wait", wait)
    worker = threading.Thread(target=lambda: _quiet(lambda: k.call("decisions.approve", ["chg-0147"])))
    worker.start()
    assert in_wait.wait(10)
    rpc.dispatch(k, "changes.get", ["chg-0147"])
    assert _on_disk(k, "chg-0147")["state"] == "applying"
    try:
        again = _again(config)
        change = again.change("chg-0147")
        assert change["state"] == "awaiting-approval"
        assert change["approvalVia"] is None and change["decidedBy"] is None
        summary = call(again, "history.list", "veranza")[0]["summary"]
        assert summary == "chg-0147 was not applied: The Guard stopped before it was written. Nothing was sent to 3ds Max. It waits for a decision again."
        assert notices(again)[-1] == "The Guard stopped before chg-0147 was written. Nothing was sent to 3ds Max, so it waits for a decision again."
    finally:
        release.set()
        worker.join(20)


def test_a_reverse_the_guard_stopped_during_is_settled_after_a_restart(config: GuardConfig, k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    call(k, "decisions.approve", "chg-0147")
    worker, release = _stop_during(monkeypatch, k, "material.assign", lambda: k.call("decisions.reverse", ["chg-0147"]))
    assert _on_disk(k, "chg-0147")["state"] == "applying"
    try:
        again = _again(config)
        # The restarted stand-in reads the scene file, which holds the values before chg-0147: all of it is reversed.
        change = again.change("chg-0147")
        assert change["state"] == "reversed"
        assert change["reversedVia"] == "change-record"
        assert kinds_of(again, "chg-0147")[0] == "reversed"
        assert "The Guard stopped while chg-0147 was being reversed. The scene shows it was reversed." in notices(again)
        assert not again.applying()
    finally:
        release.set()
        worker.join(20)


def test_a_standing_approval_write_the_guard_stopped_during_is_settled_with_its_task(config: GuardConfig, k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})
    worker, release = _stop_during(monkeypatch, k, "material.assign", lambda: k.call("tools.submit", [STANDING_REQUEST]))
    change_id = k.state["changes"][-1]["id"]
    assert _on_disk(k, change_id)["state"] == "applying"
    try:
        again = _again(config)
        # The restarted stand-in reads the scene file (the seeded wall): neither the values before the write nor the
        # ones it writes, so it waits for Keep with the Recovery Point offered, and it has its Task.
        change = again.change(change_id)
        assert change["state"] == "awaiting-verdict"
        assert change["afterCheck"]["action"] == "recovery-point-offered"
        assert change["reversible"] is False and "Restore Recovery Point" in change["notReversibleReason"]
        assert any(t["link"] == {"kind": "change", "id": change_id} for t in again.state["tasks"])
        assert not again.applying()
    finally:
        release.set()
        worker.join(20)


def _left_reversing(k: GuardKernel) -> dict[str, Any]:
    """chg-0147 as a stopped Guard leaves it mid-Reverse: `applying`, its entry kept, no write of this process on it."""
    change = k.change("chg-0147")
    record = next(r for r in k.state["records"] if r["changeId"] == "chg-0147")
    before = apply_module.back_state(k, change, record)
    change["state"] = "applying"
    k.state["areas"]["unconfirmedApplies"]["chg-0147"] = {"wasState": "awaiting-verdict", "reverse": True, "sent": True, "before": before}
    return change


def test_a_reverse_left_with_nothing_reversed_is_as_it_was(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    change = _left_reversing(k)
    apply_module.settle_left_applying(k)
    assert change["state"] == "awaiting-verdict"
    assert notices(k)[-1] == "The Guard stopped while chg-0147 was being reversed. The scene shows nothing was reversed, so chg-0147 is as it was."
    assert call(k, "decisions.reverse", "chg-0147")["state"] == "reversed"


def test_a_reverse_left_part_done_says_what_differs_and_offers_the_recovery_point(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    change = _left_reversing(k)
    scene(k).set_property(["obj-vz-2041"], "Material", "Terracotta_Ribbed_Red")  # the first write of the Reverse
    apply_module.settle_left_applying(k)
    assert change["state"] == "awaiting-verdict"
    text = (
        "The Guard stopped while chg-0147 was being reversed, and the scene shows only part of it: Facade_Cladding_West_T1 "
        "is not as before the Reverse. Look at the scene, then Reverse chg-0147 again or restore Recovery Point "
        "Veranza_Tower_A_v14_recovery_09.max."
    )
    assert notices(k)[-1] == text
    assert call(k, "history.list", "veranza")[0]["summary"] == text


def test_a_write_sent_with_no_read_kept_offers_the_recovery_point(k: GuardKernel) -> None:
    """A Free Script reads the scene itself: one the Guard stopped during cannot be compared, so it waits for Keep with
    the Locked Set compared with its fingerprints and the Recovery Point offered."""
    change = k.change("chg-0147")
    change["state"] = "applying"
    k.state["areas"].setdefault("unconfirmedApplies", {})["chg-0147"] = {"wasState": "awaiting-approval", "sent": True, "before": None}
    apply_module.settle_left_applying(k)
    assert change["state"] == "awaiting-verdict"
    assert change["afterCheck"]["action"] == "recovery-point-offered"
    assert change["notReversibleReason"].startswith("The Guard stopped while chg-0147 was being written, so it is not known what it did.")
    assert "chg-0147" not in k.state["areas"]["unconfirmedApplies"]


def test_a_live_write_is_not_settled_by_another_call(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    """While this process writes a Change, a decision on another one (which settles what 3ds Max never confirmed)
    leaves it alone."""
    fired = hook(monkeypatch, k, lambda a, v: a == "material.assign", lambda: apply_module.resolve_unconfirmed(k))
    assert call(k, "decisions.approve", "chg-0147")["state"] == "awaiting-verdict"
    assert fired == [None]
    assert kinds_of(k, "chg-0147").count("refusal") == 0


# ---------------------------------------------------------------- 6. the AI's save-as-version
def test_an_ai_save_as_version_refuses_a_name_already_on_disk(k: GuardKernel) -> None:
    request = {"projectId": "veranza", "role": "coordinator", "requestKind": "typed-action", "action": "scene.save-as-version",
               "values": {"name": "Veranza v15"}}
    assert call(k, "tools.submit", request)["status"] == "done"
    saved = Path(scene(k).summary()["path"])
    assert saved.name == "Veranza_v15.max"
    written = saved.read_bytes()
    out = call(k, "tools.submit", request)
    assert out["status"] == "refused"
    assert out["refusal"]["code"] == "unknown-property"
    assert out["refusal"]["reason"] == "Veranza_v15.max is already on disk beside the open scene, so no version was saved. Ask again with another name."
    assert saved.read_bytes() == written


def test_applying_counts_only_writes_this_process_is_making(k: GuardKernel) -> None:
    """A Change left `applying` (a stopped Guard, or 3ds Max away) is on disk and settled later: it does not hold the
    Guard open when the app quits. Only a write this process is making does."""
    change = k.change("chg-0147")
    change["state"] = "applying"
    k.state["areas"].setdefault("unconfirmedApplies", {})["chg-0147"] = {"wasState": "awaiting-approval", "sent": True, "before": None}
    assert not k.applying()
    k.runtime.setdefault(apply_module.LIVE, set()).add("chg-0147")
    assert k.applying()
    k.runtime[apply_module.LIVE].discard("chg-0147")
    assert not k.applying()
