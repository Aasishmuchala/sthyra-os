"""The core's studio side (core/studio.py) on the sample world: reads, Standing Rules, the briefing, Shots, Pictures,
Render, Library (rule HF) and the Hub; and that what they write is on disk after a restart."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import UNDEFINED, GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def restart(k: GuardKernel) -> GuardKernel:
    k.persist()
    return load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})


# ---------------------------------------------------------------- reads
def test_per_project_lists_and_not_found(world: GuardKernel) -> None:
    for name, part in (("explorer.list", "explorer"), ("tasks.list", "tasks"), ("rules.list", "rules"), ("shots.list", "shots"), ("pictures.list", "pictures"), ("render.jobs", "renderJobs")):
        got = call(world, name, "veranza")
        assert got == [x for x in world.state[part] if x["projectId"] == "veranza"], name
        error = refused(world, name, "nowhere")
        assert (error.code, error.message) == ("not-found", "There is no Project with the id nowhere."), name


def test_changes_newest_first_with_live_marks(world: GuardKernel) -> None:
    changes = call(world, "changes.list", "veranza")
    assert [c["id"] for c in changes][0] == "chg-0147"
    keys = [(c["createdAt"], c["id"]) for c in changes]
    assert keys == sorted(keys, reverse=True)
    assert all("standingApproval" in c for c in changes)
    assert call(world, "changes.get", "chg-0147")["state"] == "awaiting-approval"
    assert refused(world, "changes.get", "chg-9999").message == "There is no Change chg-9999."


def test_change_record_or_null(world: GuardKernel) -> None:
    record = next(r for r in world.state["records"])
    assert call(world, "changes.record", record["changeId"]) == record
    assert call(world, "changes.record", "chg-0147") is None
    assert refused(world, "changes.record", "chg-9999").code == "not-found"


def test_history_newest_first_and_filtered(world: GuardKernel) -> None:
    every = call(world, "history.list", "veranza")
    stored = world.store.read_history("veranza")
    assert every == list(reversed(stored))
    rules_only = call(world, "history.list", "veranza", {"kinds": ["rule"]})
    assert rules_only and all(e["kind"] == "rule" for e in rules_only)
    assert call(world, "history.list", "veranza", None) == every


# ---------------------------------------------------------------- Standing Rules
def test_add_a_rule_writes_history_and_survives_a_restart(world: GuardKernel) -> None:
    before = len(call(world, "history.list", "veranza"))
    rule = call(world, "rules.add", "veranza", "  Never touch the podium.  ")
    assert rule == {
        "id": "rule-1000",
        "projectId": "veranza",
        "text": "Never touch the podium.",
        "state": "confirmed",
        "proposedBy": None,
        "basis": None,
        "confirmedBy": "Meera",
        "at": NOW,
    }
    history = call(world, "history.list", "veranza")
    assert len(history) == before + 1
    assert history[0]["summary"] == "Added a Standing Rule: Never touch the podium."
    assert history[0]["kind"] == "rule" and history[0]["person"] == "Meera"
    again = restart(world)
    assert rule in call(again, "rules.list", "veranza")
    assert call(again, "history.list", "veranza")[0]["summary"] == "Added a Standing Rule: Never touch the podium."
    on_disk = json.loads((world.config.stand_in_dir / "projects" / "veranza" / ".sthyra" / "rules.json").read_text())
    assert "Never touch the podium." in json.dumps(on_disk)


def test_rule_text_is_needed(world: GuardKernel) -> None:
    for text in ("   ", "", 42, None):
        error = refused(world, "rules.add", "veranza", text)
        assert (error.code, error.message) == ("invalid-input", "A Standing Rule needs some text.")


def test_confirm_dismiss_retire(world: GuardKernel) -> None:
    confirmed = call(world, "rules.confirm", "rule-0106")
    assert confirmed["state"] == "confirmed" and confirmed["confirmedBy"] == "Meera"
    assert refused(world, "rules.confirm", "rule-0106").message == "This Standing Rule is already confirmed."
    assert call(world, "rules.dismiss", "rule-0107") is UNDEFINED
    assert all(r["id"] != "rule-0107" for r in world.state["rules"])
    assert refused(world, "rules.dismiss", "rule-0101").message == "Only a proposed Standing Rule can be dismissed."
    assert call(world, "rules.retire", "rule-0101") is UNDEFINED
    assert refused(world, "rules.retire", "rule-0203").message == "Only a confirmed Standing Rule can be retired."
    assert refused(world, "rules.retire", "rule-none").message == "There is no Standing Rule rule-none."
    summaries = [e["summary"] for e in call(world, "history.list", "veranza")[:3]]
    assert summaries[0].startswith("Retired a Standing Rule: ")
    assert summaries[1].startswith("Dismissed a proposed Standing Rule: ")
    assert summaries[2].startswith("Confirmed a Standing Rule: ")


def test_an_archived_project_takes_no_rule(world: GuardKernel) -> None:
    world.project("cedar")["archived"] = True
    assert refused(world, "rules.add", "cedar", "Anything").code == "project-archived"


def test_the_briefing(world: GuardKernel) -> None:
    briefing = call(world, "rules.briefing", "veranza")
    assert briefing["identity"] == "You are working in Trifecta Veranza for Meera on WS-01. Every action goes through the Guard."
    texts = {r["id"]: r["text"] for r in world.state["rules"]}
    assert texts["rule-0101"] in briefing["rules"] and texts["rule-0106"] not in briefing["rules"]
    assert briefing["sceneSummary"] == (
        "Veranza_Tower_A_v14.max: 4,812 objects, 312 in the Locked Set, rendered with V-Ray 7. Cloud Allowed Project."
    )
    assert "chg-0144" in [x["changeId"] for x in briefing["kept"]]
    assert "chg-0135" in [x["changeId"] for x in briefing["reversed"]]
    assert len(briefing["kept"]) <= 5
    assert call(world, "rules.briefing", "cedar")["sceneSummary"] is None


# ---------------------------------------------------------------- Shots, Pictures, Render
def test_shots(world: GuardKernel) -> None:
    assert call(world, "shots.setStatus", "shot-vz-c05", "sent")["status"] == "sent"
    shot = call(world, "shots.resolveNote", "shot-vz-c03", "note-0301")
    assert next(n for n in shot["notes"] if n["id"] == "note-0301")["state"] == "done"
    assert refused(world, "shots.resolveNote", "shot-vz-c03", "note-none").message == "There is no client note note-none."
    assert refused(world, "shots.setStatus", "shot-none", "sent").message == "There is no shot shot-none."


def test_pictures_send_to_client(world: GuardKernel) -> None:
    error = refused(world, "pictures.sendToClient", "pic-vz-10")
    assert (error.code, error.message) == ("concept-not-deliverable", "A Concept can never be delivered to a client.")
    before = len(world.store.read_history("veranza"))
    sent = call(world, "pictures.sendToClient", "pic-vz-06")
    assert sent["sentToClientAt"] == NOW
    history = call(world, "history.list", "veranza")
    assert history[0]["summary"] == f'Marked "{sent["title"]}" as sent to the client. Sample data: nothing left the studio.'
    # Already sent: nothing is written again.
    call(world, "pictures.sendToClient", "pic-vz-06")
    assert len(world.store.read_history("veranza")) == before + 1


def test_with_the_carrier_history_does_not_say_sample_data(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    k = open_guard(config, clock=FixedClock.at(NOW), options={})
    call(k, "projects.create", {"name": "Fir Lane", "setting": "cloud-allowed", "capCents": 100, "folder": str(tmp_path / "Fir Lane")})
    k.state["pictures"].append({"id": "pic-1", "projectId": "fir-lane", "label": "finish", "title": "C01 at dusk", "sentToClientAt": None})
    call(k, "pictures.sendToClient", "pic-1")
    assert call(k, "history.list", "fir-lane")[0]["summary"] == 'Marked "C01 at dusk" as sent to the client. Nothing left the studio.'


def test_render_retry_and_cancel(world: GuardKernel) -> None:
    job = call(world, "render.retry", "job-0439")
    assert (job["state"], job["failure"], job["progress"], job["submittedAt"]) == ("queued", None, 0, NOW)
    assert refused(world, "render.retry", "job-0436").message == "Only a failed or cancelled job can be retried."
    cancelled = call(world, "render.cancel", "job-0441")
    assert cancelled["state"] == "cancelled"
    ws = next(w for w in call(world, "render.pool") if w["id"] == "ws-02")
    assert (ws["state"], ws["currentJobId"], ws["memoryUsedGb"]) == ("free", None, None)
    assert refused(world, "render.cancel", "job-0436").message == "Only a queued or rendering job can be cancelled."
    # Cancelling a render is allowed on an archived Project; retrying is not.
    world.project("veranza")["archived"] = True
    assert call(world, "render.cancel", "job-0443")["state"] == "cancelled"
    assert refused(world, "render.retry", "job-0443").code == "project-archived"


# ---------------------------------------------------------------- Library (rule HF)
def test_library_search(world: GuardKernel) -> None:
    every = call(world, "library.search", {})
    assert every == world.state["library"]
    materials = call(world, "library.search", {"kind": "material"})
    assert materials and all(i["kind"] == "material" for i in materials)
    unknown = call(world, "library.search", {"sourceUnknownOnly": True})
    assert all(i["licenceNote"] is None for i in unknown)
    name = every[0]["name"]
    assert every[0] in call(world, "library.search", {"text": f"  {name.upper()} "})
    assert call(world, "library.search", {"text": "no such thing anywhere"}) == []


def test_search_by_picture_sorted(world: GuardKernel) -> None:
    matches = call(world, "library.searchByPicture", "sp-travertine")
    similarity = [m["similarity"] for m in matches]
    assert similarity == sorted(similarity, reverse=True) and matches
    assert refused(world, "library.searchByPicture", "sp-none").message == "There is no sample picture sp-none."


def test_library_sources_from_connectors(world: GuardKernel) -> None:
    sources = call(world, "library.sources")
    assert [s["id"] for s in sources] == [c["id"] for c in world.state["connectors"] if c["sourceClass"] is not None]
    assert all(set(s) == {"id", "name", "sourceClass", "state", "stateText", "itemCount"} for s in sources)


def test_filing_needs_passed_checks_and_a_complete_licence_note(world: GuardKernel) -> None:
    assert refused(world, "library.fileIntoLibrary", "hold-02").code == "holding-checks-not-passed"
    error = refused(world, "library.fileIntoLibrary", "hold-06")
    assert error.code == "licence-note-incomplete"
    assert error.details == {"missing": ["source", "licence", "date"]}
    note = next(h for h in world.state["holding"] if h["id"] == "hold-01")["licenceNote"]
    item = call(world, "library.fileIntoLibrary", "hold-01")
    assert item["id"] == "lib-1000" and item["name"] == "Plaster, rough" and item["licenceNote"] == note
    assert all(h["id"] != "hold-01" for h in call(world, "library.holding"))
    assert call(world, "library.discard", "hold-05") is UNDEFINED
    assert refused(world, "library.discard", "hold-05").message == "There is no Holding Folder item hold-05."


# ---------------------------------------------------------------- the Hub
def test_hub_extensions_and_connectors(world: GuardKernel) -> None:
    assert call(world, "hub.setExtensionEnabled", "maxrescue", True)["enabled"] is True
    assert refused(world, "hub.setExtensionEnabled", "none", True).message == "There is no Extension none."
    assert refused(world, "hub.signIn", "polyhaven").code == "sign-in-unavailable"
    error = refused(world, "hub.signIn", "runway")
    assert error.message == "Runway has no key stored. Store its key in Settings first, then sign in."
    assert call(world, "hub.signOut", "higgsfield")["state"] == "signed-out"
    assert call(world, "hub.signIn", "higgsfield")["stateText"] == "Signed in"
    assert call(world, "hub.maxPlugins") == world.state["maxPlugins"]


def test_answers_are_copies(world: GuardKernel) -> None:
    rules = call(world, "rules.list", "veranza")
    rules[0]["text"] = "changed outside"
    assert world.state["rules"][0]["text"] != "changed outside"
