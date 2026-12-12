"""Applying a Change in 3ds Max (core/apply.py) and its Change Record on disk, for every kind of architecture 4.6:
the old material saved and loaded back, values and transforms kept before and after, Set Aside back to its layer, a
reshape's modifier removed, relinks and render settings, and an Extension Command checked after it ran."""

from __future__ import annotations

import json
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core import apply as apply_module
from sthyra_guard.core.apply import gone_reason
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
SEEDED_WALL = ["Terracotta_Ribbed_Red", "Terracotta_Ribbed_Red", "Terracotta_Ribbed_Dark"]
CRANE = "obj-vz-5120"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def rejected(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def req(**fields: Any) -> dict[str, Any]:
    return {"projectId": "veranza", "role": "modelling", "requestKind": "typed-action", **fields}


def new_change(k: GuardKernel, request: dict[str, Any]) -> str:
    out = call(k, "tools.submit", request)
    assert out["status"] == "awaiting-decision", out
    return out["changeId"]


def scene(k: GuardKernel) -> Any:
    return k.max_link.standin.scene("mw-01")  # type: ignore[union-attr]


def record_of(k: GuardKernel, change_id: str) -> dict[str, Any]:
    return next(r for r in k.state["records"] if r["changeId"] == change_id)


def test_gone_reason_lists_names_as_a_sentence() -> None:
    assert gone_reason(["A"]) == "A is no longer in the scene, so nothing can be written to it."
    assert gone_reason(["A", "B", "C"]) == "A, B and C are no longer in the scene, so nothing can be written to them."


def test_a_material_change_saves_the_old_materials_and_its_record_on_disk(k: GuardKernel) -> None:
    call(k, "decisions.approve", "chg-0147")
    record = record_of(k, "chg-0147")
    folder = k.stores.changes("veranza").files_dir("chg-0147")
    saved = sorted(p.name for p in folder.iterdir())
    assert saved == ["Terracotta_Ribbed_Dark.json", "Terracotta_Ribbed_Red.json"]
    assert record["filesCreated"] == [
        ".sthyra\\changes\\chg-0147\\files\\Terracotta_Ribbed_Red.json",
        ".sthyra\\changes\\chg-0147\\files\\Terracotta_Ribbed_Dark.json",
    ]
    assert record["reversal"] == "from-record"
    k.persist()
    on_disk = json.loads((folder.parent / "record.json").read_text(encoding="utf-8"))
    assert on_disk["id"] == "cr-0147"
    assert [i["before"] for i in on_disk["items"]] == SEEDED_WALL
    # Reversing loads the saved material back, even after the scene lost it.
    scene(k)._materials.pop("Terracotta_Ribbed_Dark", None)
    call(k, "decisions.reverse", "chg-0147")
    assert [scene(k)._objects[i].props["Material"] for i in WALL] == SEEDED_WALL
    assert "Terracotta_Ribbed_Dark" in scene(k)._materials


def test_a_material_the_scene_lacks_is_made_before_it_is_assigned(k: GuardKernel) -> None:
    change_id = new_change(k, req(role="material", action="material.assign", objectIds=WALL, values={"material": "Bark_Dark"}))
    assert "Bark_Dark" not in scene(k)._materials
    call(k, "decisions.approve", change_id)
    assert [scene(k)._objects[i].props["Material"] for i in WALL] == ["Bark_Dark"] * 3


def test_a_move_keeps_before_and_after_and_reverses(k: GuardKernel) -> None:
    change_id = new_change(k, req(action="object.transform", objectIds=[CRANE], values={"position": "1, 2, 3"}))
    call(k, "decisions.approve", change_id)
    assert scene(k)._objects[CRANE].props["Position"] == "1, 2, 3"
    item = record_of(k, change_id)["items"][0]
    assert (item["property"], item["before"], item["after"]) == ("Position", "12000, 30500, 0", "1, 2, 3")
    assert record_of(k, change_id)["filesCreated"] == [f".sthyra\\changes\\{change_id}\\record.json"]
    call(k, "decisions.reverse", change_id)
    assert scene(k)._objects[CRANE].props["Position"] == "12000, 30500, 0"


def test_a_value_change_keeps_before_and_after_and_reverses(k: GuardKernel) -> None:
    change_id = new_change(k, req(role="material", action="property.set", objectIds=["obj-vz-2041"], values={"property": "Bump amount", "value": "0.5"}))
    call(k, "decisions.approve", change_id)
    assert scene(k)._objects["obj-vz-2041"].props["Bump amount"] == "0.5"
    call(k, "decisions.reverse", change_id)
    assert scene(k)._objects["obj-vz-2041"].props["Bump amount"] == "0.3"


def test_set_aside_returns_to_the_original_layer(k: GuardKernel) -> None:
    layer = scene(k)._objects[CRANE].layer
    change_id = new_change(k, req(action="object.set-aside", objectIds=[CRANE]))
    call(k, "decisions.approve", change_id)
    assert scene(k)._objects[CRANE].layer == "Sthyra_Set_Aside"
    assert record_of(k, change_id)["restore"]["layers"] == {CRANE: layer}
    call(k, "decisions.reverse", change_id)
    assert scene(k)._objects[CRANE].layer == layer


def test_a_reshape_adds_a_modifier_and_reversing_removes_it(k: GuardKernel) -> None:
    modifiers = [m["name"] for m in scene(k)._objects[CRANE].modifiers]
    change_id = new_change(k, req(action="object.reshape", objectIds=[CRANE], values={"shape": "Shell"}))
    call(k, "decisions.approve", change_id)
    added = record_of(k, change_id)["restore"]["addedModifiers"]
    assert list(added) == [CRANE]
    assert [m["name"] for m in scene(k)._objects[CRANE].modifiers] == [*modifiers, added[CRANE]]
    call(k, "decisions.reverse", change_id)
    assert [m["name"] for m in scene(k)._objects[CRANE].modifiers] == modifiers


def test_a_relink_is_written_and_reversed(k: GuardKernel) -> None:
    deps = call(k, "scene.dependencies", "veranza")
    dep = next(d for d in deps if d.get("path"))
    out = call(k, "scene.relink", "veranza", [{"id": dep["id"], "newPath": "P:\\Library\\moved.jpg"}])
    assert out["status"] == "awaiting-decision"
    call(k, "decisions.approve", out["changeId"])
    assert "P:\\Library\\moved.jpg" in scene(k)._deps
    assert dep["path"] not in scene(k)._deps
    call(k, "decisions.reverse", out["changeId"])
    assert dep["path"] in scene(k)._deps


def test_an_object_gone_before_the_write_refuses_it(k: GuardKernel) -> None:
    change_id = new_change(k, req(action="object.transform", objectIds=[CRANE], values={"position": "1, 2, 3"}))
    scene(k)._objects.pop(CRANE)
    error = rejected(k, "decisions.approve", change_id)
    assert error.code == "invalid-state"
    assert error.message == "Site_Crane_Temp is no longer in the scene, so nothing can be written to it."
    assert k.change(change_id)["state"] == "awaiting-approval"


# ---------------------------------------------------------------- Extension Commands
def extension_change(k: GuardKernel) -> str:
    return new_change(
        k,
        req(role="material", requestKind="extension-command", action="matforge.assign", objectIds=WALL, values={"material": "Travertine_Honed_MatForge"}),
    )


def test_an_extension_command_is_checked_after_it_ran_and_keeps_its_hosts_record(k: GuardKernel) -> None:
    change_id = extension_change(k)
    change = call(k, "decisions.approve", change_id)
    assert change["state"] == "awaiting-verdict"
    assert change["afterCheck"]["declared"] == "matches"
    assert change["afterCheck"]["lockedSet"] == "unchanged"
    assert change["afterCheck"]["materialAssignmentsChanged"] == 3
    record = record_of(k, change_id)
    assert [(i["objectId"], i["before"], i["after"]) for i in record["items"]] == [
        (i, b, "Travertine_Honed_MatForge") for i, b in zip(WALL, SEEDED_WALL)
    ]
    call(k, "decisions.reverse", change_id)
    assert [scene(k)._objects[i].props["Material"] for i in WALL] == SEEDED_WALL


def test_an_extension_command_that_changed_more_than_declared_is_undone(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    change_id = extension_change(k)
    # What the person approved, made narrower than what the command does: no material may change.
    monkeypatch.setattr(apply_module, "declaration_of", lambda change: {"level": "change", "changeKinds": [], "properties": [], "targets": WALL})
    change = call(k, "decisions.approve", change_id)
    assert change["state"] == "reversed"
    assert change["reversedVia"] == "after-check"
    assert change["afterCheck"]["declared"] == "changed-more-than-declared"
    assert change["afterCheck"]["action"] == "undone"
    assert [scene(k)._objects[i].props["Material"] for i in WALL] == SEEDED_WALL
    history = call(k, "history.list", "veranza")
    assert history[0]["kind"] == "refusal" and "The step was undone." in history[0]["summary"]


def test_an_extension_command_whose_host_says_nothing_has_no_record(k: GuardKernel, monkeypatch: pytest.MonkeyPatch) -> None:
    change_id = extension_change(k)
    link = k.max_link
    real_call = link.call  # type: ignore[union-attr]

    def without_record(instance: str, action: str, values: dict[str, Any], **kw: Any) -> dict[str, Any]:
        result = dict(real_call(instance, action, values, **kw))
        if action == "extension.run" and result.get("ok"):
            result["value"] = {**result["value"], "changeRecord": []}
        return result

    monkeypatch.setattr(link, "call", without_record)
    change = call(k, "decisions.approve", change_id)
    assert change["state"] == "awaiting-verdict"
    assert change["recordId"] is None
    assert change["reversible"] is False
    assert change["notReversibleReason"] == (
        f"matforge.assign did not say what it changed, so {change_id} has no Change Record. "
        "Restore Recovery Point Veranza_Tower_A_v14_recovery_09.max instead."
    )
    assert rejected(k, "decisions.reverse", change_id).message == change["notReversibleReason"]
