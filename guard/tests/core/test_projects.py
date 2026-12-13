"""Projects (core/projects.py): list, spend, create, bring in, archive and bring back; the month's spend; the folder a
Project is written to."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock, iso_from_ms, ms_from_iso
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world, load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def test_list_newest_activity_first_with_locked_counts(world: GuardKernel) -> None:
    projects = call(world, "projects.list")
    assert [p["id"] for p in projects] == ["veranza", "alder", "birchfield", "cedar"]
    assert projects[0]["lockedSetCount"] == world.locked_count("veranza")
    assert call(world, "projects.get", "alder")["name"] == "Alder Court"
    assert refused(world, "projects.get", "nowhere").code == "not-found"


def test_spend_is_the_months_lines(world: GuardKernel) -> None:
    spend = call(world, "projects.spend", "veranza")
    assert spend == {
        "projectId": "veranza",
        "capCents": 10000,
        "spendCents": 3840,
        "status": "ok",
        "percent": 38,
        "lines": [{"label": "Claude, for the Roles", "cents": 1205}, {"label": "Higgsfield", "cents": 2635}],
    }
    assert call(world, "projects.spend", "alder")["status"] == "warning"


def test_a_new_month_starts_with_nothing_spent(world: GuardKernel) -> None:
    world.persist()
    later = load_guard(world.config, clock=FixedClock.at("2027-01-03T09:00:00.000Z"), options={})
    spend = call(later, "projects.spend", "veranza")
    assert (spend["spendCents"], spend["lines"]) == (0, [])
    # December's lines stay on disk as they were.
    december = world.config.stand_in_dir / "projects" / "veranza" / ".sthyra" / "spend" / "2026-12.json"
    assert "Higgsfield" in december.read_text()


class MovingClock:
    """A clock a test moves on."""

    def __init__(self, iso: str) -> None:
        self.at_ms = ms_from_iso(iso)

    def now_ms(self) -> int:
        return self.at_ms

    def describe(self) -> dict[str, object]:
        return {"fixedAt": iso_from_ms(self.at_ms), "offsetMs": 0}


def test_a_guard_running_into_a_new_month_starts_it_with_nothing_spent(config: GuardConfig) -> None:
    clock = MovingClock(NOW)
    k = create_world(config, clock=clock, options={}, scene_sink=None)
    assert call(k, "projects.spend", "alder")["spendCents"] == 8215
    clock.at_ms = ms_from_iso("2027-01-01T00:00:01.000Z")
    assert call(k, "settings.get")["projectCaps"][1]["spendCents"] == 0
    assert call(k, "projects.spend", "alder")["lines"] == []
    k.persist()
    spend = config.stand_in_dir / "projects" / "alder" / ".sthyra" / "spend"
    assert json.loads((spend / "2027-01.json").read_text()) == {"lines": []}
    assert "Higgsfield" in (spend / "2026-12.json").read_text()


def test_create_a_project(world: GuardKernel) -> None:
    project = call(world, "projects.create", {"name": "  Elm Yard  ", "setting": "nda", "capCents": 2500.4, "folder": "P:\\Projects\\2026\\Elm Yard"})
    assert (project["id"], project["name"], project["setting"], project["capCents"]) == ("elm-yard", "Elm Yard", "nda", 2500)
    assert project["lastActivityText"] == "Project created" and project["spendCents"] == 0
    session = next(s for s in world.state["sessions"] if s["projectId"] == "elm-yard")
    assert session["id"] == "session-1000"
    assert world.state["lockedSets"]["elm-yard"]["namedBy"] == "Meera"
    again = call(world, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": "x"})
    assert again["id"] == "elm-yard-2"
    assert call(world, "projects.create", {"name": "!!!", "setting": "nda", "capCents": 100, "folder": "x"})["id"] == "project"
    world.persist()
    root = world.config.stand_in_dir / "projects" / "elm-yard" / ".sthyra"
    assert json.loads((root / "project.json").read_text())["name"] == "Elm Yard"
    assert (root / "spend" / "2026-12.json").is_file()


def test_create_refuses_a_bad_name_or_cap(world: GuardKernel) -> None:
    assert refused(world, "projects.create", {"name": " ", "setting": "nda", "capCents": 100, "folder": "x"}).message == "A Project needs a name."
    for cap in (0, -5, "100", True, None):
        error = refused(world, "projects.create", {"name": "A", "setting": "nda", "capCents": cap, "folder": "x"})
        assert error.message == "The monthly cap must be more than $0.", cap


def test_scan_and_bring_in(world: GuardKernel) -> None:
    folders = call(world, "projects.sampleFolders")
    assert [f["label"] for f in folders] == ["Elm Yard", "Harbour Lofts", "Juniper Terraces"]
    unknown = call(world, "projects.scanFolder", "P:\\Projects\\2026\\Fir Lane\\")
    assert unknown["suggestedName"] == "Fir Lane" and unknown["scenes"] == []
    scan = call(world, "projects.scanFolder", "P:\\Projects\\2026\\Elm Yard")
    project = call(world, "projects.bringIn", {"name": "Elm Yard", "setting": "cloud-allowed", "folder": scan["folder"]})
    assert project["capCents"] == world.state["defaultCapCents"]
    assert project["lastActivityText"] == "Brought in from P:\\Projects\\2026\\Elm Yard"
    explorer = call(world, "explorer.list", project["id"])
    assert [e["name"] for e in explorer] == scan["scenes"] + scan["references"] + scan["outputs"]
    assert explorer[0]["path"] == "P:\\Projects\\2026\\Elm Yard\\Scenes\\Elm_Yard_Masterplan_v03.max"
    assert (explorer[0]["type"], explorer[0]["sizeBytes"]) == ("max", 900 * 1024 * 1024)
    assert {e["type"] for e in explorer} == {"max", "dwg", "pdf", "image"}
    proposal = world.state["lockedSets"][project["id"]]["proposals"][0]
    assert proposal["reason"] == "These 214 objects look like the building." and proposal["proposedBy"] == "technical"


def test_archive_and_bring_back(world: GuardKernel) -> None:
    error = refused(world, "projects.archive", "veranza")
    assert error.code == "invalid-state"
    assert error.message == "Trifecta Veranza cannot be archived while chg-0147 waits for a decision or for Keep or Reverse."
    assert error.details == {"changeIds": ["chg-0147"]}
    world.session("cedar")["standingApprovals"] = [{"id": "sa-1"}, {"id": "sa-2"}]
    archived = call(world, "projects.archive", "cedar")
    assert archived["archived"] is True and archived["archivedAt"] == NOW
    assert world.session("cedar")["standingApprovals"] == []
    entry = call(world, "history.list", "cedar")[0]
    assert entry["summary"] == "Archived Cedar Row. Nothing can be asked of it until it is brought back. 2 Standing Approvals were dropped."
    assert refused(world, "projects.archive", "cedar").message == "Cedar Row is already archived."
    back = call(world, "projects.restoreFromArchive", "cedar")
    assert back["archived"] is False and back["lastActivityText"] == "Brought back from the archive"
    assert call(world, "history.list", "cedar")[0]["summary"] == "Brought Cedar Row back from the archive."
    assert refused(world, "projects.restoreFromArchive", "cedar").message == "Cedar Row is not archived."


@pytest.fixture
def carrier(tmp_path: Path, contract_dir: Path) -> GuardKernel:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    return open_guard(config, clock=FixedClock.at(NOW), options={})


def test_with_the_carrier_a_project_is_written_into_its_own_folder(carrier: GuardKernel, tmp_path: Path) -> None:
    assert call(carrier, "projects.list") == []
    for folder in ("", "relative\\folder", None):
        error = refused(carrier, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": folder})
        assert error.code == "invalid-input"
    folder = tmp_path / "studio" / "Elm Yard"
    project = call(carrier, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": str(folder)})
    carrier.persist()
    assert json.loads((folder / ".sthyra" / "project.json").read_text())["id"] == project["id"]
    assert sorted(p.name for p in folder.iterdir()) == [".sthyra"]
