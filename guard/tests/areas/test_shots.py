"""The shots area (areas/shots.py): client notes read into items by the stand-in's Role work, accepting and skipping
items, render review (refused on NDA), set consistency and render versions; the carrier's answers that the
conversation does the Roles' work; and that what the area writes is on disk after a restart."""

from __future__ import annotations

from typing import Any

import pytest

from sthyra_guard.areas import shots as shots_area
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin import role_work_shots as role_work
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    """A Guard on the sample world, its scenes in the stand-in, so the Locked Set is read from 3ds Max."""
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def shot(k: GuardKernel, project_id: str, camera: str) -> dict[str, Any]:
    return next(s for s in call(k, "shots.list", project_id) if s["camera"] == camera)


def read_sample(k: GuardKernel) -> dict[str, Any]:
    return call(k, "shots.readNotes", "veranza", {"text": call(k, "shots.sampleNotes"), "from": "Trifecta design team"})


def test_the_sample_notes_read_as_six_items_with_the_locked_set_conflict(k: GuardKernel) -> None:
    changes = call(k, "changes.list", "veranza")
    intake = read_sample(k)
    assert intake["id"] == "intake-1000" and intake["readInFull"] is True
    assert [i["camera"] for i in intake["items"]] == ["C01", "C03", "C04", "C07", None, "C02"]
    assert [i["id"] for i in intake["items"]] == [f"intake-1000-{n}" for n in range(1, 7)]
    conflicts = [i for i in intake["items"] if i["conflict"]]
    assert [(i["camera"], i["conflict"]) for i in conflicts] == [("C03", {"with": "locked-set", "text": role_work.SAMPLE_CONFLICT_TEXT})]
    assert call(k, "changes.list", "veranza") == changes
    entry = call(k, "history.list", "veranza")[0]
    assert (entry["summary"], entry["role"]) == ("Read client notes from Trifecta design team into 6 items. Nothing in the scene changed.", "coordinator")
    assert call(k, "shots.intake", "veranza")[0]["id"] == intake["id"]


def test_the_conflict_follows_the_locked_set(k: GuardKernel) -> None:
    wall = next(o for o in k.objects("veranza") if o["name"] == role_work.SAMPLE_CONFLICT_OBJECT)
    del k.state["lockedObjects"]["veranza"][wall["id"]]
    assert all(i["conflict"] is None for i in read_sample(k)["items"])


def test_other_text_is_one_item_per_line(k: GuardKernel) -> None:
    intake = call(k, "shots.readNotes", "veranza", {"text": "C09 brighter\n\n  more plants ", "from": "  "})
    assert intake["readInFull"] is False and intake["from"] == "Client"
    assert [(i["text"], i["camera"], i["workKind"]) for i in intake["items"]] == [("C09 brighter", "C09", "other"), ("more plants", None, "other")]
    assert call(k, "shots.readNotes", "veranza", {"text": "Camera 4: warmer please", "from": "Client"})["items"][0]["camera"] == "C04"
    error = refused(k, "shots.readNotes", "veranza", {"text": " \n ", "from": "Client"})
    assert (error.code, error.message) == ("invalid-input", "Paste the client’s notes first.")


def test_accepting_assigning_and_skipping_items(k: GuardKernel) -> None:
    intake = read_sample(k)
    c03 = next(i for i in intake["items"] if i["camera"] == "C03")
    before = shot(k, "veranza", "C03")
    after = call(k, "shots.acceptItem", intake["id"], c03["id"])
    assert next(i for i in after["items"] if i["id"] == c03["id"])["state"] == "accepted"
    added = next(n for n in shot(k, "veranza", "C03")["notes"] if n["id"] not in {b["id"] for b in before["notes"]})
    assert (added["text"], added["from"], added["state"], added["conflict"]["with"]) == (c03["text"], "Trifecta design team", "open", "locked-set")
    assert refused(k, "shots.acceptItem", intake["id"], c03["id"]).message == "This item was already accepted."

    loose = next(i for i in intake["items"] if i["camera"] is None)
    assert refused(k, "shots.acceptItem", intake["id"], loose["id"]).message == "Choose a camera first."
    assert refused(k, "shots.assignCamera", intake["id"], loose["id"], "C99").message == "There is no camera C99 in this shot book. Choose one that is."
    assert next(i for i in call(k, "shots.assignCamera", intake["id"], loose["id"], "C05")["items"] if i["id"] == loose["id"])["camera"] == "C05"
    call(k, "shots.acceptItem", intake["id"], loose["id"])
    assert any(n["text"] == loose["text"] for n in shot(k, "veranza", "C05")["notes"])

    shots = call(k, "shots.list", "veranza")
    first = intake["items"][0]
    assert call(k, "shots.skipItem", intake["id"], first["id"])["items"][0]["state"] == "skipped"
    assert call(k, "shots.list", "veranza") == shots
    assert refused(k, "shots.acceptItem", intake["id"], first["id"]).message == "This item was skipped."
    assert refused(k, "shots.skipItem", "intake-none", "x").message == "There is no reading of client notes intake-none."
    assert refused(k, "shots.skipItem", intake["id"], "x").message == "There is no item x in this reading."


