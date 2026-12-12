"""An archived Project accepts no work until it is brought back (the plan's archive rule): every write is refused
`project-archived` first and leaves what it would have written untouched, in the projects area, delivery and the other
areas (shots, pictures, film, proposals, the conversation). Bring back, duplicate, end session and every read still
work. The Python form of archived.vectors.test.ts with DL8, beside RV48."""

from __future__ import annotations

import json
from typing import Any

import pytest

from sthyra_guard.areas.delivery import DELIVERY_FOLDER
from sthyra_guard.core.projects import unsettled_changes
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel

NOW = "2026-12-09T10:00:00.000Z"
ARCHIVED = "Trifecta Veranza is archived. Bring it back before asking for work in it."


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def code(k: GuardKernel, name: str, *args: Any) -> str:
    try:
        call(k, name, *args)
    except GuardError as error:
        assert error.code != "project-archived" or error.message == ARCHIVED, name
        return error.code
    return "no error"


@pytest.fixture
def archived(world: GuardKernel) -> GuardKernel:
    """Trifecta Veranza with every waiting Change settled, then archived."""
    for change in world.state["changes"]:
        if change["projectId"] == "veranza" and change["state"] == "awaiting-approval":
            change["state"] = "rejected"
        elif change["projectId"] == "veranza" and change["state"] in ("awaiting-verdict", "applying"):
            change["state"] = "kept"
    assert unsettled_changes(world, "veranza") == []
    assert call(world, "projects.archive", "veranza")["archived"] is True
    return world


def test_delivery_takes_no_work(archived: GuardKernel) -> None:
    pack = call(archived, "delivery.pack", "veranza")
    reviews = call(archived, "delivery.reviews", "veranza")
    history = len(call(archived, "history.list", "veranza"))
    picture = next(p for p in call(archived, "pictures.list", "veranza") if p["label"] != "concept" and not p["sentToClientAt"])
    assert code(archived, "delivery.setIncluded", "veranza", picture["id"], False) == "project-archived"
    assert code(archived, "delivery.build", "veranza", {"acknowledgeUnknownSources": True}) == "project-archived"
    assert code(archived, "delivery.build", "veranza") == "project-archived"
    assert code(archived, "delivery.sendForReview", "veranza", [picture["id"]]) == "project-archived"
    assert json.dumps(call(archived, "delivery.pack", "veranza")) == json.dumps(pack)
    assert call(archived, "delivery.reviews", "veranza") == reviews
    assert next(p for p in call(archived, "pictures.list", "veranza") if p["id"] == picture["id"])["sentToClientAt"] is None
    assert len(call(archived, "history.list", "veranza")) == history
    # No folder was written, and building did not bring the Project back.
    assert not (archived.stores.folder_of("veranza") / DELIVERY_FOLDER).exists()
    assert call(archived, "delivery.pack", "veranza")["folder"] is None
    assert call(archived, "projects.get", "veranza")["archived"] is True


def test_the_projects_area_takes_no_work_but_reads_and_duplicates(archived: GuardKernel) -> None:
    project = call(archived, "projects.get", "veranza")
    folders = call(archived, "projects.folders", "veranza")
    assert code(archived, "projects.update", "veranza", {"name": "Veranza B"}) == "project-archived"
    assert code(archived, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": True}) == "project-archived"
    assert code(archived, "projects.update", "veranza", {"capCents": 20000}) == "project-archived"
    assert code(archived, "projects.linkFolder", "veranza", "P:\\References\\Waterfront studies") == "project-archived"
    assert code(archived, "projects.unlinkFolder", "veranza", "E:\\Veranza\\Site photos") == "project-archived"
    after = call(archived, "projects.get", "veranza")
    assert (after["name"], after["setting"], after["capCents"]) == (project["name"], project["setting"], project["capCents"])
    assert call(archived, "projects.folders", "veranza") == folders
    assert call(archived, "projects.desk", "veranza")["linked"] is True
    assert call(archived, "projects.duplicate", "veranza", "Veranza copy")["archived"] is False
    # A Project that does not exist is not found before anything else.
    assert code(archived, "projects.update", "nowhere", {"name": "x"}) == "not-found"


def test_end_session_and_bring_back_still_work_then_work_is_taken_again(archived: GuardKernel) -> None:
    # Detach is the core's (RV48 covers it); ending the session and bringing back are proved here.
    call(archived, "session.end", "veranza")
    assert call(archived, "projects.restoreFromArchive", "veranza")["archived"] is False
    assert call(archived, "projects.update", "veranza", {"name": "Veranza B"})["name"] == "Veranza B"
    assert call(archived, "delivery.setIncluded", "veranza", "pic-vz-06", False)["projectId"] == "veranza"


def test_shots_pictures_film_proposals_and_the_conversation_take_no_work(archived: GuardKernel) -> None:
    shots = json.dumps(call(archived, "shots.list", "veranza"))
    shot = next(s for s in call(archived, "shots.list", "veranza") if s["id"] == "shot-vz-c03")
    assert code(archived, "shots.setStatus", shot["id"], "approved") == "project-archived"
    notes = call(archived, "shots.sampleNotes")
    assert code(archived, "shots.readNotes", "veranza", {"text": notes, "from": "Client"}) == "project-archived"
    if shot["notes"]:
        assert code(archived, "shots.resolveNote", shot["id"], shot["notes"][0]["id"]) == "project-archived"
    assert code(archived, "shots.requestReview", shot["id"]) == "project-archived"
    assert json.dumps(call(archived, "shots.list", "veranza")) == shots

    pictures = json.dumps(call(archived, "pictures.list", "veranza"))
    source = call(archived, "pictures.sources", "veranza")[0]
    assert code(archived, "pictures.make", "veranza", {"sourceId": source["id"], "label": "concept", "prompt": "Dusk"}) == "project-archived"
    assert code(archived, "pictures.relabelAsConcept", "pic-vz-08") == "project-archived"
    unsent = next(p for p in call(archived, "pictures.list", "veranza") if p["label"] != "concept" and not p["sentToClientAt"])
    assert code(archived, "pictures.sendToClient", unsent["id"]) == "project-archived"
    assert json.dumps(call(archived, "pictures.list", "veranza")) == pictures

    app = call(archived, "film.apps")[0]
    assert code(archived, "film.open", app["id"], "veranza") == "project-archived"
    board = call(archived, "film.storyboard", "veranza")
    if board:
        assert code(archived, "film.moveStoryboardShot", "veranza", board["shots"][0]["id"], "down") == "project-archived"
    clip = next((c for c in call(archived, "film.clips", "veranza") if c["label"] != "concept"), None)
    if clip:
        assert code(archived, "film.sendClipToClient", clip["id"]) == "project-archived"
    assert json.dumps(call(archived, "film.storyboard", "veranza")) == json.dumps(board)

    proposal = call(archived, "proposals.get", "prop-veranza-c03")
    assert code(archived, "proposals.choose", proposal["id"], proposal["options"][0]["id"]) == "project-archived"
    assert code(archived, "proposals.dismiss", proposal["id"]) == "project-archived"
    assert call(archived, "proposals.get", proposal["id"])["state"] == proposal["state"]

    messages = len(call(archived, "conversation.get", "veranza")["messages"])
    assert code(archived, "conversation.send", "veranza", {"text": "What is selected in the scene?"}) == "project-archived"
    assert code(archived, "conversation.send", "veranza", {"text": "", "suggestionId": "veranza-look-selection"}) == "project-archived"
    assert len(call(archived, "conversation.get", "veranza")["messages"]) == messages
