"""A person's decisions (core/decisions.py) on a world wired to the stand-in for 3ds Max: approve, reject, keep,
reverse and Quotes, with every check made again on live state at the moment of the decision."""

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
CRANE = "obj-vz-5120"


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


def req(**fields: Any) -> dict[str, Any]:
    return {"projectId": "veranza", "role": "coordinator", "requestKind": "typed-action", **fields}


def new_change(k: GuardKernel, request: dict[str, Any]) -> str:
    out = call(k, "tools.submit", request)
    assert out["status"] == "awaiting-decision", out
    return out["changeId"]


def scene(k: GuardKernel, window: str = "mw-01") -> Any:
    return k.max_link.standin.scene(window)  # type: ignore[union-attr]


def materials(k: GuardKernel, ids: list[str] = WALL) -> list[str]:
    return [scene(k)._objects[i].props["Material"] for i in ids]


def history(k: GuardKernel, project_id: str = "veranza") -> list[dict[str, Any]]:
    return call(k, "history.list", project_id)


def wait_until_applying(k: GuardKernel, change_id: str) -> None:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if k.change(change_id)["state"] == "applying":
            return
        time.sleep(0.005)
    raise AssertionError("the Change never started applying")


# ---------------------------------------------------------------- approve, keep, reverse
def test_approve_writes_in_3ds_max_with_a_change_record_and_history_in_order(k: GuardKernel) -> None:
    before = len(history(k))
    change = call(k, "decisions.approve", "chg-0147")
    assert change["state"] == "awaiting-verdict"
    assert change["recordId"] == "cr-0147"
    assert change["afterMedia"] == {"src": "sample-media/ba-after.jpg", "alt": "West facade in travertine, region render"}
    assert materials(k) == NEW_WALL
    record = next(r for r in k.state["records"] if r["changeId"] == "chg-0147")
    assert [i["before"] for i in record["items"]] == SEEDED_WALL
    assert all(i["after"] == "Travertine_Veranza_01" for i in record["items"])
    added = list(reversed(history(k)[: len(history(k)) - before]))
    assert [e["kind"] for e in added[:2]] == ["approval", "change-record"]
    assert added[0]["summary"] == f"Approved chg-0147: {change['title']}."
    assert added[1]["summary"] == f"Change Record cr-0147 written: {change['title']}."
    last = k.state["messages"][-1]["blocks"][0]["text"]
    assert last == "Applied in Veranza_Tower_A_v14.max as one undo step. Change Record cr-0147 is written. Keep or Reverse?"


