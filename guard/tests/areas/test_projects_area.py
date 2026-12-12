"""The projects area (areas/projects_area.py): the setting both ways and the Quotes it declines, rename and cap,
linked folders, duplicate, and Desk through its adapter; the carrier's folders, copies and Desk; bringing in an existing
folder; and that what the area writes is on disk after a restart."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard import registry
from sthyra_guard.adapters import desk as desk_module
from sthyra_guard.adapters.desk import DeskUnreachable, StudioDesk, desk_read
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError, not_built
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin.desk import StandInDesk
from sthyra_guard.world import load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"
VERANZA_FOLDER = "P:\\Projects\\2026\\Trifecta Veranza"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def restart(k: GuardKernel) -> GuardKernel:
    k.persist()
    return load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})


def waiting_picture_quote(k: GuardKernel) -> str:
    out = call(
        k,
        "tools.submit",
        {
            "projectId": "veranza",
            "role": "visualisation",
            "requestKind": "typed-action",
            "action": "picture.generate",
            "paid": {"connectorId": "higgsfield", "amountCents": 40, "label": "One picture"},
            "sendsPicture": {"connectorId": "higgsfield"},
        },
    )
    assert out["status"] == "quoted"
    return out["quoteId"]


# ---------------------------------------------------------------- the setting, the name and the cap
def test_becoming_nda_needs_the_boolean_true(world: GuardKernel) -> None:
    error = refused(world, "projects.update", "veranza", {"setting": "nda"})
    assert (error.code, error.message) == ("confirmation-needed", "Changing Trifecta Veranza to NDA needs your confirmation.")
    assert refused(world, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": "yes"}).code == "confirmation-needed"
    assert call(world, "projects.get", "veranza")["setting"] == "cloud-allowed"
    assert refused(world, "projects.update", "veranza", {"setting": "secret"}).message == "A Project is either Cloud Allowed or NDA."

    project = call(world, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": True})
    assert project["setting"] == "nda" and project["lastActivityText"] == "Setting changed to NDA"
    entry = call(world, "history.list", "veranza")[0]
    assert (entry["kind"], entry["summary"]) == ("project", "Trifecta Veranza is now NDA. Pictures stop leaving the studio. No Quote was waiting.")
    back = call(world, "projects.update", "veranza", {"setting": "cloud-allowed", "confirmSettingChange": True})
    assert back["setting"] == "cloud-allowed"
    assert call(world, "history.list", "veranza")[0]["summary"] == (
        "Trifecta Veranza is now Cloud Allowed. Scene data, drawings and renders may be sent to outside AI services."
    )


def test_becoming_nda_declines_a_waiting_picture_quote_through_the_guards_decline(world: GuardKernel) -> None:
    quote_id = waiting_picture_quote(world)
    declined: list[str] = []

    def decline(k: GuardKernel, quote: str) -> Any:
        declined.append(quote)
        k.quote_of(quote)["state"] = "declined"
        return k.quote_of(quote)

    with registry.overriding("decisions.declineQuote", decline):
        call(world, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": True})
    assert declined == [quote_id]
    assert call(world, "conversation.get", "veranza")["quotes"][quote_id]["state"] == "declined"
    assert call(world, "history.list", "veranza")[0]["summary"].endswith("Pictures stop leaving the studio. 1 waiting Quote is declined.")


def test_a_quote_decided_meanwhile_is_left_as_it_is(world: GuardKernel) -> None:
    waiting_picture_quote(world)

    def decided(k: GuardKernel, quote: str) -> Any:
        raise GuardError("invalid-state", "This Quote was already decided.")

    with registry.overriding("decisions.declineQuote", decided):
        assert call(world, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": True})["setting"] == "nda"


def test_while_the_decline_is_not_built_the_update_says_so(world: GuardKernel) -> None:
    waiting_picture_quote(world)

    def missing(k: GuardKernel, quote: str) -> Any:
        raise not_built()

    with registry.overriding("decisions.declineQuote", missing):
        assert refused(world, "projects.update", "veranza", {"setting": "nda", "confirmSettingChange": True}).message == "Not built yet."


def test_name_and_cap(world: GuardKernel) -> None:
    for bad in ({"name": "   "}, {"name": 5}, {"capCents": 0}, {"capCents": 12.5}, {"capCents": -100}, {"capCents": "100"}, {"capCents": True}):
        assert refused(world, "projects.update", "veranza", bad).code == "invalid-input", bad
    assert refused(world, "projects.update", "veranza", {"capCents": 0}).message == "The monthly cap must be a whole number of cents above $0."
    project = call(world, "projects.get", "veranza")
    assert (project["name"], project["capCents"]) == ("Trifecta Veranza", 10000)
    renamed = call(world, "projects.update", "veranza", {"name": " Veranza Towers ", "capCents": 15000.0})
    assert (renamed["name"], renamed["capCents"]) == ("Veranza Towers", 15000)
    assert call(world, "projects.spend", "veranza")["capCents"] == 15000
    summaries = [e["summary"] for e in call(world, "history.list", "veranza")[:2]]
    assert summaries == ["Set the monthly cap of Veranza Towers to $150.00.", "Renamed Trifecta Veranza to Veranza Towers."]
    assert refused(world, "projects.update", "nowhere", {"name": "x"}).code == "not-found"


def test_an_archived_project_takes_no_rename_setting_cap_or_folder_change(world: GuardKernel) -> None:
    call(world, "projects.archive", "cedar")
    history = len(call(world, "history.list", "cedar"))
    for args in (
        ("projects.update", "cedar", {"name": "Cedar Row B"}),
        ("projects.update", "cedar", {"setting": "nda", "confirmSettingChange": True}),
        ("projects.update", "cedar", {"capCents": 500}),
        ("projects.linkFolder", "cedar", "P:\\References\\Waterfront studies"),
        ("projects.unlinkFolder", "cedar", "P:\\Projects\\2026\\Cedar Row"),
    ):
        error = refused(world, *args)
        assert (error.code, error.message) == ("project-archived", "Cedar Row is archived. Bring it back before asking for work in it."), args
    before = call(world, "projects.get", "cedar")
    assert (before["name"], before["archived"]) == ("Cedar Row", True)
    assert [f["path"] for f in call(world, "projects.folders", "cedar")] == ["P:\\Projects\\2026\\Cedar Row"]
    assert len(call(world, "history.list", "cedar")) == history
    # It can still be read, and duplicated.
    assert len(call(world, "projects.folders", "cedar")) == 1
    assert call(world, "projects.desk", "cedar")["linked"] is False
    copy = call(world, "projects.duplicate", "cedar", "Cedar Row again")
    assert copy["archived"] is False


# ---------------------------------------------------------------- duplicate
def test_duplicate_copies_settings_confirmed_rules_and_links_and_nothing_else(world: GuardKernel) -> None:
    before = len(call(world, "projects.list"))
    rules = sorted(r["text"] for r in call(world, "rules.list", "veranza") if r["state"] == "confirmed")
    links = call(world, "projects.folders", "veranza")
    copy = call(world, "projects.duplicate", "veranza", "  Veranza option B ")
    assert (copy["id"], copy["name"], copy["setting"], copy["capCents"]) == ("veranza-option-b", "Veranza option B", "cloud-allowed", 10000)
    assert (copy["attachedScene"], copy["spendCents"], copy["archived"]) == (None, 0, False)
    assert copy["folderState"] == "offline" and copy["lastActivityText"] == "Duplicated from Trifecta Veranza"
    assert len(call(world, "projects.list")) == before + 1
    copied = call(world, "rules.list", copy["id"])
    assert sorted(r["text"] for r in copied) == rules and all(r["state"] == "confirmed" for r in copied)
    assert not {r["id"] for r in copied} & {r["id"] for r in call(world, "rules.list", "veranza")}
    assert call(world, "changes.list", copy["id"]) == []
    assert call(world, "projects.folders", copy["id"]) == links
    history = call(world, "history.list", copy["id"])
    assert [(e["kind"], e["summary"]) for e in history] == [("project", "Duplicated from Trifecta Veranza.")]
    # Desk is not copied, and the original is untouched.
    assert call(world, "projects.desk", copy["id"])["linked"] is False
    assert sorted(r["text"] for r in call(world, "rules.list", "veranza") if r["state"] == "confirmed") == rules
    assert refused(world, "projects.duplicate", "veranza", " ").message == "The copy needs a name."
    assert refused(world, "projects.duplicate", "veranza", None).code == "invalid-input"
    assert refused(world, "projects.duplicate", "nowhere", "x").code == "not-found"


# ---------------------------------------------------------------- linked folders
def test_link_and_unlink_folders(world: GuardKernel) -> None:
    folders = call(world, "projects.folders", "veranza")
    assert [f["state"] for f in folders] == ["online", "online", "drive-offline"]
    assert [f["storage"] for f in folders] == ["nas", "nas", "external-drive"]
    assert call(world, "projects.get", "veranza")["folderState"] == "offline"
    assert call(world, "projects.get", "alder")["folderState"] == "online"

    linked = call(world, "projects.linkFolder", "veranza", " P:\\References\\Waterfront studies ")
    assert linked[-1] == {"path": "P:\\References\\Waterfront studies", "label": "Waterfront studies", "storage": "nas", "state": "online"}
    assert call(world, "history.list", "veranza")[0]["summary"] == "Linked P:\\References\\Waterfront studies to Trifecta Veranza. Nothing was copied."
    error = refused(world, "projects.linkFolder", "veranza", "p:\\references\\waterfront STUDIES")
    assert (error.code, error.message) == ("invalid-state", "p:\\references\\waterfront STUDIES is already linked to Trifecta Veranza.")
    assert refused(world, "projects.linkFolder", "veranza", "  ").message == "Choose a folder to link."
    assert refused(world, "projects.linkFolder", "veranza", 7).code == "invalid-input"
    assert call(world, "projects.linkFolder", "alder", "G:\\Drive")[-1]["storage"] == "external-drive"
    assert call(world, "projects.linkFolder", "alder", "D:\\Sthyra\\Library")[-1]["storage"] == "workstation"

    after = call(world, "projects.unlinkFolder", "veranza", "E:\\Veranza\\Site photos")
    assert "E:\\Veranza\\Site photos" not in [f["path"] for f in after]
    assert call(world, "projects.get", "veranza")["folderState"] == "online"
    assert call(world, "history.list", "veranza")[0]["summary"] == "Unlinked E:\\Veranza\\Site photos from Trifecta Veranza. No file was removed."
    missing = refused(world, "projects.unlinkFolder", "veranza", "Q:\\nothing")
    assert (missing.code, missing.message) == ("not-found", "Q:\\nothing is not linked to Trifecta Veranza.")
    own = refused(world, "projects.unlinkFolder", "veranza", VERANZA_FOLDER)
    assert (own.code, own.message) == ("invalid-state", f"{VERANZA_FOLDER} is the Project's own folder. It stays linked.")

    again = restart(world)
    assert [f["path"] for f in call(again, "projects.folders", "veranza")] == [f["path"] for f in after]


def test_an_offline_link_makes_the_card_offline(world: GuardKernel) -> None:
    call(world, "projects.linkFolder", "alder", "E:\\Alder\\Photos")
    assert call(world, "projects.get", "alder")["folderState"] == "offline"


# ---------------------------------------------------------------- Desk
def test_desk_reads_the_world_and_writes_nothing(world: GuardKernel) -> None:
    history = len(call(world, "history.list", "veranza"))
    desk = call(world, "projects.desk", "veranza")
    assert (desk["linked"], desk["deskProjectName"], desk["readAt"]) == (True, "Trifecta Veranza, towers A and B", "2026-12-09T09:51:00.000Z")
    assert [d["state"] for d in desk["deadlines"]] == ["done", "late", "due-soon", "ahead"]
    assert desk["tasks"][3] == {"id": "tk-vz-4", "title": "Storyboard for the waterfront film", "assignee": "Meera", "state": "done", "dueAt": None}
    assert call(world, "projects.desk", "cedar") == {"linked": False, "deskProjectName": None, "readAt": NOW, "deadlines": [], "tasks": []}
    assert len(call(world, "history.list", "veranza")) == history
    assert refused(world, "projects.desk", "nowhere").code == "not-found"
    adapter = desk_module.desk_for(world)
    assert isinstance(adapter, StandInDesk) and adapter.reads == 2


class FakeDesk:
    def __init__(self, answer: Any) -> None:
        self.answer = answer

    def read(self, project: dict[str, Any]) -> dict[str, Any] | None:
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_while_desk_cannot_be_read_the_last_read_stands(world: GuardKernel) -> None:
    first = call(world, "projects.desk", "veranza")
    world.runtime[desk_module.RUNTIME_KEY] = FakeDesk(DeskUnreachable())
    assert call(world, "projects.desk", "veranza") == first
    assert call(world, "projects.desk", "cedar")["linked"] is False
    # Desk answers again, and no longer links veranza: the last read goes.
    world.runtime[desk_module.RUNTIME_KEY] = FakeDesk(None)
    assert call(world, "projects.desk", "veranza")["linked"] is False
    world.runtime[desk_module.RUNTIME_KEY] = FakeDesk(DeskUnreachable())
    assert call(world, "projects.desk", "veranza")["linked"] is False


def test_desk_keeps_only_what_a_desk_view_holds(world: GuardKernel) -> None:
    world.runtime[desk_module.RUNTIME_KEY] = FakeDesk(
        {
            "deskProjectName": "Alder",
            "readAt": NOW,
            "deadlines": [{"id": "d1", "title": "Stills", "dueAt": NOW, "state": "ahead", "secret": "x"}, {"id": "d2", "state": "lost"}],
            "tasks": [{"id": "t1", "title": "Pool", "assignee": "Anika", "state": "doing"}, "noise"],
            "client": {"email": "someone"},
        }
    )
    desk = call(world, "projects.desk", "alder")
    assert desk == {
        "linked": True,
        "deskProjectName": "Alder",
        "readAt": NOW,
        "deadlines": [{"id": "d1", "title": "Stills", "dueAt": NOW, "state": "ahead"}],
        "tasks": [{"id": "t1", "title": "Pool", "assignee": "Anika", "state": "doing", "dueAt": None}],
    }
    assert desk_read("not an object") is None


# ---------------------------------------------------------------- with the carrier
@pytest.fixture
def carrier(tmp_path: Path, contract_dir: Path) -> GuardKernel:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    return open_guard(config, clock=FixedClock.at(NOW), options={})


def test_with_the_carrier_bringing_in_a_folder_adds_only_sthyra(carrier: GuardKernel, tmp_path: Path) -> None:
    folder = tmp_path / "studio" / "Elm Yard"
    (folder / "Scenes").mkdir(parents=True)
    (folder / "Scenes" / "Elm.max").write_bytes(b"scene" * 100)
    (folder / "brief.pdf").write_bytes(b"brief")
    before = {p.relative_to(folder): p.read_bytes() for p in folder.rglob("*") if p.is_file()}
    project = call(carrier, "projects.bringIn", {"name": "Elm Yard", "setting": "nda", "folder": str(folder)})
    carrier.persist()
    assert sorted(p.name for p in folder.iterdir()) == [".sthyra", "Scenes", "brief.pdf"]
    after = {p.relative_to(folder): p.read_bytes() for p in folder.rglob("*") if p.is_file() and ".sthyra" not in p.parts}
    assert after == before
    assert json.loads((folder / ".sthyra" / "project.json").read_text())["id"] == project["id"]
    assert call(carrier, "projects.folders", project["id"]) == [
        {"path": str(folder), "label": "Project folder", "storage": "workstation", "state": "online"}
    ]


def test_with_the_carrier_a_copy_gets_its_own_folder_with_only_sthyra(carrier: GuardKernel, tmp_path: Path) -> None:
    studio = tmp_path / "studio"
    original = studio / "Elm Yard"
    (original / "Scenes").mkdir(parents=True)
    (original / "Scenes" / "Elm.max").write_bytes(b"large scene")
    references = studio / "References"
    references.mkdir()
    (studio / "Elm Yard B").mkdir()  # already there: never written into
    source = call(carrier, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 2500, "folder": str(original)})
    call(carrier, "projects.linkFolder", source["id"], str(references))
    call(carrier, "rules.add", source["id"], "Keep the trees")
    carrier.persist()

    copy = call(carrier, "projects.duplicate", source["id"], "Elm Yard: B?")
    carrier.persist()
    own = studio / "Elm Yard B 2"
    assert copy["folder"] == str(own)
    assert sorted(p.name for p in own.iterdir()) == [".sthyra"]
    assert json.loads((own / ".sthyra" / "project.json").read_text())["id"] == copy["id"]
    assert json.loads((original / ".sthyra" / "project.json").read_text())["id"] == source["id"]
    assert sorted(p.name for p in (studio / "Elm Yard B").iterdir()) == []
    assert [f["path"] for f in call(carrier, "projects.folders", copy["id"])] == [str(own), str(references)]
    assert [r["text"] for r in call(carrier, "rules.list", copy["id"])] == ["Keep the trees"]
    # Its own folder stays linked.
    assert refused(carrier, "projects.unlinkFolder", copy["id"], str(own)).code == "invalid-state"


def test_with_the_carrier_folder_states_come_from_the_disk(carrier: GuardKernel, tmp_path: Path) -> None:
    folder = tmp_path / "studio" / "Fir Lane"
    folder.mkdir(parents=True)
    project = call(carrier, "projects.create", {"name": "Fir Lane", "setting": "nda", "capCents": 100, "folder": str(folder)})
    assert refused(carrier, "projects.linkFolder", project["id"], "relative\\folder").message == (
        "Choose the folder to link: a full path on this workstation or the studio's drives."
    )
    gone = tmp_path / "unplugged" / "Photos"
    linked = call(carrier, "projects.linkFolder", project["id"], str(gone))
    assert (linked[-1]["label"], linked[-1]["state"]) == ("Photos", "drive-offline")
    assert call(carrier, "projects.get", project["id"])["folderState"] == "offline"
    gone.mkdir(parents=True)
    assert call(carrier, "projects.folders", project["id"])[-1]["state"] == "online"
    assert call(carrier, "projects.get", project["id"])["folderState"] == "online"


def test_with_the_carrier_no_project_is_linked_to_desk(carrier: GuardKernel, tmp_path: Path) -> None:
    folder = tmp_path / "studio" / "Oak"
    project = call(carrier, "projects.create", {"name": "Oak", "setting": "nda", "capCents": 100, "folder": str(folder)})
    assert call(carrier, "projects.desk", project["id"])["linked"] is False
    assert isinstance(desk_module.desk_for(carrier), StudioDesk)
