"""Proposals, member `proposals`: options a Role offers, chosen or dismissed by a person. A port of
app/src/guard/sample/areas/proposals.ts.

A proposal never runs by itself. Choosing sends the option through `k.submit`, so the Locked Set, NDA, cap, Extension
and Max rules apply unchanged: a lighting option is a Change that waits for approval; the others are Adds, whose
objects are made (`k.add_objects`, into the attached scene) only when the Guard answers done. What each option does
(`lights`, `adds`, the layer) is kept in the area, by proposal id, out of the Proposal a person reads.

Departure from proposals.ts, because the Guard runs with the carrier too: the options come from stand-in Role work
(`standin/role_work_proposals.py`) in stand-in and test modes only. There the seeded proposal is kept on Veranza and
the five sample requests that make proposals are registered; with the carrier the Roles in the conversation make the
options, and `get`, `choose` and `dismiss` work on whatever proposals the Guard holds.
"""

from __future__ import annotations

import copy
from typing import Any

from ..clock import iso_from_ms
from ..core.text import js_string
from ..registry import LOAD_ORDER, on_load, rpc

# What a lighting option changes on each light, as its Change lists it.
LIGHT_PROPERTY = "Light settings"

# The Guard's own route for each kind of option: (request kind, action).
ROUTE: dict[str, tuple[str, str]] = {
    "lighting-match": ("extension-command", "maxgaffer.match-camera"),
    "camera": ("extension-command", "maxdirector.create-camera"),
    "planting": ("typed-action", "asset.merge"),
    "component": ("typed-action", "object.create"),
}


def _area(k: Any) -> dict[str, Any]:
    return k.area("proposals", lambda: {"templates": {}})


def _to_option(o: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": o["id"],
        "name": o["name"],
        "summary": o["summary"],
        "media": copy.deepcopy(o.get("media")),
        "level": o["level"],
        "rows": copy.deepcopy(o["rows"]),
        "costCents": o["costCents"],
    }


def make(k: Any, template: dict[str, Any], proposal_id: str, created_at: str, project_id: str) -> dict[str, Any]:
    """A new open proposal from a template, on the Project, with its template kept in the area."""
    proposal = {
        "id": proposal_id,
        "projectId": project_id,
        "kind": template["kind"],
        "title": template["title"],
        "role": template["role"],
        "extensionName": template.get("extensionName"),
        "camera": template.get("camera"),
        "reference": copy.deepcopy(template.get("reference")),
        "gate": template.get("gate"),
        "options": [_to_option(o) for o in template["options"]],
        "state": "open",
        "chosenOptionId": None,
        "outcome": None,
        "createdAt": created_at,
    }
    k.state["proposals"].append(proposal)
    _area(k)["templates"][proposal_id] = template
    return proposal


def _find(k: Any, proposal_id: Any) -> dict[str, Any]:
    found = next((p for p in k.state["proposals"] if p["id"] == proposal_id), None)
    if found is None:
        k.fail("not-found", f"There is no proposal {js_string(proposal_id)}.")
    return found


def _require_open(k: Any, proposal: dict[str, Any]) -> None:
    if proposal["state"] == "chosen":
        k.fail("invalid-state", "An option of this proposal was already chosen.")
    if proposal["state"] == "dismissed":
        k.fail("invalid-state", "This proposal was dismissed.")


def _run(k: Any, proposal: dict[str, Any], option: dict[str, Any], template: dict[str, Any]) -> dict[str, Any]:
    """Sends the option through the Guard. An Add's objects are made only when the Guard answers done."""
    project_id = proposal["projectId"]
    lighting = proposal["kind"] == "lighting-match"
    request_kind, action = ROUTE[proposal["kind"]]
    request: dict[str, Any] = {"projectId": project_id, "role": proposal["role"], "requestKind": request_kind, "action": action}
    if lighting:
        names = list(option.get("lights") or [])
        objects = k.objects(project_id) if names else []
        # A light the scene does not hold is sent by its name, so the Guard refuses it as unknown.
        request["objectIds"] = [next((o["id"] for o in objects if o["name"] == name), name) for name in names]
        camera = proposal.get("camera")
        request["groupName"] = f"Lights for {camera if camera is not None else 'the camera'}"
        request["values"] = {
            "title": f"{proposal['title']}: {option['name']}",
            "property": LIGHT_PROPERTY,
            "before": "As lit now",
            "value": f"Matched for {option['name']}",
        }
    else:
        adds = option.get("adds") or []
        first = adds[0].get("name") if adds else None
        request["values"] = {"name": first if first is not None else option["name"]}
    outcome = k.submit(request)
    # Each light's new value is the option's own row for it, so the Change reads as the option did.
    if outcome["status"] == "awaiting-decision" and lighting:
        change = next((c for c in k.state["changes"] if c["id"] == outcome["changeId"]), None)
        for item in (change or {}).get("items", []):
            row = next((r for r in option["rows"] if r["label"] == item["objectName"]), None)
            if row is not None:
                item["after"] = row["value"]
    layer = template.get("layer")
    if outcome["status"] != "done" or not layer:
        return outcome
    added = k.add_objects(
        project_id,
        [{"name": a["name"], "layer": layer, "kind": a["kind"], "origin": "modelled"} for a in option.get("adds") or []],
    )
    k.touch(project_id, f"{option['name']} added on {layer}")
    return {**outcome, "rows": [{"label": o["name"], "value": o["layer"]} for o in added]}


