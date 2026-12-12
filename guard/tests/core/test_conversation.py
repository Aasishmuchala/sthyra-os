"""The conversation (core/conversation.py): reading it, the suggested and scripted requests, the fixed reply to free
text, and what the carrier allows. The submit path is replaced here by a fake, so only the conversation is tested."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core.conversation import FIXED_REPLY, NEEDS_THE_KEY
from sthyra_guard.core.scenarios import SCENARIOS
from sthyra_guard.errors import NOT_BUILT, UNDEFINED, GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import open_guard, read_world

NOW = "2026-12-09T10:00:00.000Z"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def messages(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    return call(k, "conversation.get", project_id)["messages"]


def fake_submit(outcome: dict[str, Any], seen: list[dict[str, Any]]) -> Any:
    def submit(k: GuardKernel, request: dict[str, Any]) -> dict[str, Any]:
        seen.append(request)
        return dict(outcome)

    return submit


def registered_ids(k: GuardKernel) -> set[str]:
    return {r["request"]["id"] if isinstance(r["request"], dict) else r["request"].id for r in k.registered}


def register_the_worlds_requests(k: GuardKernel, contract_dir: Path) -> None:
    """Stands in for the modules that register the sample world's scripted requests, where they are not built yet."""
    have = registered_ids(k)
    for entry in read_world(contract_dir)["registered"]:
        if entry["id"] in have:
            continue
        run = lambda id=entry["id"]: [{"type": "text", "text": f"Ran {id}."}]  # noqa: E731
        k.register_requests(entry["group"], [{"id": entry["id"], "projectId": entry["projectId"], "label": entry["label"], "role": entry["role"], "run": run}])


# ---------------------------------------------------------------- reading
def test_the_conversation_of_a_project(world: GuardKernel) -> None:
    conversation = call(world, "conversation.get", "veranza")
    assert set(conversation) == {"projectId", "messages", "plans", "quotes", "changes", "proposals"}
    assert conversation["messages"] == [m for m in world.state["messages"] if m["projectId"] == "veranza"]
    assert set(conversation["quotes"]) == {q["id"] for q in world.state["quotes"] if q["projectId"] == "veranza"}
    assert "chg-0147" in conversation["changes"] and "standingApproval" in conversation["changes"]["chg-0147"]
    plan = conversation["plans"]["plan-0052"]
    for step in plan["steps"]:
        if step.get("quoteId") == "q-0031":
            assert step["status"] == "done"
        if step.get("changeId") == "chg-0147":
            assert step["status"] == "waiting"
    assert refused(world, "conversation.get", "nowhere").code == "not-found"


