"""compare_declared: what a command declared against what the scene's fingerprints show it did."""

from __future__ import annotations

from typing import Any

import pytest

from sthyra_guard.extensions.compare import GONE, SHAPE_OR_POSITION, compare_declared, covered

NAMES = {"a1": "Wall_01", "a2": "Wall_02", "a3": "Window_01", "n1": "Proxy_01"}


def prints(fingerprints: dict[str, str], materials: dict[str, str] | None = None) -> dict[str, Any]:
    return {"fingerprints": fingerprints, "objectCount": len(fingerprints),
            "materialAssignments": materials if materials is not None else {k: "Concrete" for k in fingerprints}}


BEFORE = prints({"a1": "f1", "a2": "f2", "a3": "f3"})


def change(kinds: list[str], properties: list[str], targets: list[str] | None = None) -> dict[str, Any]:
    return {"level": "change", "changeKinds": kinds, "properties": properties, "targets": targets}


LOOK = {"level": "look", "changeKinds": [], "properties": []}
ADD = {"level": "add", "changeKinds": [], "properties": []}
NAME_ONLY = change(["set-property"], ["Name"], ["a1"])


def test_nothing_changed_matches_for_every_level() -> None:
    for declared in (LOOK, ADD, NAME_ONLY):
        out = compare_declared(BEFORE, BEFORE, declared, names=NAMES)
        assert out == {"declared": "matches", "outsideDeclared": [], "lockedSet": "unchanged", "differing": [],
                       "objectsBefore": 3, "objectsAfter": 3, "materialAssignmentsChanged": 0}


def test_a_declared_rename_matches_and_its_record_is_inside() -> None:
    record = [{"object": "a1", "property": "Name", "before": "Wall_01", "after": "X_Wall_01"}]
    assert compare_declared(BEFORE, BEFORE, NAME_ONLY, record=record)["declared"] == "matches"


def test_a_move_the_command_did_not_declare_is_changed_more_than_declared() -> None:
    after = prints({"a1": "f1", "a2": "f2-moved", "a3": "f3"})
    out = compare_declared(BEFORE, after, NAME_ONLY, names=NAMES)
    assert out["declared"] == "changed-more-than-declared"
    assert out["outsideDeclared"] == ["Wall_02"]


def test_a_declared_move_on_a_target_matches_and_off_target_does_not() -> None:
    after = prints({"a1": "f1-moved", "a2": "f2", "a3": "f3"})
    assert compare_declared(BEFORE, after, change(["transform"], [], ["a1"]))["declared"] == "matches"
    assert compare_declared(BEFORE, after, change(["set-property"], ["Position"], ["a1"]))["declared"] == "matches"
    assert compare_declared(BEFORE, after, change(["transform"], [], None))["declared"] == "matches"
    out = compare_declared(BEFORE, after, change(["transform"], [], ["a2"]), names=NAMES)
    assert out["declared"] == "changed-more-than-declared" and out["outsideDeclared"] == ["Wall_01"]
    # A material or a plain value does not cover a move.
    assert compare_declared(BEFORE, after, change(["assign-material"], [], ["a1"]))["declared"] == "changed-more-than-declared"


def test_a_material_needs_assign_material() -> None:
    after = prints({"a1": "f1", "a2": "f2", "a3": "f3"}, {"a1": "Glass", "a2": "Concrete", "a3": "Concrete"})
    out = compare_declared(BEFORE, after, NAME_ONLY, names=NAMES)
    assert out["declared"] == "changed-more-than-declared" and out["outsideDeclared"] == ["Wall_01"]
    assert out["materialAssignmentsChanged"] == 1
    assert compare_declared(BEFORE, after, change(["assign-material"], ["Material"], ["a1"]))["declared"] == "matches"
    assert compare_declared(BEFORE, after, change(["set-property"], ["Material"], ["a1"]))["declared"] == "matches"


def test_look_may_change_nothing_and_add_may_only_make_new_objects() -> None:
    grown = prints({"a1": "f1", "a2": "f2", "a3": "f3", "n1": "fn"})
    out = compare_declared(BEFORE, grown, LOOK, names=NAMES)
    assert out["declared"] == "changed-more-than-declared" and out["outsideDeclared"] == ["Proxy_01"]
    assert out["objectsAfter"] == 4
    assert compare_declared(BEFORE, grown, ADD)["declared"] == "matches"
    moved = prints({"a1": "f1-moved", "a2": "f2", "a3": "f3", "n1": "fn"})
    assert compare_declared(BEFORE, moved, ADD, names=NAMES)["outsideDeclared"] == ["Wall_01"]
    # An Add command's record may name only what it made.
    assert compare_declared(BEFORE, grown, ADD, record=[{"object": "n1", "property": "Renderable", "before": None, "after": "false"}])["declared"] == "matches"
    assert compare_declared(BEFORE, grown, ADD, record=[{"object": "a1", "property": "Name", "before": "x", "after": "y"}])["declared"] == "changed-more-than-declared"


