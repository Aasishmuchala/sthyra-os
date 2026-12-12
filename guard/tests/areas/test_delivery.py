"""The delivery area (areas/delivery.py): a Concept is never in a pack or a review; an item with no Licence Note is
never built over without the acknowledgement for that build; every build writes into a folder that was not there; the
pack's files on disk; the carrier's hand-offs; and that what the area writes is on disk after a restart."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.areas.delivery import DELIVERY_FOLDER, FINALS_FOLDER, HISTORY_FILE, PACK_FILE
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"
CONCEPT_REASON = "A Concept can never be delivered to a client."
VERANZA_PACK = "P:\\Projects\\2026\\Trifecta Veranza\\_delivery\\2026-12-09"
UNKNOWN = ["Terracotta, ribbed red", "Terracotta, ribbed dark", "Pendant light, brass", "Sailing boat, 9 m"]
ACK = {"acknowledgeUnknownSources": True}


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def restart(k: GuardKernel) -> GuardKernel:
    k.persist()
    return load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})


def pack_dir(k: GuardKernel, name: str = "2026-12-09", project_id: str = "veranza") -> Path:
    return k.stores.folder_of(project_id) / DELIVERY_FOLDER / name


def test_a_concept_is_excluded_with_the_reason_and_cannot_be_switched_in(world: GuardKernel) -> None:
    pack = call(world, "delivery.pack", "veranza")
    concepts = [f for f in pack["finals"] if f["label"] == "concept"]
    assert [f["pictureId"] for f in concepts] == ["pic-vz-10", "pic-vz-11", "pic-vz-12"]
    assert all(f["included"] is False and f["excludedReason"] == CONCEPT_REASON for f in concepts)
    assert all(f["included"] and f["excludedReason"] is None for f in pack["finals"] if f["label"] != "concept")
    error = refused(world, "delivery.setIncluded", "veranza", "pic-vz-10", True)
    assert (error.code, error.message) == ("concept-not-deliverable", CONCEPT_REASON)
    assert next(f for f in call(world, "delivery.pack", "veranza")["finals"] if f["pictureId"] == "pic-vz-10")["included"] is False
    assert [r["name"] for r in pack["licenceReport"] if r["flag"] == "source-unknown"] == UNKNOWN
    assert [r["name"] for r in pack["licenceReport"] if r["flag"] == "generated-asset"] == ["Background shrub mass"]
    unknown_row = next(r for r in pack["licenceReport"] if r["name"] == "Sailing boat, 9 m")
    assert (unknown_row["source"], unknown_row["licence"], unknown_row["account"], unknown_row["date"]) == ("", "", None, "")
    assert pack["historyEntries"] == len(call(world, "history.list", "veranza"))
    states = {f["fileName"]: f["state"] for f in pack["sceneFiles"]}
    assert states["Veranza_Tower_A_v14.max"] == "gathered"
    assert states["Terracotta_Ribbed_Red_bump.png"] == "missing"
    assert states["Veranza_Entourage_Trees.vrmesh"] == "drive-offline"
    assert (pack["builtAt"], pack["folder"]) == (None, None)


def test_build_needs_the_acknowledgement_then_writes_a_new_folder(world: GuardKernel) -> None:
    error = refused(world, "delivery.build", "veranza")
    assert error.code == "unknown-sources-in-pack"
    assert error.message == (
        "4 items have no Licence Note: Terracotta, ribbed red, Terracotta, ribbed dark, Pendant light, brass and "
        "Sailing boat, 9 m. Confirm that you know before building the pack."
    )
    assert error.details == {"names": UNKNOWN}
    for loose in ({"acknowledgeUnknownSources": 1}, {"acknowledgeUnknownSources": "true"}, "yes"):
        assert refused(world, "delivery.build", "veranza", loose).code == "unknown-sources-in-pack"
    assert call(world, "delivery.pack", "veranza")["folder"] is None
    assert not pack_dir(world).exists()

    entries = len(call(world, "history.list", "veranza"))
    built = call(world, "delivery.build", "veranza", ACK)
    assert (built["folder"], built["builtAt"], built["historyEntries"]) == (VERANZA_PACK, NOW, entries)
    assert [r["name"] for r in built["licenceReport"] if r["flag"] == "source-unknown"] == UNKNOWN
    entry = call(world, "history.list", "veranza")[0]
    assert entry["kind"] == "delivery"
    assert entry["summary"] == (
        f"Built the delivery pack in {VERANZA_PACK}. Finals: Towers by the water, day, West facade in terracotta, Clay preview "
        "of the massing, Towers from the far bank, day, West facade from the water, Dusk relight of camera C01, Night relight "
        "of camera C02, Dawn mist of camera C04 and Dusk relight of camera C07. Licence Note report: 12 Library items, 4 with "
        f"no Licence Note, acknowledged. Scene files: 15, 3 not gathered. {entries} History entries exported. Nothing was overwritten."
    )
    assert call(world, "projects.get", "veranza")["lastActivityText"] == "Delivery pack built"

    folder = pack_dir(world)
    assert sorted(p.name for p in folder.iterdir()) == [PACK_FILE, HISTORY_FILE]
    written = json.loads((folder / PACK_FILE).read_text())
    assert written["pack"] == built and written["sceneFilesGathered"] is False
    assert set(written["finalFiles"]) == {f["pictureId"] for f in built["finals"] if f["included"]}
    lines = [json.loads(line) for line in (folder / HISTORY_FILE).read_text().splitlines()]
    assert len(lines) == entries and lines[-1]["summary"] == call(world, "history.list", "veranza")[1]["summary"]


def test_a_final_the_guard_holds_is_copied_into_the_pack(world: GuardKernel) -> None:
    media = world.config.data_dir / "media" / "sample-media"
    media.mkdir(parents=True)
    picture = next(p for p in world.state["pictures"] if p["id"] == "pic-vz-06")
    name = picture["media"]["src"].rsplit("/", 1)[-1]
    (media / name).write_bytes(b"picture bytes")
    call(world, "delivery.build", "veranza", ACK)
    copy = pack_dir(world) / FINALS_FOLDER / f"pic-vz-06-{name}"
    assert copy.read_bytes() == b"picture bytes"
    assert json.loads((pack_dir(world) / PACK_FILE).read_text())["finalFiles"]["pic-vz-06"] == f"{FINALS_FOLDER}/pic-vz-06-{name}"


def test_every_build_writes_a_folder_that_was_not_there(world: GuardKernel) -> None:
    first = call(world, "delivery.build", "veranza", ACK)
    second = call(world, "delivery.build", "veranza", ACK)
    third = call(world, "delivery.build", "veranza", ACK)
    assert (second["folder"], third["folder"]) == (f"{first['folder']}_2", f"{first['folder']}_3")
    assert all(pack_dir(world, name).is_dir() for name in ("2026-12-09", "2026-12-09_2", "2026-12-09_3"))
    # A folder already on the disk is never written into, even one no build of this Guard made.
    pack_dir(world, "2026-12-09", "cedar").mkdir(parents=True)
    (pack_dir(world, "2026-12-09", "cedar") / "keep.txt").write_text("theirs")
    built = call(world, "delivery.build", "cedar")
    assert built["folder"] == "P:\\Projects\\2026\\Cedar Row\\_delivery\\2026-12-09_2"
    assert sorted(p.name for p in pack_dir(world, "2026-12-09", "cedar").iterdir()) == ["keep.txt"]
    # After a restart the next build still takes a new folder.
    again = restart(world)
    assert call(again, "delivery.pack", "veranza")["folder"] == third["folder"]
    assert call(again, "delivery.build", "veranza", ACK)["folder"] == f"{first['folder']}_4"


def test_a_pack_that_cannot_be_written_is_not_recorded(world: GuardKernel) -> None:
    blocker = world.stores.folder_of("cedar") / DELIVERY_FOLDER
    blocker.parent.mkdir(parents=True, exist_ok=True)
    blocker.write_text("a file where the folder would go")
    history = len(call(world, "history.list", "cedar"))
    error = refused(world, "delivery.build", "cedar")
    assert (error.code, error.message) == (
        "invalid-state",
        "Sthyra OS could not write the delivery pack in P:\\Projects\\2026\\Cedar Row\\_delivery\\2026-12-09. Nothing was recorded as built.",
    )
    assert call(world, "delivery.pack", "cedar")["folder"] is None
    assert len(call(world, "history.list", "cedar")) == history


def test_a_review_with_a_concept_is_refused_and_two_finishes_are_sent(world: GuardKernel) -> None:
    reviews = call(world, "delivery.reviews", "veranza")
    assert [r["id"] for r in reviews] == ["rv-vz-01"]
    concept = next(p["title"] for p in world.state["pictures"] if p["id"] == "pic-vz-10")
    error = refused(world, "delivery.sendForReview", "veranza", ["pic-vz-06", "pic-vz-10"])
    assert (error.code, error.message) == ("concept-not-deliverable", f"{CONCEPT_REASON} Take {concept} out of the review.")
    assert next(p for p in call(world, "pictures.list", "veranza") if p["id"] == "pic-vz-06")["sentToClientAt"] is None
    assert len(call(world, "delivery.reviews", "veranza")) == 1

    handoff = call(world, "delivery.sendForReview", "veranza", ["pic-vz-06", "pic-vz-07", "pic-vz-06"])
    titles = [p["title"] for p in world.state["pictures"] if p["id"] in ("pic-vz-06", "pic-vz-07")]
    assert handoff == {"id": "rv-1000", "sentAt": NOW, "sentBy": "Meera", "pictureTitles": titles, "state": "sent", "comments": 0}
    stamped = {p["id"]: p["sentToClientAt"] for p in call(world, "pictures.list", "veranza")}
    assert stamped["pic-vz-06"] == stamped["pic-vz-07"] == NOW
    assert [r["id"] for r in call(world, "delivery.reviews", "veranza")] == ["rv-1000", "rv-vz-01"]
    entry = call(world, "history.list", "veranza")[0]
    assert (entry["kind"], entry["summary"]) == (
        "delivery",
        f"Sent 2 pictures to the client for review through Sthyra Desk: {titles[0]} and {titles[1]}. Sample data: nothing left the studio.",
    )
    assert refused(world, "delivery.sendForReview", "veranza", []).message == "Choose at least one picture to send for review."
    assert refused(world, "delivery.sendForReview", "veranza", "pic-vz-06").code == "invalid-input"
    assert refused(world, "delivery.sendForReview", "veranza", ["pic-nowhere"]).message == "There is no picture pic-nowhere in Trifecta Veranza."
    assert refused(world, "delivery.sendForReview", "veranza", ["pic-al-04"]).code == "not-found"
    assert refused(world, "delivery.sendForReview", "veranza", [5]).code == "not-found"
    again = restart(world)
    assert [r["id"] for r in call(again, "delivery.reviews", "veranza")] == ["rv-1000", "rv-vz-01"]


def test_a_finish_switched_off_is_not_in_the_next_build(world: GuardKernel) -> None:
    off = call(world, "delivery.setIncluded", "veranza", "pic-vz-06", False)
    assert next(f for f in off["finals"] if f["pictureId"] == "pic-vz-06")["included"] is False
    built = call(world, "delivery.build", "veranza", ACK)
    assert "pic-vz-06" not in [f["pictureId"] for f in built["finals"] if f["included"]]
    title = next(p["title"] for p in world.state["pictures"] if p["id"] == "pic-vz-06")
    assert title not in call(world, "history.list", "veranza")[0]["summary"]
    again = restart(world)
    assert next(f for f in call(again, "delivery.pack", "veranza")["finals"] if f["pictureId"] == "pic-vz-06")["included"] is False
    on = call(again, "delivery.setIncluded", "veranza", "pic-vz-06", True)
    assert next(f for f in on["finals"] if f["pictureId"] == "pic-vz-06")["included"] is True
    assert refused(again, "delivery.setIncluded", "veranza", "pic-al-04", False).code == "not-found"


def test_an_empty_project_builds_with_no_acknowledgement(world: GuardKernel) -> None:
    pack = call(world, "delivery.pack", "cedar")
    assert (pack["finals"], pack["licenceReport"], pack["folder"]) == ([], [], None)
    assert call(world, "delivery.reviews", "cedar") == []
    assert refused(world, "delivery.pack", "nowhere").code == "not-found"
    built = call(world, "delivery.build", "cedar")
    assert built["folder"] == "P:\\Projects\\2026\\Cedar Row\\_delivery\\2026-12-09"
    assert call(world, "history.list", "cedar")[0]["summary"].startswith(f"Built the delivery pack in {built['folder']}. No finals.")


def test_a_finish_kept_as_a_concept_since_is_out_even_when_switched_in(world: GuardKernel) -> None:
    call(world, "delivery.setIncluded", "veranza", "pic-vz-08", True)
    next(p for p in world.state["pictures"] if p["id"] == "pic-vz-08")["label"] = "concept"
    built = call(world, "delivery.build", "veranza", ACK)
    row = next(f for f in built["finals"] if f["pictureId"] == "pic-vz-08")
    assert (row["label"], row["included"], row["excludedReason"]) == ("concept", False, CONCEPT_REASON)
    assert refused(world, "delivery.setIncluded", "veranza", "pic-vz-08", True).code == "concept-not-deliverable"


def test_the_acknowledgement_is_for_one_build(world: GuardKernel) -> None:
    call(world, "delivery.build", "veranza", ACK)
    assert refused(world, "delivery.build", "veranza").code == "unknown-sources-in-pack"
    assert refused(world, "delivery.build", "veranza", {"acknowledgeUnknownSources": False}).code == "unknown-sources-in-pack"


def test_a_renamed_project_still_owns_what_it_used_under_its_first_name(world: GuardKernel) -> None:
    before = call(world, "delivery.pack", "veranza")["licenceReport"]
    call(world, "projects.update", "veranza", {"name": "Veranza Towers"})
    assert call(world, "delivery.pack", "veranza")["licenceReport"] == before
    again = restart(world)
    assert call(again, "delivery.pack", "veranza")["licenceReport"] == before


@pytest.fixture
def carrier(tmp_path: Path, contract_dir: Path) -> GuardKernel:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    return open_guard(config, clock=FixedClock.at(NOW), options={})


def test_with_the_carrier_the_pack_is_written_in_the_projects_own_folder(carrier: GuardKernel, tmp_path: Path) -> None:
    folder = tmp_path / "studio" / "Elm Yard"
    project = call(carrier, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": str(folder)})
    assert call(carrier, "delivery.reviews", project["id"]) == []
    built = call(carrier, "delivery.build", project["id"])
    assert built["folder"] == str(folder / DELIVERY_FOLDER / "2026-12-09")
    assert sorted(p.name for p in (folder / DELIVERY_FOLDER / "2026-12-09").iterdir()) == [PACK_FILE, HISTORY_FILE]
    assert call(carrier, "delivery.build", project["id"])["folder"] == str(folder / DELIVERY_FOLDER / "2026-12-09") + "_2"


def test_with_the_carrier_a_hand_off_is_recorded_here_only(carrier: GuardKernel, tmp_path: Path) -> None:
    project = call(carrier, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": str(tmp_path / "Elm Yard")})
    carrier.state["pictures"].append(
        {"id": "pic-e-1", "projectId": project["id"], "label": "finish", "title": "Elm at dusk", "camera": None, "media": None, "sentToClientAt": None}
    )
    handoff = call(carrier, "delivery.sendForReview", project["id"], ["pic-e-1"])
    assert handoff["pictureTitles"] == ["Elm at dusk"]
    assert call(carrier, "history.list", project["id"])[0]["summary"] == (
        "Marked one picture as sent to the client for review: Elm at dusk. Nothing left the studio."
    )