def test_three_suggestions_for_every_project(world: GuardKernel) -> None:
    veranza = call(world, "conversation.suggestions", "veranza")
    assert [s["id"] for s in veranza] == [s["id"] for s in SCENARIOS if s["projectId"] == "veranza"]
    assert all(s["projectId"] == "veranza" for s in veranza)
    project = call(world, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": "x"})
    plain = call(world, "conversation.suggestions", project["id"])
    assert [s["id"] for s in plain] == ["elm-yard:look-selection", "elm-yard:references", "elm-yard:spend"]


# ---------------------------------------------------------------- the scripted sample requests
def test_sample_requests_wait_for_every_scripted_request_of_the_world(world: GuardKernel, contract_dir: Path) -> None:
    assert [g["group"] for g in call(world, "conversation.sampleRequests", "alder")] == ["Suggested"]
    missing = [e for e in read_world(contract_dir)["registered"] if e["projectId"] == "veranza" and e["id"] not in registered_ids(world)]
    if missing:
        error = refused(world, "conversation.sampleRequests", "veranza")
        assert (error.code, error.message) == ("invalid-state", NOT_BUILT)
        error = refused(world, "conversation.send", "veranza", {"text": "", "suggestionId": missing[0]["id"]})
        assert (error.code, error.message) == ("invalid-state", NOT_BUILT)
    register_the_worlds_requests(world, contract_dir)
    groups = call(world, "conversation.sampleRequests", "veranza")
    assert [g["group"] for g in groups][:2] == ["Suggested", "Free Script"]
    assert "veranza-light-c03" in [r["id"] for r in next(g for g in groups if g["group"] == "Lighting")["requests"]]
    assert all(r["projectId"] == "veranza" for g in groups for r in g["requests"])


def test_a_registered_request_runs_and_replies(world: GuardKernel) -> None:
    refusal = {"code": "locked-set", "reason": "No."}
    world.register_requests(
        "Test",
        [
            {"id": "alder-test-done", "projectId": "alder", "label": "Do it", "role": "lighting", "run": lambda: [{"type": "text", "text": "Done."}]},
            {"id": "alder-test-plain", "projectId": "alder", "label": "Plain", "run": lambda: [{"type": "text", "text": "Plain."}]},
            {"id": "alder-test-refused", "projectId": "alder", "label": "Refuse it", "run": lambda: [{"type": "refusal", "refusal": refusal}]},
        ],
    )
    groups = call(world, "conversation.sampleRequests", "alder")
    assert [g["group"] for g in groups] == ["Suggested", "Test"]
    assert [r["id"] for r in groups[1]["requests"]] == ["alder-test-done", "alder-test-plain", "alder-test-refused"]
    assert call(world, "conversation.send", "alder", {"text": "ignored", "suggestionId": "alder-test-done"}) is UNDEFINED
    person, reply = messages(world, "alder")[-2:]
    assert person["author"]["kind"] == "person" and person["blocks"] == [{"type": "text", "text": "Do it"}]
    assert reply["author"] == {"kind": "role", "role": "lighting"} and reply["blocks"] == [{"type": "text", "text": "Done."}]
    call(world, "conversation.send", "alder", {"text": "", "suggestionId": "alder-test-plain"})
    assert messages(world, "alder")[-1]["author"] == {"kind": "role", "role": "coordinator"}
    call(world, "conversation.send", "alder", {"text": "", "suggestionId": "alder-test-refused"})
    assert messages(world, "alder")[-1]["author"] == {"kind": "guard"}
    # Another Project's scripted request is not this Project's.
    assert refused(world, "conversation.send", "cedar", {"text": "", "suggestionId": "alder-test-done"}).code == "not-found"


# ---------------------------------------------------------------- sending
def test_free_text_gets_the_fixed_reply(world: GuardKernel) -> None:
    before = len(messages(world, "veranza"))
    call(world, "conversation.send", "veranza", {"text": "  Make the lobby brighter  "})
    said = messages(world, "veranza")[before:]
    assert said[0]["id"] == "msg-1000" and said[0]["at"] == NOW
    assert said[0]["author"] == {"kind": "person", "person": world.person()}
    assert said[0]["blocks"] == [{"type": "text", "text": "Make the lobby brighter"}]
    assert said[1]["author"] == {"kind": "role", "role": "coordinator"}
    assert said[1]["blocks"] == [{"type": "text", "text": FIXED_REPLY}]


def test_attachments_on_an_nda_project_are_withheld(world: GuardKernel) -> None:
    attachment = {"fileName": "ref.jpg", "media": {"src": "x.jpg", "alt": "A reference"}}
    call(world, "conversation.send", "birchfield", {"text": "", "attachments": [attachment]})
    person, reply = messages(world, "birchfield")[-2:]
    assert person["blocks"] == [{"type": "attachment", "fileName": "ref.jpg", "media": attachment["media"], "withheldFromAi": True}]
    assert [b["text"] for b in reply["blocks"]] == [
        FIXED_REPLY,
        "On an NDA Project your attached pictures stay on this workstation and are withheld from the AI.",
    ]


def test_what_send_refuses(world: GuardKernel) -> None:
    assert refused(world, "conversation.send", "veranza", {"text": "   "}).message == "A message needs text or an attachment."
    assert refused(world, "conversation.send", "veranza", {"text": "", "suggestionId": "nope"}).message == "There is no suggested request nope."
    world.project("cedar")["archived"] = True
    before = len(world.state["messages"])
    assert refused(world, "conversation.send", "cedar", {"text": "Hello"}).code == "project-archived"
    assert len(world.state["messages"]) == before


@pytest.mark.parametrize(
    ("outcome", "kinds", "author"),
    [
        ({"status": "done", "rows": [{"label": "A", "value": "B"}]}, ["text", "look-result"], {"kind": "role", "role": "coordinator"}),
        ({"status": "awaiting-decision", "changeId": "chg-0200"}, ["text", "change"], {"kind": "role", "role": "coordinator"}),
        ({"status": "applied-under-standing-approval", "changeId": "chg-0200"}, ["notice", "change"], {"kind": "role", "role": "coordinator"}),
        ({"status": "refused", "refusal": {"code": "max-busy", "reason": "Busy."}}, ["refusal"], {"kind": "guard"}),
    ],
)
def test_a_scenario_replies_from_its_outcome(world: GuardKernel, outcome: dict[str, Any], kinds: list[str], author: dict[str, Any]) -> None:
    seen: list[dict[str, Any]] = []
    world.install_submit(fake_submit(outcome, seen))
    call(world, "conversation.send", "veranza", {"text": "", "suggestionId": "veranza-look-selection"})
    assert seen == [{"role": "coordinator", "requestKind": "typed-action", "action": "selection.read", "projectId": "veranza", "requestedBy": world.person()}]
    person, reply = messages(world, "veranza")[-2:]
    assert person["blocks"] == [{"type": "text", "text": "What is selected in the scene?"}]
    assert [b["type"] for b in reply["blocks"]] == kinds
    assert reply["author"] == author
    if outcome["status"] == "done":
        assert reply["blocks"][1] == {"type": "look-result", "title": "Selection and current materials", "rows": outcome["rows"]}


def test_a_quoted_scenario_makes_its_picture_when_the_quote_runs(world: GuardKernel) -> None:
    seen: list[dict[str, Any]] = []
    world.install_submit(fake_submit({"status": "quoted", "quoteId": "q-0099", "warning": False}, seen))
    call(world, "conversation.send", "cedar", {"text": "", "suggestionId": "cedar-concept"})
    assert seen[0]["paid"] == {"connectorId": "higgsfield", "amountCents": 45, "label": "Concept sketch of the entrance"}
    assert messages(world, "cedar")[-1]["blocks"][-1] == {"type": "quote", "quoteId": "q-0099"}
    ran = world.quote_ran["q-0099"]
    ran({"id": "q-0099", "projectId": "cedar", "role": "visualisation", "connectorName": "Higgsfield", "amountCents": 45})
    picture = world.state["pictures"][0]
    assert (picture["label"], picture["watermarked"], picture["canSendToClient"]) == ("concept", True, False)
    assert picture["cannotSendReason"] == "A Concept can never be delivered to a client."
    assert picture["madeNote"]["model"] == "Sketch" and picture["madeNote"]["costCents"] == 45
    block = messages(world, "cedar")[-1]["blocks"][0]
    assert block["type"] == "picture" and block["pictureId"] == picture["id"]
    # The scenario table is untouched by what was sent.
    assert next(s for s in SCENARIOS if s["id"] == "cedar-concept")["request"].get("projectId") is None


# ---------------------------------------------------------------- with the carrier
@pytest.fixture
def carrier(tmp_path: Path, contract_dir: Path) -> GuardKernel:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    k = open_guard(config, clock=FixedClock.at(NOW), options={})
    folder = tmp_path / "studio" / "Veranza"
    call(k, "projects.create", {"name": "Veranza", "setting": "cloud-allowed", "capCents": 1000, "folder": str(folder)})
    return k


def test_with_the_carrier_free_text_needs_the_studio_key(carrier: GuardKernel) -> None:
    before = len(carrier.state["messages"])
    error = refused(carrier, "conversation.send", "veranza", {"text": "Make the lobby brighter"})
    assert (error.code, error.message) == ("invalid-state", NEEDS_THE_KEY)
    assert len(carrier.state["messages"]) == before


def test_with_the_carrier_only_the_plain_suggestions(carrier: GuardKernel) -> None:
    ids = [s["id"] for s in call(carrier, "conversation.suggestions", "veranza")]
    assert ids == ["veranza:look-selection", "veranza:references", "veranza:spend"]
    assert [g["group"] for g in call(carrier, "conversation.sampleRequests", "veranza")] == ["Suggested"]
    assert refused(carrier, "conversation.send", "veranza", {"text": "", "suggestionId": "veranza-move-podium"}).code == "not-found"
    seen: list[dict[str, Any]] = []
    carrier.install_submit(fake_submit({"status": "done", "rows": []}, seen))
    call(carrier, "conversation.send", "veranza", {"text": "", "suggestionId": "veranza:spend"})
    assert seen[0]["action"] == "spend.summary"
    assert messages(carrier, "veranza")[-1]["blocks"][0] == {"type": "text", "text": "Here is what this Project has spent this month."}