def test_review_is_refused_on_nda_and_gives_notes_on_veranza(k: GuardKernel) -> None:
    bf = shot(k, "birchfield", "C01")
    error = refused(k, "shots.requestReview", bf["id"])
    assert (error.code, error.message) == ("nda", shots_area.NDA_REVIEW)
    assert call(k, "shots.review", bf["id"]) is None
    vz = shot(k, "veranza", "C03")
    review = call(k, "shots.requestReview", vz["id"])
    assert review["shotId"] == vz["id"] and review["against"]["references"]
    assert [n["topic"] for n in review["notes"]] == ["exposure", "material", "standing-rule", "composition"]
    assert review["notes"][0]["text"] == "Reads 0.9 EV darker than the set’s median. Worth matching before it goes to the client."
    assert all(n["state"] == "open" for n in review["notes"])
    assert shot(k, "veranza", "C03")["status"] == vz["status"]
    assert call(k, "shots.review", vz["id"])["id"] == review["id"]
    c07 = call(k, "shots.requestReview", shot(k, "veranza", "C07")["id"])
    assert c07["notes"][0]["text"] == "The light sits 1800 K cooler than the set’s median, so this camera reads apart from the others."

    first, *rest = review["notes"]
    after = call(k, "shots.setReviewNoteState", review["id"], first["id"], "agreed")
    assert after["notes"][0]["state"] == "agreed" and after["notes"][1:] == rest
    assert refused(k, "shots.setReviewNoteState", "review-none", "n", "agreed").code == "not-found"
    # A second review of the same Shot replaces the first.
    second = call(k, "shots.requestReview", vz["id"])
    assert [r["id"] for r in k.state["areas"]["shots"]["reviews"]].count(second["id"]) == 1
    assert call(k, "shots.review", vz["id"])["id"] == second["id"]


def test_consistency_measures_every_rendered_camera(k: GuardKernel) -> None:
    shots = call(k, "shots.list", "veranza")
    consistency = call(k, "shots.consistency", "veranza")
    assert sorted(c["camera"] for c in consistency["cameras"]) == sorted(s["camera"] for s in shots)
    assert consistency["median"] == {"exposureEv": 11.2, "whiteBalanceK": 5550, "contrast": 0.61}
    outliers = {c["camera"]: c["outliers"] for c in consistency["cameras"] if c["outliers"]}
    assert outliers == {"C03": ["Exposure"], "C05": ["Contrast"], "C07": ["White balance"]}
    assert len(call(k, "shots.consistency", "birchfield")["cameras"]) == len(call(k, "shots.list", "birchfield"))


def test_render_versions_of_a_camera(k: GuardKernel) -> None:
    c01 = shot(k, "veranza", "C01")
    versions = call(k, "shots.renders", c01["id"])
    assert [v["version"] for v in versions] == list(range(min(5, c01["revisionRounds"] + 1), 0, -1))
    assert versions[0]["media"] == c01["latestRender"]
    assert all(v["fileName"].endswith(f"_C01_v{v['version']:02d}.png") for v in versions)
    assert versions[1]["media"]["src"].startswith("sample-media/")
    assert refused(k, "shots.renders", "shot-none").message == "There is no shot shot-none."


def test_with_the_carrier_the_conversation_does_the_roles_work(k: GuardKernel) -> None:
    k.config.mode = "carrier"
    assert call(k, "shots.sampleNotes") == ""
    assert refused(k, "shots.readNotes", "veranza", {"text": "", "from": "Client"}).code == "invalid-input"
    error = refused(k, "shots.readNotes", "veranza", {"text": "C01 cooler", "from": "Client"})
    assert (error.code, error.message) == ("invalid-state", shots_area.NOTES_IN_CONVERSATION)
    assert refused(k, "shots.requestReview", shot(k, "birchfield", "C01")["id"]).code == "nda"
    error = refused(k, "shots.requestReview", shot(k, "veranza", "C03")["id"])
    assert (error.code, error.message) == ("invalid-state", shots_area.REVIEW_IN_CONVERSATION)
    error = refused(k, "shots.consistency", "veranza")
    assert (error.code, error.message) == ("invalid-state", shots_area.CONSISTENCY_IN_CONVERSATION)
    assert call(k, "shots.intake", "veranza") == []
    assert k.state["counters"]["other"] == 1000


def test_readings_and_reviews_are_on_disk_after_a_restart(k: GuardKernel) -> None:
    intake = read_sample(k)
    review = call(k, "shots.requestReview", shot(k, "veranza", "C03")["id"])
    k.persist()
    again = load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert call(again, "shots.intake", "veranza") == [intake]
    assert call(again, "shots.review", review["shotId"]) == review


def test_an_archived_project_takes_no_shots_work(k: GuardKernel) -> None:
    intake = read_sample(k)
    k.project("veranza")["archived"] = True
    assert refused(k, "shots.readNotes", "veranza", {"text": "C01", "from": "Client"}).code == "project-archived"
    assert refused(k, "shots.acceptItem", intake["id"], intake["items"][0]["id"]).code == "project-archived"
    assert refused(k, "shots.requestReview", shot(k, "veranza", "C03")["id"]).code == "project-archived"
