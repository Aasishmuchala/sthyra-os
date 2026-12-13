"""Proposals (areas/proposals.py) on a world wired to the stand-in for 3ds Max: options chosen through the Guard,
an Add's objects made in the attached scene only when the Guard answers done, the terrace job, and the carrier."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.areas.proposals import LIGHT_PROPERTY
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin.role_work_proposals import PLANTING_GATE, SEEDED_PROPOSAL_ID
from sthyra_guard.world import create_world, load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"
REQUESTS = [
    ("Lighting", "veranza-light-c03"),
    ("Cameras", "veranza-cameras-court"),
    ("Landscape", "veranza-planting-podium"),
    ("Modelling", "veranza-component-louvres"),
    ("Several Roles", "veranza-terrace-roles"),
]


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def ask(k: GuardKernel, request_id: str) -> list[dict[str, Any]]:
    call(k, "conversation.send", "veranza", {"text": "", "suggestionId": request_id})
    return call(k, "conversation.get", "veranza")["messages"][-1]["blocks"]


def proposal_from(k: GuardKernel, request_id: str) -> dict[str, Any]:
    block = next(b for b in ask(k, request_id) if b["type"] == "proposal")
    return call(k, "proposals.get", block["proposalId"])


def on_layer(k: GuardKernel, layer: str) -> list[dict[str, Any]]:
    return [o for o in k.objects("veranza") if o["layer"] == layer]


def test_the_seeded_proposal_and_the_five_requests_in_stand_in_and_test_modes(k: GuardKernel) -> None:
    seeded = call(k, "proposals.get", SEEDED_PROPOSAL_ID)
    assert (seeded["state"], seeded["projectId"], seeded["kind"]) == ("open", "veranza", "lighting-match")
    assert SEEDED_PROPOSAL_ID in call(k, "conversation.get", "veranza")["proposals"]
    mine = [(r["group"], r["request"]["id"]) for r in k.registered if r["request"]["id"] in dict(REQUESTS).values()]
    assert mine == REQUESTS
    assert refused(k, "proposals.get", "prop-none").code == "not-found"
    assert refused(k, "proposals.choose", "prop-none", "opt-a").code == "not-found"
    assert refused(k, "proposals.dismiss", "prop-none").code == "not-found"
    assert refused(k, "proposals.choose", SEEDED_PROPOSAL_ID, "opt-z").code == "not-found"


def test_making_a_proposal_changes_nothing(k: GuardKernel) -> None:
    changes = len(call(k, "changes.list", "veranza"))
    history = len(call(k, "history.list", "veranza"))
    proposal = proposal_from(k, "veranza-light-c03")
    assert proposal["state"] == "open" and proposal["extensionName"] == "MaxGaffer" and len(proposal["options"]) == 3
    # What an option does stays in the area: a person reads only the option.
    assert "lights" not in proposal["options"][0]
    assert len(call(k, "changes.list", "veranza")) == changes
    assert len(call(k, "history.list", "veranza")) == history


def test_a_lighting_option_is_a_change_that_waits_naming_every_light_of_its_rows(k: GuardKernel) -> None:
    proposal = proposal_from(k, "veranza-light-c03")
    option = proposal["options"][0]
    lights_before = [o for o in k.objects("veranza") if o["kind"] == "light"]
    chosen = call(k, "proposals.choose", proposal["id"], option["id"])
    assert (chosen["state"], chosen["chosenOptionId"], chosen["outcome"]["status"]) == ("chosen", option["id"], "awaiting-decision")
    change = call(k, "changes.get", chosen["outcome"]["changeId"])
    assert (change["state"], change["requestKind"], change["action"], change["kind"]) == (
        "awaiting-approval",
        "extension-command",
        "maxgaffer.match-camera",
        "set-property",
    )
    assert change["group"]["name"] == "Lights for C03"
    rows = {r["label"]: r["value"] for r in option["rows"]}
    assert {i["objectName"]: i["after"] for i in change["items"]} == rows
    assert all(i["property"] == LIGHT_PROPERTY and i["before"] == "As lit now" for i in change["items"])
    # Nothing in the scene moved: the Change waits for a person.
    assert [o for o in k.objects("veranza") if o["kind"] == "light"] == lights_before
    assert refused(k, "proposals.choose", proposal["id"], proposal["options"][1]["id"]).code == "invalid-state"
    assert refused(k, "proposals.dismiss", proposal["id"]).code == "invalid-state"


def test_a_camera_option_is_refused_while_its_extension_is_off_then_adds_one_camera(k: GuardKernel) -> None:
    proposal = proposal_from(k, "veranza-cameras-court")
    out = call(k, "proposals.choose", proposal["id"], "opt-a")
    assert out["state"] == "open" and out["outcome"]["refusal"]["code"] == "extension-off"
    call(k, "hub.setExtensionEnabled", "maxdirector", True)
    changes = call(k, "changes.list", "veranza")
    count = len(k.objects("veranza"))
    chosen = call(k, "proposals.choose", proposal["id"], "opt-a")
    assert chosen["state"] == "chosen" and chosen["outcome"]["level"] == "add"
    assert chosen["outcome"]["rows"] == [{"label": "Sthyra_Cam_Court_A", "value": "Sthyra_Cameras"}]
    assert call(k, "changes.list", "veranza") == changes
    assert len(k.objects("veranza")) == count + 1
    # The camera is in the scene 3ds Max (the stand-in) holds, not only in the Guard's record.
    [camera] = [o for o in on_layer(k, "Sthyra_Cameras") if o["name"] == "Sthyra_Cam_Court_A"]
    assert camera["kind"] == "camera"
    assert call(k, "projects.get", "veranza")["lastActivityText"] == "Eye level from the drop-off added on Sthyra_Cameras"


def test_planting_carries_its_gate_and_adds_its_proxies(k: GuardKernel) -> None:
    planting = proposal_from(k, "veranza-planting-podium")
    assert planting["gate"] == PLANTING_GATE and len(planting["options"]) == 2
    out = call(k, "proposals.choose", planting["id"], "opt-b")
    assert out["outcome"]["status"] == "done"
    assert len(on_layer(k, "Sthyra_Planting")) == 5

    louvres = proposal_from(k, "veranza-component-louvres")
    assert call(k, "proposals.dismiss", louvres["id"])["state"] == "dismissed"
    assert refused(k, "proposals.choose", louvres["id"], "opt-a").code == "invalid-state"
    assert call(k, "proposals.get", louvres["id"])["outcome"] is None


def test_a_busy_3ds_max_or_an_archived_project_leaves_the_proposal_open(k: GuardKernel) -> None:
    proposal = proposal_from(k, "veranza-light-c03")
    call(k, "demo.setMaxConnection", "veranza", "busy")
    out = call(k, "proposals.choose", proposal["id"], "opt-a")
    assert out["state"] == "open" and out["outcome"]["refusal"]["code"] == "max-busy"
    call(k, "demo.setMaxConnection", "veranza", "connected")

    next(p for p in k.state["projects"] if p["id"] == "veranza")["archived"] = True
    assert refused(k, "proposals.choose", proposal["id"], "opt-a").code == "project-archived"
    assert refused(k, "proposals.dismiss", proposal["id"]).code == "project-archived"
    assert call(k, "proposals.get", proposal["id"])["state"] == "open"


def test_the_terrace_job_is_one_plan_of_three_roles_and_one_review(k: GuardKernel) -> None:
    blocks = ask(k, "veranza-terrace-roles")
    assert [b["type"] for b in blocks] == ["text", "plan", "review"]
    plan = call(k, "conversation.get", "veranza")["plans"][blocks[1]["planId"]]
    assert [s["role"] for s in plan["steps"]] == ["asset", "lighting", "creative-director"]
    assert plan["sceneFileName"] == call(k, "projects.get", "veranza")["attachedScene"]["fileName"]
    assert (blocks[2]["role"], blocks[2]["verdict"]) == ("creative-director", "worth-a-look") and blocks[2]["rows"]
    assert len(on_layer(k, "Sthyra_Assets")) >= 4
    assert len([o for o in on_layer(k, "Sthyra_Lights") if o["name"].startswith("Sthyra_Light_Terrace_String_")]) == 2


def test_a_proposal_made_before_a_restart_can_be_chosen_after_it(k: GuardKernel, config: GuardConfig) -> None:
    proposal = proposal_from(k, "veranza-component-louvres")
    k.persist()  # what /rpc does after every method
    again = load_guard(config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert [p["id"] for p in again.state["proposals"]].count(SEEDED_PROPOSAL_ID) == 1
    out = call(again, "proposals.choose", proposal["id"], "opt-b")
    assert out["state"] == "chosen" and out["outcome"]["rows"] == [{"label": "Sthyra_Louvre_Screen_B", "value": "Sthyra_Components"}]


def test_with_the_carrier_no_role_work_is_made_up(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    k = open_guard(config, clock=FixedClock.at(NOW), options={})
    call(k, "projects.create", {"name": "Veranza", "setting": "cloud-allowed", "capCents": 1000, "folder": str(tmp_path / "Veranza")})
    assert k.state["proposals"] == []
    assert not any(r["request"]["id"] in dict(REQUESTS).values() for r in k.registered)
    assert refused(k, "proposals.get", SEEDED_PROPOSAL_ID).code == "not-found"
    assert [g["group"] for g in call(k, "conversation.sampleRequests", "veranza")] == ["Suggested"]