def test_new_objects_from_a_change_need_reshape_and_no_object_may_go() -> None:
    grown = prints({"a1": "f1", "a2": "f2", "a3": "f3", "n1": "fn"})
    assert compare_declared(BEFORE, grown, change(["reshape"], ["Shape"], ["a1"]))["declared"] == "matches"
    assert compare_declared(BEFORE, grown, NAME_ONLY, names=NAMES)["outsideDeclared"] == ["Proxy_01"]
    shrunk = prints({"a1": "f1", "a3": "f3"})
    for declared in (LOOK, ADD, NAME_ONLY, change(["reshape", "transform", "set-aside"], ["Shape"], None)):
        out = compare_declared(BEFORE, shrunk, declared, names=NAMES)
        assert out["declared"] == "changed-more-than-declared" and out["outsideDeclared"] == ["Wall_02"]


def test_the_record_is_checked_against_the_declaration() -> None:
    record = [{"object": "a1", "property": "Name", "before": "a", "after": "b"},
              {"object": "a2", "property": "Name", "before": "a", "after": "b"},
              {"object": "a1", "property": "Bump amount", "before": "0.3", "after": "0.9"}]
    out = compare_declared(BEFORE, BEFORE, NAME_ONLY, names=NAMES, record=record)
    assert out["declared"] == "changed-more-than-declared" and out["outsideDeclared"] == ["Wall_02", "Wall_01"]
    settings = [{"object": "render-settings", "property": "Noise limit", "before": "0.01", "after": "0.005"}]
    assert compare_declared(BEFORE, BEFORE, NAME_ONLY, record=settings)["outsideDeclared"] == ["render-settings"]
    assert compare_declared(BEFORE, BEFORE, change(["render-settings"], ["Noise limit"]), record=settings)["declared"] == "matches"
    assert compare_declared(BEFORE, BEFORE, LOOK, record=record[:1])["declared"] == "changed-more-than-declared"


def test_a_free_script_is_not_declared_and_only_the_locked_set_is_judged() -> None:
    after = prints({"a1": "f1-moved", "a2": "f2", "a3": "f3"})
    out = compare_declared(BEFORE, after, None, locked=["a2", "a3"], names=NAMES)
    assert out["declared"] == "not-declared" and out["outsideDeclared"] == [] and out["lockedSet"] == "unchanged"


def test_the_locked_set_differs_when_a_locked_object_moves_or_goes() -> None:
    moved = prints({"a1": "f1", "a2": "f2-moved", "a3": "f3"})
    out = compare_declared(BEFORE, moved, NAME_ONLY, locked=["a2", "a3"], names=NAMES)
    assert out["lockedSet"] == "differs"
    assert out["differing"] == [{"objectId": "a2", "objectName": "Wall_02", "what": SHAPE_OR_POSITION}]
    gone = prints({"a1": "f1", "a3": "f3"})
    assert compare_declared(BEFORE, gone, None, locked=["a2"])["differing"] == [{"objectId": "a2", "objectName": "a2", "what": GONE}]
    # A locked object's material is an ordinary Change: the Locked Set does not differ.
    painted = prints({"a1": "f1", "a2": "f2", "a3": "f3"}, {"a1": "Concrete", "a2": "Glass", "a3": "Concrete"})
    assert compare_declared(BEFORE, painted, None, locked=["a2"])["lockedSet"] == "unchanged"


def test_a_readable_fingerprint_says_what_differs() -> None:
    before = prints({"a1": "Position=0, 0, 0|Rotation=0, 0, 0|Scale=100, 100, 100"})
    after = prints({"a1": "Position=0, 0, 0|Rotation=0, 0, 90|Scale=100, 100, 100"})
    assert compare_declared(before, after, None, locked=["a1"])["differing"][0]["what"] == "Rotation"


def test_what_each_kind_covers() -> None:
    assert covered(change(["transform"], [])) == {"Position", "Rotation", "Scale", "Pivot"}
    assert covered(change(["set-property"], ["Name", "Intensity"])) == {"Name", "Intensity"}
    assert covered(change(["reshape", "set-aside"], [])) == {"Shape", "Vertices", "Modifiers", "Layer"}


@pytest.mark.parametrize(
    "bad",
    [
        None,
        [],
        {"fingerprints": [], "objectCount": 0},
        {"fingerprints": {"a1": 1}, "objectCount": 1},
        {"fingerprints": {"a1": "f"}, "objectCount": True},
        {"fingerprints": {"a1": "f"}, "objectCount": 1, "materialAssignments": []},
        {"fingerprints": {"a1": "f"}, "objectCount": 3},
    ],
)
def test_fingerprints_that_are_not_the_whole_scene_are_refused(bad: Any) -> None:
    with pytest.raises(ValueError):
        compare_declared(BEFORE, bad, NAME_ONLY)
    with pytest.raises(ValueError):
        compare_declared(bad, BEFORE, NAME_ONLY)
