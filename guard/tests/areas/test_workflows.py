"""Workflows (areas/workflows.py) on a world wired to the stand-in for 3ds Max: every step through the Guard, the
waits for Quotes and approvals, studio data on disk, and the carrier's refusal to draft.

Approving, accepting and declining belong to core/decisions.py; here a decision is made the way it reports itself to
the areas (the Change or Quote's new state, then `notify_change` / `notify_quote`), so only the Workflow is tested."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.areas.workflows import FREE_SCRIPT_REFUSED, NAME_NEEDED, WRITTEN_IN_CONVERSATION
from sthyra_guard.errors import GuardError
from sthyra_guard.jsonio import read_json
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin.role_work_proposals import REFERENCE_SUMMARY
from sthyra_guard.world import create_world, load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"
REFERENCE = "wf-reference-to-material"
DUSK = "wf-dusk-set"
TIDY = "wf-tidy-scene"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def decide_quote(k: GuardKernel, quote_id: str, state: str) -> None:
    with k.lock:
        quote = k.quote_of(quote_id)
        quote["state"] = state
        k.notify_quote(quote)


def decide_change(k: GuardKernel, change_id: str, state: str) -> None:
    with k.lock:
        change = k.change(change_id)
        change["state"] = state
        k.notify_change(change)


def run_state(k: GuardKernel, run_id: str) -> dict[str, Any]:
    return call(k, "workflows.getRun", run_id)


def blocks(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    return [b for m in call(k, "conversation.get", project_id)["messages"] for b in m["blocks"]]


def selected_materials(k: GuardKernel) -> list[Any]:
    return [r["material"] for r in call(k, "scene.objects", "veranza", {"selectedOnly": True})["rows"]]


def to_change_step(k: GuardKernel) -> dict[str, Any]:
    started = call(k, "workflows.run", REFERENCE, "veranza")
    assert started["state"] == "waiting-quote"
    decide_quote(k, started["steps"][1]["quoteId"], "ran")
    waiting = run_state(k, started["id"])
    assert waiting["state"] == "waiting-approval" and waiting["atStep"] == 3
    return waiting


# ---------------------------------------------------------------- studio data
def test_workflows_are_studio_data_in_workstation_workflows_json(k: GuardKernel, config: GuardConfig) -> None:
    path = config.workstation_dir / "workflows.json"
    stored = read_json(path)
    assert [w["id"] for w in stored["workflows"]] == [w["id"] for w in call(k, "workflows.list")]
    assert len(stored["runs"]) == 2

    saved = call(k, "workflows.saveFromPlan", "plan-0052", "Facade travertine")
    run = call(k, "workflows.run", REFERENCE, "veranza")
    stored = read_json(path)
    assert stored["workflows"][0]["id"] == saved["id"]
    assert stored["runs"][0]["id"] == run["id"] and stored["runTask"][run["id"]]

    k.persist()  # what /rpc does after every method; k.call does not
    # workflows.json is read first: the kernel's copy in areas/ does not win over it.
    copy = config.workstation_dir / "areas" / "workflows.json"
    copy.write_text(copy.read_text(encoding="utf-8").replace("Facade travertine", "Stale name"), encoding="utf-8")
    again = load_guard(config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert call(again, "workflows.get", saved["id"])["name"] == "Facade travertine"
    assert call(again, "workflows.getRun", run["id"])["state"] == "waiting-quote"
    # The run still moves on after the restart: its listeners are the new Guard's.
    decide_quote(again, run["steps"][1]["quoteId"], "ran")
    assert call(again, "workflows.getRun", run["id"])["state"] == "waiting-approval"
    assert read_json(path)["runs"][0]["state"] == "waiting-approval"


def test_seeds_and_not_found(k: GuardKernel) -> None:
    listed = call(k, "workflows.list")
    assert sorted(w["id"] for w in listed) == ["wf-dusk-set", "wf-pre-render-slim", "wf-reference-to-material", "wf-tidy-scene"]
    assert sum(len(w["runs"]) for w in listed) == 2
    assert refused(k, "workflows.get", "wf-nope").code == "not-found"
    assert refused(k, "workflows.getRun", "wfrun-nope").code == "not-found"
    assert refused(k, "workflows.run", REFERENCE, "nowhere").code == "not-found"


# ---------------------------------------------------------------- a run through the Guard
def test_a_run_waits_for_its_quote_then_its_change_and_never_applies_by_itself(k: GuardKernel) -> None:
    before = selected_materials(k)
    waiting = to_change_step(k)
    change_id = waiting["steps"][2]["changeId"]
    assert call(k, "changes.get", change_id)["state"] == "awaiting-approval"
    assert call(k, "changes.get", change_id)["action"] == "matforge.assign"
    assert selected_materials(k) == before
    task = next(t for t in call(k, "tasks.list", "veranza") if (t.get("link") or {}).get("id") == waiting["id"])
    assert task["state"] == "waiting" and task["detail"] == f"Waiting for your decision on {change_id}."

    decide_change(k, change_id, "awaiting-verdict")
    done = run_state(k, waiting["id"])
    assert done["state"] == "done"
    assert [s["status"] for s in done["steps"]] == ["done", "done", "done", "done"]
    task = next(t for t in call(k, "tasks.list", "veranza") if t["id"] == task["id"])
    assert (task["state"], task["progress"], task["detail"]) == ("done", 1, "Done")
    assert {"type": "workflow-run", "runId": waiting["id"]} in blocks(k, "veranza")
    assert {"type": "change", "changeId": change_id} in blocks(k, "veranza")
    assert call(k, "projects.get", "veranza")["lastActivityText"] == 'Workflow "Reference to material" finished'


def test_a_declined_quote_a_rejected_change_and_a_change_the_guard_undid_stop_the_run(k: GuardKernel) -> None:
    declined = call(k, "workflows.run", REFERENCE, "veranza")
    quote_id = declined["steps"][1]["quoteId"]
    decide_quote(k, quote_id, "declined")
    stopped = run_state(k, declined["id"])
    assert stopped["state"] == "stopped"
    assert stopped["steps"][1] == {"n": 2, "status": "stopped", "quoteId": quote_id, "note": f"Quote {quote_id} was declined. Nothing was spent."}

    waiting = to_change_step(k)
    first = waiting["steps"][2]["changeId"]
    decide_change(k, first, "rejected")
    stopped = run_state(k, waiting["id"])
    assert (stopped["state"], stopped["atStep"], stopped["steps"][2]["status"]) == ("stopped", 3, "stopped")
    task = next(t for t in call(k, "tasks.list", "veranza") if (t.get("link") or {}).get("id") == waiting["id"])
    assert (task["state"], task["detail"], task["error"]) == ("failed", "Stopped at step 3", f"{first} was rejected. Nothing changed in the scene.")

    retried = call(k, "workflows.retryStep", waiting["id"])
    assert retried["state"] == "waiting-approval"
    assert retried["steps"][2]["changeId"] not in (None, first)
    assert refused(k, "workflows.retryStep", waiting["id"]).code == "invalid-state"

    decide_change(k, retried["steps"][2]["changeId"], "reversed")
    undone = run_state(k, waiting["id"])
    assert undone["state"] == "stopped" and undone["steps"][2]["status"] == "reversed"
    assert undone["steps"][2]["note"].startswith("The Guard undid ")


def test_stop_run_leaves_the_change_waiting_and_two_runs_do_not_move_each_other(k: GuardKernel) -> None:
    a = call(k, "workflows.run", DUSK, "veranza")
    b = call(k, "workflows.run", DUSK, "veranza")
    change_a, change_b = a["steps"][0]["changeId"], b["steps"][0]["changeId"]
    assert change_a != change_b
    names = [i["objectName"] for i in call(k, "changes.get", change_a)["items"]]
    assert names and all(n.startswith(("Sun_", "Light_Facade_Wash_")) for n in names)

    decide_change(k, change_a, "awaiting-verdict")
    moved = run_state(k, a["id"])
    assert (moved["atStep"], moved["state"]) == (2, "waiting-quote")
    assert run_state(k, b["id"])["state"] == "waiting-approval"

    stopped = call(k, "workflows.stopRun", b["id"])
    assert stopped["state"] == "stopped" and stopped["steps"][0]["note"].startswith("Stopped by ")
    assert call(k, "changes.get", change_b)["state"] == "awaiting-approval"
    decide_change(k, change_b, "awaiting-verdict")
    assert run_state(k, b["id"])["state"] == "stopped"
    assert refused(k, "workflows.stopRun", b["id"]).code == "invalid-state"


def test_refusals_stop_the_run_with_the_guards_reason(k: GuardKernel) -> None:
    busy = call(k, "workflows.run", REFERENCE, "alder")
    assert (busy["state"], busy["atStep"]) == ("stopped", 1)
    assert busy["steps"][0]["note"].startswith("3ds Max is busy")
    call(k, "demo.setMaxConnection", "alder", "connected")
    assert call(k, "workflows.run", REFERENCE, "alder")["state"] == "waiting-quote"

    cedar = call(k, "workflows.run", REFERENCE, "cedar")
    assert cedar["steps"][0]["note"] == "Cedar Row has no Attached Scene. Attach an open 3ds Max scene in the Max panel first."
    nda = call(k, "workflows.run", REFERENCE, "birchfield")
    assert (nda["state"], nda["atStep"], nda["steps"][0]["status"]) == ("stopped", 2, "done")
    assert "Birchfield House is an NDA Project" in nda["steps"][1]["note"] and "quoteId" not in nda["steps"][1]
    refusal = [b for b in blocks(k, "birchfield") if b["type"] == "refusal"][-1]
    assert refusal["refusal"]["code"] == "nda"

    next(p for p in k.state["projects"] if p["id"] == "veranza")["archived"] = True
    archived = call(k, "workflows.run", TIDY, "veranza")
    assert archived["state"] == "stopped" and "archived" in archived["steps"][0]["note"]


def test_a_step_the_guard_cannot_take_and_a_standing_approval(k: GuardKernel) -> None:
    def failing(kernel: GuardKernel, request: dict[str, Any]) -> dict[str, Any]:
        raise GuardError("max-unavailable", "3ds Max did not answer.")

    k.install_submit(failing)
    stopped = call(k, "workflows.run", TIDY, "veranza")
    assert stopped["state"] == "stopped" and stopped["steps"][0]["note"] == "3ds Max did not answer."
    assert {"type": "notice", "tone": "warning", "text": "3ds Max did not answer."} in blocks(k, "veranza")

    seen: list[dict[str, Any]] = []

    def standing(kernel: GuardKernel, request: dict[str, Any]) -> dict[str, Any]:
        seen.append(request)
        if request["action"] == "object.set-aside":
            return {"status": "applied-under-standing-approval", "changeId": "chg-0999"}
        return {"status": "done", "level": "look", "rows": []}

    k.install_submit(standing)
    done = call(k, "workflows.run", TIDY, "veranza")
    assert done["state"] == "done"
    assert done["steps"][2] == {"n": 3, "status": "done", "changeId": "chg-0999", "note": "Applied under your Standing Approval."}
    # Every step is asked by this Seat's person, on the selection where the step is a Change.
    assert all(r["requestedBy"]["name"] == k.person()["name"] for r in seen)
    selected = {o["name"] for o in k.objects("veranza") if o["id"] in seen[-1]["objectIds"]}
    assert selected == set(k.state["maxStatus"]["veranza"]["selection"]["names"])


# ---------------------------------------------------------------- saving a Workflow
def test_save_reads_levels_from_the_guards_tables_and_refuses_free_scripts(k: GuardKernel) -> None:
    draft = call(k, "workflows.draft", "Match the facade to the photo and assign it.")
    assert draft["name"] == "Match the facade to the photo and assign it"
    assert draft["writtenFrom"] == "Match the facade to the photo and assign it."
    assert len(draft["steps"]) == 4
    assert refused(k, "workflows.draft", "   ").code == "invalid-input"
    assert call(k, "workflows.draft", "a" * 60 + "!")["name"] == "a" * 47 + "…"
    # Cut at 47, then the spaces at the end go: "Take the reference the reference the reference" and the mark.
    assert call(k, "workflows.draft", "Take " + "the reference " * 6)["name"] == "Take the reference the reference the reference…"

    script = {"n": 5, "text": "Run a script", "requestKind": "free-script", "action": "free-script.propose", "role": "technical", "level": "change", "paid": False, "approvalPoint": True}
    error = refused(k, "workflows.save", {**draft, "name": "With a script", "steps": [*draft["steps"], script]})
    assert (error.code, error.message) == ("invalid-input", FREE_SCRIPT_REFUSED)
    assert refused(k, "workflows.save", {**draft, "name": "  "}).message == NAME_NEEDED
    assert refused(k, "workflows.save", {**draft, "steps": []}).code == "invalid-input"
    assert refused(k, "workflows.save", {**draft, "steps": [{**draft["steps"][0], "text": " "}]}).message == "Step 1 needs a sentence."
    unknown = refused(k, "workflows.save", {**draft, "steps": [{**draft["steps"][0], "action": "scene.delete-everything"}]})
    assert unknown.code == "invalid-input"
    assert refused(k, "workflows.save", None).code == "invalid-input"

    sneaky = [{**s, "approvalPoint": False, "paid": False, "level": "look"} for s in draft["steps"]]
    saved = call(k, "workflows.save", {**draft, "name": "No stops", "summary": "", "steps": sneaky})
    assert [(s["level"], s["paid"], s["approvalPoint"]) for s in saved["steps"]] == [
        ("look", False, False),
        ("add", True, False),
        ("change", False, True),
        ("look", False, False),
    ]
    assert saved["summary"] == REFERENCE_SUMMARY
    assert call(k, "workflows.list")[0]["id"] == saved["id"]

    # An Extension switched off is still a step the Guard knows; its level is the Hub's.
    call(k, "hub.setExtensionEnabled", "matforge", False)
    off = call(k, "workflows.save", {**draft, "name": "Off", "steps": sneaky})
    assert [s["level"] for s in off["steps"]] == ["look", "add", "change", "look"]


def test_save_from_plan_rename_and_remove(k: GuardKernel) -> None:
    plan = call(k, "conversation.get", "veranza")["plans"]["plan-0052"]
    saved = call(k, "workflows.saveFromPlan", "plan-0052", " Facade travertine ")
    assert saved["name"] == "Facade travertine"
    assert [s["text"] for s in saved["steps"]] == [s["text"] for s in plan["steps"]]
    assert [s["action"] for s in saved["steps"]] == ["selection.read", "matforge.build-from-photo", "material.assign"]
    assert saved["steps"][2]["approvalPoint"] is True
    assert refused(k, "workflows.saveFromPlan", "plan-nope", "X").code == "not-found"
    assert refused(k, "workflows.saveFromPlan", "plan-0052", " ").code == "invalid-input"

    # A Free Script step is left out, and the summary says so.
    stored = next(p for p in k.state["plans"] if p["id"] == "plan-0052")
    stored["steps"].append({"n": 4, "text": "Run a script", "role": "technical", "level": "change", "requestKind": "free-script", "paid": False, "status": "pending"})
    trimmed = call(k, "workflows.saveFromPlan", "plan-0052", "Without the script")
    assert len(trimmed["steps"]) == 3 and "One Free Script step was left out" in trimmed["summary"]

    assert refused(k, "workflows.rename", REFERENCE, "").code == "invalid-input"
    assert call(k, "workflows.rename", REFERENCE, "Photo to material")["name"] == "Photo to material"
    seeded_runs = [r["id"] for r in call(k, "workflows.get", "wf-pre-render-slim")["runs"]]
    call(k, "workflows.remove", "wf-pre-render-slim")
    assert "wf-pre-render-slim" not in [w["id"] for w in call(k, "workflows.list")]
    assert refused(k, "workflows.remove", "wf-pre-render-slim").code == "not-found"
    # Its runs are kept, so a run's address still opens.
    assert call(k, "workflows.getRun", seeded_runs[0])["workflowName"] == "Pre-render and slim"
    retried = call(k, "workflows.retryStep", seeded_runs[0])
    assert retried["state"] == "stopped" and retried["steps"][1]["note"] == "This step is no longer in the Workflow."


# ---------------------------------------------------------------- with the carrier
def test_with_the_carrier_a_workflow_is_written_in_the_conversation(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    k = open_guard(config, clock=FixedClock.at(NOW), options={})
    error = refused(k, "workflows.draft", "Match the facade to the photo")
    assert (error.code, error.message) == ("invalid-state", WRITTEN_IN_CONVERSATION)
    assert call(k, "workflows.list") == []
    step = {"n": 1, "text": "Summarise the scene", "requestKind": "typed-action", "action": "scene.summary", "role": "coordinator", "level": "look", "paid": False, "approvalPoint": False}
    saved = call(k, "workflows.save", {"name": "Look first", "summary": " ", "writtenFrom": "Tell me what is in the scene.", "steps": [step]})
    assert saved["summary"] == "Tell me what is in the scene."
    assert read_json(config.workstation_dir / "workflows.json")["workflows"][0]["id"] == saved["id"]
