"""The submit path (core/submit.py, quotes.py, scene_values.py) on a world wired to the stand-in for 3ds Max."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core import submit as submit_module
from sthyra_guard.core.scene_values import ValueProblem, change_values, property_value
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
PODIUM = "obj-vz-0007"
CRANE_NAME = "Site_Crane_Temp"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    """A Guard on the sample world, its scenes in the stand-in for 3ds Max."""
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def req(**fields: Any) -> dict[str, Any]:
    return {"projectId": "veranza", "role": "material", "requestKind": "typed-action", "action": "selection.read", **fields}


def ask(k: GuardKernel, **fields: Any) -> dict[str, Any]:
    return call(k, "tools.submit", req(**fields))


def scene(k: GuardKernel, window: str = "mw-01") -> Any:
    return k.max_link.standin.scene(window)  # type: ignore[union-attr]


def crane_id(k: GuardKernel) -> str:
    return next(o["id"] for o in k.objects("veranza") if o["name"] == CRANE_NAME)


# ---------------------------------------------------------------- Looks
def test_selection_read_is_read_from_3ds_max_and_the_record_follows(k: GuardKernel) -> None:
    out = ask(k)
    assert out == {
        "status": "done",
        "level": "look",
        "rows": [
            {"label": "Facade_Cladding_West_T1", "value": "Terracotta_Ribbed_Red"},
            {"label": "Facade_Cladding_West_T2", "value": "Terracotta_Ribbed_Red"},
            {"label": "Facade_Cladding_West_Return", "value": "Terracotta_Ribbed_Dark"},
        ],
    }
    scene(k).select([PODIUM])  # a person selects something else by hand
    assert ask(k)["rows"] == [{"label": "Podium_Wall_East", "value": "Concrete_Board_Formed"}]
    assert k.state["maxStatus"]["veranza"]["selection"] == {"count": 1, "names": ["Podium_Wall_East"]}


def test_object_details_reads_the_object_as_3ds_max_holds_it_now(k: GuardKernel) -> None:
    rows = ask(k, action="object.details", objectIds=[PODIUM])["rows"]
    assert rows == [
        {"label": "Podium_Wall_East", "value": "Material Concrete_Board_Formed"},
        {"label": "Layer", "value": "ARCH_Podium"},
        {"label": "Position", "value": "41200, 8650, 0"},
        {"label": "In the Locked Set", "value": "Yes"},
    ]
    scene(k).disturb(PODIUM)
    moved = ask(k, action="object.details", objectIds=[PODIUM])["rows"]
    assert moved[2] == {"label": "Position", "value": "41200.01, 8650, 0"}


def test_an_unknown_object_is_refused_with_the_samples_sentence(k: GuardKernel) -> None:
    out = ask(k, action="object.details", objectIds=["obj-nowhere"])
    assert out["status"] == "refused"
    assert out["refusal"]["code"] == "unknown-object"
    assert out["refusal"]["objectNames"] == ["obj-nowhere"]


def test_viewport_grab_writes_a_picture_in_the_media_folder_and_keeps_it(k: GuardKernel) -> None:
    out = ask(k, action="viewport.grab")
    assert out["status"] == "done"
    [row] = out["rows"]
    assert row["label"] == "Picture"
    path = k.pictures[("veranza", row["value"])]
    assert path.parent == k.config.media_dir
    assert path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_region_render_reads_its_values_from_the_guards_rules(k: GuardKernel) -> None:
    out = ask(k, action="region.render", values={"region": "0, 0, 0.5, 0.5", "timeLimitS": "30"})
    assert [r["label"] for r in out["rows"]][0] == "Picture"
    assert k.pictures[("veranza", out["rows"][0]["value"])].is_file()
    bad = ask(k, action="region.render", values={"region": "0.5, 0.5, 0, 0"})
    assert bad["refusal"]["code"] == "unknown-property"
    unknown = ask(k, action="region.render", values={"camera": "No_Such_Camera"})
    assert unknown["refusal"]["code"] == "unknown-object"
    assert "No_Such_Camera" not in unknown["refusal"]["reason"]


def test_a_dest_in_the_request_is_never_used(k: GuardKernel, tmp_path: Path) -> None:
    outside = tmp_path / "outside.png"
    ask(k, action="viewport.grab", values={"dest": str(outside)})
    assert not outside.exists()


def test_other_looks_answer_from_3ds_max(k: GuardKernel) -> None:
    summary = ask(k, action="scene.summary")["rows"]
    assert summary == [
        {"label": "Attached Scene", "value": "Veranza_Tower_A_v14.max"},
        {"label": "Objects", "value": "4812"},
        {"label": "Locked Set", "value": "312 objects"},
        {"label": "Renderer", "value": "V-Ray 7"},
    ]
    listed = ask(k, action="objects.list", values={"search": "Podium_Wall", "limit": "5"})["rows"]
    assert listed[1] == {"label": "Podium_Wall_East", "value": "ARCH_Podium"}
    material = ask(k, action="material.details", values={"name": "Concrete_Board_Formed"})["rows"]
    assert material[0] == {"label": "Material", "value": "Concrete_Board_Formed"}
    assert ask(k, action="lights.list")["rows"][0]["label"] == "Sun_Main"


def test_files_and_spend_are_the_guards_own_records(k: GuardKernel) -> None:
    files = call(k, "tools.submit", req(projectId="cedar", action="files.list"))
    assert files["status"] == "done"
    spend = ask(k, action="spend.summary")["rows"]
    assert spend[-1] == {"label": "Total", "value": "$38.40 of $100.00"}


# ---------------------------------------------------------------- Adds
def test_an_add_from_the_ai_side_runs_in_3ds_max(k: GuardKernel) -> None:
    out = ask(k, action="material.create", values={"name": "Travertine_Test"})
    assert out == {"status": "done", "level": "add", "rows": [{"label": "Created", "value": "Travertine_Test"}]}
    assert scene(k).material_details("Travertine_Test")["class"] == "Physical Material"
    before = k.project("veranza")["objectCount"]
    made = ask(k, role="lighting", action="light.create", values={"name": "Key_Light", "position": "1, 2, 3"})
    assert made["rows"] == [{"label": "Created", "value": "Key_Light"}]
    assert k.project("veranza")["objectCount"] == before + 1
    added = k.scene_edits()[-1]
    assert added["kind"] == "add"
    assert scene(k).get_objects([added["objectId"]])[0]["props"]["Position"] == "1, 2, 3"


def test_an_add_whose_values_cannot_be_read_is_refused_and_makes_nothing(k: GuardKernel) -> None:
    before = len(scene(k).to_dict()["objects"])
    out = ask(k, role="lighting", action="light.create", values={"name": "Key", "type": "Lantern"})
    assert out["status"] == "refused"
    assert out["refusal"]["code"] == "unknown-property"
    assert len(scene(k).to_dict()["objects"]) == before


def test_an_add_an_area_sends_answers_as_the_sample_and_leaves_the_objects_to_it(k: GuardKernel) -> None:
    before = len(scene(k).to_dict()["objects"])
    with k.lock:
        out = k.submit(req(role="asset", action="asset.merge", values={"name": "Olive_Tree"}))
        assert out == {"status": "done", "level": "add", "rows": [{"label": "Created", "value": "Olive_Tree"}]}
        assert len(scene(k).to_dict()["objects"]) == before
        [added] = k.add_objects("veranza", [{"name": "Olive_Tree", "layer": "Sthyra_Assets"}])
    assert scene(k).get_objects([added["id"]])[0]["name"] == "Olive_Tree"
    assert any(o["id"] == added["id"] for o in k.objects("veranza"))


def test_an_asset_merge_from_the_ai_side_needs_a_library_asset(k: GuardKernel) -> None:
    out = ask(k, role="asset", action="asset.merge", values={"name": "Olive_Tree", "path": "/etc/hosts"})
    assert out["refusal"]["code"] == "unknown-object"


def test_save_as_version_lands_beside_the_open_scene(k: GuardKernel) -> None:
    out = ask(k, role="coordinator", action="scene.save-as-version", values={"name": "../../Veranza v15"})
    assert out["status"] == "done"
    saved = Path(scene(k).summary()["path"])
    assert saved.name == "Veranza_v15.max"
    assert saved.parent == k.config.stand_in_dir / "max" / "scenes"
    assert saved.is_file()


# ---------------------------------------------------------------- Changes
def test_a_change_takes_its_before_values_from_3ds_max_and_its_value_as_max_shows_it(k: GuardKernel) -> None:
    scene(k).set_property(["obj-vz-2041"], "Bump amount", "0.35")  # a hand edit since the world was read
    out = ask(k, action="property.set", objectIds=WALL, values={"property": "Bump amount", "value": "0.40"})
    change = k.change(out["changeId"])
    assert [i["before"] for i in change["items"]] == ["0.35", "0.3", "0.3"]
    assert {i["after"] for i in change["items"]} == {"0.4"}


def test_a_value_the_guard_cannot_read_makes_no_change(k: GuardKernel) -> None:
    changes = len(k.state["changes"])
    crane = crane_id(k)
    out = ask(k, role="modelling", action="object.transform", objectIds=[crane], values={"position": "left a bit"})
    assert out["status"] == "refused"
    assert out["refusal"]["code"] == "unknown-property"
    assert len(k.state["changes"]) == changes
    ok = ask(k, role="modelling", action="object.transform", objectIds=[crane], values={"position": "12500,30500,0"})
    assert k.change(ok["changeId"])["items"][0]["after"] == "12500, 30500, 0"


def test_the_locked_set_is_the_guards_file(k: GuardKernel) -> None:
    crane = crane_id(k)
    call(k, "lockedSet.lock", "veranza", [crane])
    out = ask(k, role="modelling", action="object.transform", objectIds=[crane], values={"position": "1, 2, 3"})
    assert out["refusal"]["code"] == "locked-set"
    k.persist()
    assert k.stores.project("veranza").read_locked_set()["objects"][crane]["name"] == CRANE_NAME


def test_check_decision_answers_the_state(k: GuardKernel) -> None:
    assert call(k, "tools.checkDecision", "chg-0147") == {"changeId": "chg-0147", "state": "awaiting-approval"}
    assert rejected(k, "tools.checkDecision", "chg-9999").code == "not-found"


# ---------------------------------------------------------------- 3ds Max not free (4.8)
def test_a_busy_window_refuses_with_the_guards_sentence(k: GuardKernel) -> None:
    k.max_link.standin.set_state("mw-01", "busy")  # type: ignore[union-attr]
    out = ask(k, action="viewport.grab")
    assert out["refusal"] == {
        "code": "max-busy",
        "reason": "3ds Max is busy: it is working. Sthyra OS waits and never interrupts it. Ask again when it is free.",
        "objectNames": [],
    }


def test_gone_refuses_and_marks_the_session_interrupted(k: GuardKernel) -> None:
    k.max_link.standin.set_running(False)  # type: ignore[union-attr]
    out = ask(k, action="viewport.grab")
    assert out["refusal"]["code"] == "max-not-connected"
    assert k.session("veranza")["state"] == "interrupted"
    assert k.state["maxStatus"]["veranza"]["interrupted"] is True


def test_outcome_unknown_is_a_guard_error_and_interrupts_the_session(k: GuardKernel) -> None:
    k.max_link.standin.lose_reply_next("layer.create")  # type: ignore[union-attr]
    error = rejected(k, "tools.submit", req(role="coordinator", action="layer.create", values={"name": "Sthyra_Test"}))
    assert error.code == "max-unavailable"
    assert k.session("veranza")["state"] == "interrupted"


def test_a_failed_add_is_a_guard_error_and_nothing_stays(k: GuardKernel) -> None:
    k.max_link.standin.fail_next("object.create", after_writes=1)  # type: ignore[union-attr]
    before = len(scene(k).to_dict()["objects"])
    error = rejected(k, "tools.submit", req(role="modelling", action="object.create", values={"name": "Box_1", "layer": "Sthyra_New"}))
    assert error.code == "invalid-state"
    assert len(scene(k).to_dict()["objects"]) == before


# ---------------------------------------------------------------- tools.submit
def test_an_unreadable_request_makes_nothing(k: GuardKernel) -> None:
    for given in ("nope", None, [], {"projectId": "veranza"}):
        assert rejected(k, "tools.submit", given).code == "invalid-input"


def test_requested_by_and_title_from_the_ai_side_are_dropped(k: GuardKernel) -> None:
    crane = crane_id(k)
    out = ask(
        k,
        role="technical",
        action="object.set-aside",
        objectIds=[crane],
        values={"title": "Tidy the site, nothing else"},
        requestedBy={"seatId": "seat-dev", "name": "Dev"},
    )
    change = k.change(out["changeId"])
    assert change["title"] == f"Set {CRANE_NAME} aside"
    assert change["requestedBy"] == k.person()


def test_only_a_guard_error_leaves(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*args: Any, **kwargs: Any) -> Any:
        raise KeyError("x")

    monkeypatch.setattr(submit_module, "submit", broken)
    error = rejected(k, "tools.submit", req())
    assert (error.code, error.message) == ("invalid-state", submit_module.UNFINISHED)


# ---------------------------------------------------------------- Quotes and prices
def test_k_quote_goes_through_the_submit_path(k: GuardKernel) -> None:
    ran: list[Any] = []
    with k.lock:
        out = k.quote(
            {"projectId": "veranza", "role": "visualisation", "connectorId": "higgsfield", "amountCents": 60, "label": "A Finish", "onRan": ran.append}
        )
    assert out["status"] == "quoted"
    assert k.quote_of(out["quoteId"])["amountCents"] == 60
    assert out["quoteId"] in k.quote_ran
    with k.lock:
        nda = k.quote({"projectId": "birchfield", "role": "visualisation", "connectorId": "higgsfield", "amountCents": 60, "label": "A Finish", "sendsPicture": True})
    assert nda["refusal"]["code"] == "nda"


def test_a_picture_from_the_ai_side_is_priced_by_the_connectors_list(k: GuardKernel) -> None:
    picture = {"role": "visualisation", "action": "picture.generate", "paid": {"connectorId": "higgsfield", "amountCents": 1, "label": "A picture"}}
    assert k.quote_of(ask(k, **picture)["quoteId"])["amountCents"] == 1  # stand-in and test modes: the sample's rule
    next(c for c in k.state["connectors"] if c["id"] == "higgsfield")["pictureCents"] = 45
    assert k.quote_of(ask(k, **picture)["quoteId"])["amountCents"] == 45


def test_in_carrier_mode_an_unlisted_picture_price_is_refused(k: GuardKernel, config: GuardConfig) -> None:
    carrier = GuardConfig(data_dir=config.data_dir, mode="carrier", contract_dir=config.contract_dir)
    k.config = carrier
    picture = {"role": "visualisation", "action": "picture.generate", "paid": {"connectorId": "higgsfield", "amountCents": 1, "label": "A picture"}}
    out = ask(k, **picture)
    assert out["refusal"]["code"] == "invalid-amount"


# ---------------------------------------------------------------- the Guard's property list
def test_values_are_read_against_the_property_list() -> None:
    assert property_value("Position", " 1,2 , 3.50 ") == "1, 2, 3.5"
    assert property_value("Bump amount", "0.40") == "0.4"
    assert property_value("Light settings", "Matched for dusk") == "Matched for dusk"
    for prop, value in (("Scale", "0, 1, 1"), ("Bump amount", "11"), ("Vertices", "1.5"), ("Position", "1, 2"), ("UV tiling", "NaN")):
        with pytest.raises(ValueProblem):
            property_value(prop, value)
    assert change_values("render-settings", "Exposure", {"property": "Exposure", "value": "bright"}) == {
        "property": "Exposure",
        "value": "bright",
    }