def test_keep_then_reverse_is_refused_and_reverse_puts_the_old_materials_back(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    reversed_change = call(k, "decisions.reverse", "chg-0147")
    assert reversed_change["state"] == "reversed"
    assert reversed_change["reversedVia"] == "change-record"
    assert materials(k) == SEEDED_WALL
    assert history(k)[0]["summary"] == f"Reversed chg-0147: {reversed_change['title']}."
    assert rejected(k, "decisions.keep", "chg-0147").code == "invalid-state"


def test_keep_records_one_entry_and_an_outcome(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    count = len(history(k))
    kept = call(k, "decisions.keep", "chg-0147")
    assert kept["state"] == "kept"
    assert len(history(k)) == count + 1
    assert history(k)[0]["kind"] == "kept"
    block = k.state["messages"][-1]["blocks"][0]
    assert block == {"type": "outcome", "changeId": "chg-0147", "verdict": "kept", "text": "Kept. Change Record cr-0147 is in History."}


def test_reject_changes_nothing_and_notes_what_the_person_said(k: GuardKernel) -> None:
    out = call(k, "decisions.reject", "chg-0147", "Too warm")
    assert out["state"] == "rejected"
    assert history(k)[0]["summary"].endswith(". Note: Too warm")
    assert materials(k) == SEEDED_WALL
    assert rejected(k, "decisions.reject", "chg-0147").message == "chg-0147 is not waiting for a decision."


def test_a_second_approval_and_keep_before_approval_are_refused(k: GuardKernel) -> None:
    assert rejected(k, "decisions.keep", "chg-0147").message == "chg-0147 is not waiting for Keep or Reverse."
    call(k, "decisions.approve", "chg-0147")
    assert rejected(k, "decisions.approve", "chg-0147").message == "chg-0147 is not waiting for a decision."


def test_seeded_kept_changes_reverse_from_their_records(k: GuardKernel) -> None:
    assert call(k, "decisions.reverse", "chg-0141")["state"] == "reversed"
    assert scene(k)._objects["obj-vz-6001"].props["Intensity"] == "1.2"
    assert call(k, "decisions.reverse", "chg-0130")["state"] == "reversed"
    assert scene(k)._objects["obj-vz-5131"].layer == "SITE_Temporary"
    error = rejected(k, "decisions.reverse", "chg-0139")
    assert error.code == "objects-differ"
    assert error.details == {"objectNames": ["Canopy_Fascia_03"]}
    assert k.change("chg-0139")["state"] == "kept"
    assert call(k, "decisions.reverse", "chg-0139", {"confirmDiffering": True})["state"] == "reversed"
    assert materials(k, ["obj-vz-3101", "obj-vz-3102", "obj-vz-3103", "obj-vz-3104"]) == ["Aluminium_Brushed"] * 4


def test_a_free_script_and_an_after_check_undo_cannot_be_reversed(k: GuardKernel) -> None:
    error = rejected(k, "decisions.reverse", "chg-0128")
    assert error.code == "invalid-state"
    assert error.message == "A Free Script has no Change Record. Restore the Recovery Point taken before it instead."
    assert rejected(k, "decisions.reverse", "chg-0122").code == "invalid-state"


# ---------------------------------------------------------------- the checks, on live state
def test_an_object_locked_after_the_request_is_refused_at_approval(k: GuardKernel) -> None:
    change_id = new_change(k, req(role="modelling", action="object.transform", objectIds=[CRANE], values={"position": "1, 2, 3"}))
    call(k, "lockedSet.lock", "veranza", [CRANE])
    error = rejected(k, "decisions.approve", change_id)
    assert error.code == "locked-set"
    assert k.change(change_id)["state"] == "awaiting-approval"
    assert history(k)[0]["kind"] == "refusal"
    assert scene(k)._objects[CRANE].props["Position"] == "12000, 30500, 0"


def test_busy_max_refuses_approve_and_reverse_but_not_reject_or_keep(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    call(k, "demo.setMaxConnection", "veranza", "busy")
    assert rejected(k, "decisions.reverse", "chg-0147").code == "max-unavailable"
    assert call(k, "decisions.keep", "chg-0147")["state"] == "kept"
    assert rejected(k, "decisions.approve", "chg-0061").code in ("invalid-state", "max-unavailable")


def test_switching_the_extension_off_while_it_applies_stops_it(config: GuardConfig) -> None:
    k = make(config, step_ms=120)
    change_id = new_change(
        k,
        req(role="material", requestKind="extension-command", action="matforge.assign", objectIds=WALL, values={"material": "Travertine_Honed_MatForge"}),
    )
    caught: list[BaseException] = []

    def approve() -> None:
        try:
            call(k, "decisions.approve", change_id)
        except BaseException as error:  # noqa: BLE001 - kept for the assertion
            caught.append(error)

    worker = threading.Thread(target=approve)
    worker.start()
    wait_until_applying(k, change_id)
    call(k, "hub.setExtensionEnabled", "matforge", False)
    worker.join(10)
    assert caught and isinstance(caught[0], GuardError) and caught[0].code == "extension-off"
    assert k.change(change_id)["state"] == "awaiting-approval"
    assert materials(k) == SEEDED_WALL


def test_a_lock_taken_while_3ds_max_writes_takes_the_write_back(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    """P2 after the lock is taken again: an object locked while 3ds Max wrote makes the Guard take the write back."""
    change_id = new_change(k, req(role="modelling", action="object.transform", objectIds=[CRANE], values={"position": "1, 2, 3"}))
    link = k.max_link
    real_call = link.call  # type: ignore[union-attr]

    def call_and_lock(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        result = real_call(instance, action, values, **kw)
        if action == "object.transform":
            # A person locks the crane while 3ds Max is writing (the kernel lock is let go).
            call(k, "lockedSet.lock", "veranza", [CRANE])
        return result

    monkeypatch.setattr(link, "call", call_and_lock)
    error = rejected(k, "decisions.approve", change_id)
    assert error.code == "locked-set"
    assert k.change(change_id)["state"] == "awaiting-approval"
    assert scene(k)._objects[CRANE].props["Position"] == "12000, 30500, 0"


# ---------------------------------------------------------------- Standing Approval
def test_a_standing_approval_is_given_after_the_write_and_covers_the_next_change(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147", {"standingApproval": True})
    session = call(k, "session.get", "veranza")
    assert len(session["standingApprovals"]) == 1
    assert session["standingApprovals"][0]["group"] == {"name": "West facade cladding", "objectIds": WALL}
    out = call(
        k,
        "tools.submit",
        req(role="material", action="material.assign", objectIds=WALL, groupName="West facade cladding", values={"material": "Travertine_Veranza_02_Warm"}),
    )
    assert out["status"] == "applied-under-standing-approval"
    assert materials(k) == ["Travertine_Veranza_02_Warm"] * 3
    assert k.change(out["changeId"])["recordId"] == f"cr-{out['changeId'][4:]}"


def test_a_standing_approval_is_refused_for_a_set_aside(k: GuardKernel) -> None:
    change_id = new_change(k, req(role="modelling", action="object.set-aside", objectIds=[CRANE]))
    assert rejected(k, "decisions.approve", change_id, {"standingApproval": True}).code == "standing-approval-unavailable"
    assert k.change(change_id)["state"] == "awaiting-approval"


# ---------------------------------------------------------------- listeners
def test_a_listener_that_fails_cannot_make_the_decision_fail(k: GuardKernel) -> None:
    seen: list[str] = []

    def broken(change: dict[str, Any]) -> None:
        raise RuntimeError("listener broke")

    k.on_change(broken)
    k.on_change(lambda change: seen.append(change["state"]))
    assert call(k, "decisions.approve", "chg-0147")["state"] == "awaiting-verdict"
    assert call(k, "decisions.keep", "chg-0147")["state"] == "kept"
    assert seen[-2:] == ["awaiting-verdict", "kept"]
    assert history(k)[0]["kind"] == "kept"


def test_listeners_hear_every_decided_state(k: GuardKernel) -> None:
    seen: list[tuple[str, str]] = []
    k.on_change(lambda change: seen.append((change["id"], change["state"])))
    call(k, "decisions.approve", "chg-0147")
    call(k, "decisions.reverse", "chg-0147")
    change_id = new_change(k, req(role="modelling", action="object.set-aside", objectIds=[CRANE]))
    call(k, "decisions.reject", change_id)
    states = [s for i, s in seen if i == "chg-0147"]
    assert "applying" in states and "awaiting-verdict" in states and states[-1] == "reversed"
    assert (change_id, "rejected") in seen


# ---------------------------------------------------------------- Quotes
def picture(project_id: str = "veranza", connector_id: str = "higgsfield", amount: int = 60) -> dict[str, Any]:
    return req(projectId=project_id, role="visualisation", action="picture.generate", paid={"connectorId": connector_id, "amountCents": amount, "label": "Make a picture"})


def test_accepting_a_quote_spends_once_and_runs_its_step(k: GuardKernel) -> None:
    out = call(k, "tools.submit", picture())
    assert out["status"] == "quoted"
    ran: list[dict[str, Any]] = []
    k.quote_ran[out["quoteId"]] = lambda quote: ran.append(dict(quote))
    spend = k.project("veranza")["spendCents"]
    quote = call(k, "decisions.acceptQuote", out["quoteId"])
    assert quote["state"] == "ran"
    assert ran and ran[0]["id"] == out["quoteId"] and ran[0]["amountCents"] == 60
    assert k.project("veranza")["spendCents"] == spend + 60
    assert history(k)[0]["kind"] == "spend"
    assert out["quoteId"] not in k.quote_ran
    assert rejected(k, "decisions.acceptQuote", out["quoteId"]).message == f"{out['quoteId']} is not waiting."


def test_a_quote_whose_step_fails_spends_nothing_and_still_waits(k: GuardKernel) -> None:
    out = call(k, "tools.submit", picture())
    spend = k.project("veranza")["spendCents"]
    lines = [dict(line) for line in k.state["spendLines"]["veranza"]]

    def broken(quote: dict[str, Any]) -> None:
        raise RuntimeError("step broke")

    k.quote_ran[out["quoteId"]] = broken
    error = rejected(k, "decisions.acceptQuote", out["quoteId"])
    assert error.message == f"The step for Quote {out['quoteId']} could not be made, so nothing was spent. The Quote still waits."
    assert k.project("veranza")["spendCents"] == spend
    assert k.state["spendLines"]["veranza"] == lines
    assert k.quote_of(out["quoteId"])["state"] == "awaiting"


def test_a_quote_is_checked_again_when_it_is_accepted(k: GuardKernel) -> None:
    out = call(k, "tools.submit", picture())
    spend = k.project("veranza")["spendCents"]
    call(k, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": True})
    rejected(k, "decisions.acceptQuote", out["quoteId"])
    assert k.project("veranza")["spendCents"] == spend


def test_switching_a_connector_off_refuses_the_quote_and_a_decline_spends_nothing(k: GuardKernel) -> None:
    out = call(k, "tools.submit", picture())
    connector = next(c for c in k.state["connectors"] if c["id"] == "higgsfield")
    was = connector["state"]
    connector["state"] = "signed-out"
    assert rejected(k, "decisions.acceptQuote", out["quoteId"]).code == "connector-unavailable"
    connector["state"] = was
    declined = call(k, "decisions.declineQuote", out["quoteId"])
    assert declined["state"] == "declined"
    assert history(k)[0]["summary"] == f"Declined Quote {out['quoteId']}: {declined['label']}. Nothing was spent."