# ---------------------------------------------------------------- the methods
@rpc("proposals.get")
def get(k: Any, proposal_id: Any) -> Any:
    return k.reply(lambda: _find(k, proposal_id))


@rpc("proposals.choose")
def choose(k: Any, proposal_id: Any, option_id: Any) -> Any:
    def answer() -> Any:
        proposal = _find(k, proposal_id)
        k.require_not_archived(proposal["projectId"])
        _require_open(k, proposal)
        template = _area(k)["templates"].get(proposal_id)
        option = next((o for o in (template or {}).get("options", []) if o["id"] == option_id), None)
        if option is None:
            k.fail("not-found", f"There is no option {js_string(option_id)} in this proposal.")
        outcome = _run(k, proposal, option, template)
        proposal["outcome"] = outcome
        # A refusal leaves the proposal open, with the reason, so it can be chosen again once the cause is gone.
        if outcome["status"] != "refused":
            proposal["state"] = "chosen"
            proposal["chosenOptionId"] = option["id"]
        k.store.emit(["conversation"], proposal["projectId"])
        return proposal

    return k.reply(answer)


@rpc("proposals.dismiss")
def dismiss(k: Any, proposal_id: Any) -> Any:
    def answer() -> Any:
        proposal = _find(k, proposal_id)
        k.require_not_archived(proposal["projectId"])
        _require_open(k, proposal)
        proposal["state"] = "dismissed"
        k.store.emit(["conversation"], proposal["projectId"])
        return proposal

    return k.reply(answer)


# ---------------------------------------------------------------- the stand-in's Role work
def _proposal_request(k: Any, template: dict[str, Any], project_id: str) -> dict[str, Any]:
    """A sample request that makes a proposal from the template, in the conversation."""

    def run() -> list[dict[str, Any]]:
        proposal = make(k, copy.deepcopy(template), k.store.next_id("other", "prop"), k.now(), project_id)
        k.store.emit(["conversation"], proposal["projectId"])
        return [{"type": "text", "text": template["text"]}, {"type": "proposal", "proposalId": proposal["id"]}]

    return {"id": template["requestId"], "projectId": project_id, "label": template["label"], "role": template["role"], "run": run}


def _terrace_request(k: Any, terrace: dict[str, Any], project_id: str) -> dict[str, Any]:
    """The terrace: the Asset and Lighting Roles add, then the Creative Director reviews before it reaches the person."""

    def run() -> list[dict[str, Any]]:
        project = k.project(project_id)
        for step in terrace["steps"]:
            request: dict[str, Any] = {"projectId": project["id"], "role": step["role"], "requestKind": "typed-action", "action": step["action"]}
            if step["adds"]:
                request["values"] = {"name": step["adds"][0]["name"]}
            outcome = k.submit(request)
            if outcome["status"] == "refused":
                return [{"type": "refusal", "refusal": outcome["refusal"]}]
            if step["layer"] and step["adds"]:
                layer = step["layer"]
                k.add_objects(project["id"], [{"name": a["name"], "layer": layer, "kind": a["kind"], "origin": "modelled"} for a in step["adds"]])
        scene = project.get("attachedScene")
        plan = {
            "id": k.store.next_id("other", "plan"),
            "projectId": project["id"],
            "sceneFileName": scene["fileName"] if scene else "",
            "summary": terrace["summary"],
            "steps": [
                {"n": i + 1, "text": step["text"], "role": step["role"], "level": step["level"], "requestKind": "typed-action", "paid": False, "status": "done"}
                for i, step in enumerate(terrace["steps"])
            ],
        }
        k.state["plans"].append(plan)
        k.touch(project["id"], "The terrace was dressed and reviewed")
        k.store.emit(["conversation", "scene"], project["id"])
        review = terrace["review"]
        return [
            {"type": "text", "text": terrace["text"]},
            {"type": "plan", "planId": plan["id"]},
            {"type": "review", "title": review["title"], "role": "creative-director", "verdict": "worth-a-look", "rows": copy.deepcopy(review["rows"])},
        ]

    return {"id": terrace["requestId"], "projectId": project_id, "label": terrace["label"], "role": "coordinator", "run": run}


@on_load(LOAD_ORDER["proposals"])
def assemble(k: Any) -> None:
    """`createProposals`: the seeded proposal and the sample requests, in stand-in and test modes."""
    if not k.config.uses_stand_in:
        return
    from ..standin import role_work_proposals as work

    area = _area(k)
    seeded = next((p for p in k.state["proposals"] if p["id"] == work.SEEDED_PROPOSAL_ID), None)
    if seeded is None and any(p["id"] == work.PROJECT_ID for p in k.state["projects"]):
        # One open lighting proposal is seeded on Veranza, so its sheet has a fixed address.
        created = iso_from_ms(k.now_ms() - work.SEEDED_PROPOSAL_AGE_MS)
        make(k, work.seeded_template(), work.SEEDED_PROPOSAL_ID, created, work.PROJECT_ID)
    elif seeded is not None and work.SEEDED_PROPOSAL_ID not in area["templates"]:
        area["templates"][work.SEEDED_PROPOSAL_ID] = work.seeded_template()
    for template in work.proposal_templates():
        k.register_requests(template["group"], [_proposal_request(k, template, work.PROJECT_ID)])
    terrace = work.terrace()
    k.register_requests(terrace["group"], [_terrace_request(k, terrace, work.PROJECT_ID)])


__all__ = ["LIGHT_PROPERTY", "ROUTE", "assemble", "choose", "dismiss", "get", "make"]
