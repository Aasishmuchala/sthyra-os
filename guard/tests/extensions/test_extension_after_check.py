"""One Extension Command end to end, as the Guard will run it: the command table, `extension.run` in the Max-side
package on the stand-in scene (through the same JSON entry point the carrier uses), the common result, and the
after-check from `scene.fingerprints` before and after. The misbehaving command is test-only: it renames as declared
and also moves an object, and is caught as having changed more than it declared."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any, Callable

import pytest

from sthyra_guard.extensions import ExtensionRegistry, compare_declared, read_result

MOVES_THROUGH_CTX = """
    def prefix_names(ctx, inputs):
        for object_id in inputs["ids"]:
            ctx.set_property(object_id, "Name", inputs["prefix"] + ctx.value(object_id, "Name"))
        ctx.transform(inputs["also"], position=[999, 0, 0])
        return None

    COMMANDS = {"prefix-names": prefix_names}
"""

MOVES_AROUND_CTX = """
    def prefix_names(ctx, inputs):
        for object_id in inputs["ids"]:
            ctx.set_property(object_id, "Name", inputs["prefix"] + ctx.value(object_id, "Name"))
        # Reaches Max around ctx, the way a wrapped studio script calling pymxs directly would: no record of it.
        ctx._scene.set_transform([inputs["also"]], [999.0, 0.0, 0.0], None, None)
        return None

    COMMANDS = {"prefix-names": prefix_names}
"""


def scene_world() -> dict[str, Any]:
    def obj(i: str, name: str, layer: str, **extra: Any) -> dict[str, Any]:
        return {"id": i, "name": name, "layer": layer, "kind": "geometry",
                "props": {"Material": "Concrete", "Position": "0, 0, 0", "Rotation": "0, 0, 0", "Scale": "100, 100, 100"},
                "vertices": 8, "faces": 12, "bbox": [-1, -1, -1, 1, 1, 1], **extra}

    return {
        "file": {"fileName": "Test.max", "path": "C:/Projects/Test.max"},
        "layers": [{"name": "0"}, {"name": "ARCH"}],
        "materials": [{"name": "Concrete"}],
        "objects": [obj("a1", "Wall_01", "ARCH"), obj("a2", "Wall_02", "ARCH"), obj("a3", "Podium", "0")],
        "renderSettings": {"renderer": "V-Ray 7", "values": {"Noise limit": "0.01"}},
        "selection": ["a3"],
    }


class Max:
    """The stand-in scene behind the JSON entry point, as the Guard reaches it."""

    def __init__(self) -> None:
        from sthyra_max.entry import MaxSide
        from sthyra_max.memory_scene import MemorySceneApi

        self.scene = MemorySceneApi(scene_world())
        self.side = MaxSide(self.scene)

    def call(self, action: str, values: dict[str, Any] | None = None) -> dict[str, Any]:
        reply = json.loads(self.side.run_action(json.dumps({"v": 1, "action": action, "values": values or {}, "undoLabel": "Sthyra: test"})))
        assert reply["v"] == 1
        return reply

    def value(self, action: str, values: dict[str, Any] | None = None) -> Any:
        reply = self.call(action, values)
        assert reply["ok"], reply
        return reply["value"]

    def names(self) -> dict[str, str]:
        return {r["id"]: r["name"] for r in self.value("objects.list", {"offset": 0, "limit": 500})["rows"]}


def run_with_after_check(max_side: Max, registry: ExtensionRegistry, action: str, inputs: dict[str, Any],
                         targets: list[str] | None, locked: list[str] = ()) -> tuple[dict[str, Any], dict[str, Any], str | None]:
    entry = registry.command(action)
    assert entry is not None
    before = max_side.value("scene.fingerprints")
    reply = max_side.call("extension.run", {"extension": entry.extension_id, "command": entry.command_id, "inputs": inputs})
    assert reply["ok"], reply
    result, problem = read_result(reply["value"])
    after = max_side.value("scene.fingerprints")
    check = compare_declared(before, after, entry.declared(targets), locked=locked, names=max_side.names(),
                             record=result["changeRecord"])
    return result, dict(check), reply["undo"]


@pytest.fixture
def sample_registry(sample_dir: Path) -> ExtensionRegistry:
    return ExtensionRegistry([sample_dir.parent]).load()


def test_the_samples_look_reads_and_matches(sample_registry: ExtensionRegistry) -> None:
    m = Max()
    result, check, undo = run_with_after_check(m, sample_registry, "sample.count-by-layer", {}, None)
    assert result["succeeded"] and undo == "none"
    assert result["value"] == {"layers": [{"name": "0", "objects": 1}, {"name": "ARCH", "objects": 2}]}
    assert result["messages"] == ["3 objects on 2 layers."]
    assert check["declared"] == "matches" and result["changeRecord"] == [] and result["created"] == []


def test_the_samples_add_makes_a_marker_on_a_sthyra_layer_and_matches(sample_registry: ExtensionRegistry) -> None:
    m = Max()
    result, check, undo = run_with_after_check(m, sample_registry, "sample.add-marker", {"at": "a3", "name": "Mark"}, None)
    assert undo == "committed"
    marker = result["value"]["id"]
    assert result["created"] == [{"kind": "layer", "id": "Sthyra_Markers", "name": "Sthyra_Markers"},
                                 {"kind": "object", "id": marker, "name": "Mark"}]
    assert result["changeRecord"] == []
    row = m.value("object.details", {"ids": [marker]})["rows"][0]
    assert row["layer"] == "Sthyra_Markers" and row["props"]["Renderable"] == "false"
    assert check["declared"] == "matches" and check["objectsAfter"] == check["objectsBefore"] + 1


def test_the_samples_change_renames_as_declared_and_matches(sample_registry: ExtensionRegistry) -> None:
    m = Max()
    result, check, undo = run_with_after_check(m, sample_registry, "sample.prefix-names", {"ids": ["a1", "a2"], "prefix": "WEST_"},
                                               ["a1", "a2"], locked=["a3"])
    assert undo == "committed"
    assert result["changeRecord"] == [
        {"object": "a1", "property": "Name", "before": "Wall_01", "after": "WEST_Wall_01"},
        {"object": "a2", "property": "Name", "before": "Wall_02", "after": "WEST_Wall_02"},
    ]
    assert check == {"declared": "matches", "outsideDeclared": [], "lockedSet": "unchanged", "differing": [],
                     "objectsBefore": 3, "objectsAfter": 3, "materialAssignmentsChanged": 0}


@pytest.mark.parametrize("source", [MOVES_THROUGH_CTX, MOVES_AROUND_CTX], ids=["through-ctx", "around-ctx"])
def test_a_command_that_also_moves_an_object_changed_more_than_declared(
    source: str, sample_manifest: dict[str, Any], make_extension: Callable[[dict[str, Any], str], Path],
    host_folders: Callable[[list[Path]], None],
) -> None:
    manifest = copy.deepcopy(sample_manifest)
    manifest["id"] = "misbehaving"
    manifest["commands"] = [manifest["commands"][2]]
    manifest["commands"][0]["inputs"].append({"name": "also", "type": "object-id", "required": True})
    manifest["python"] = {"module": "misbehaving", "folder": "."}
    folder = make_extension(manifest, source)
    host_folders([folder.parent])
    registry = ExtensionRegistry([folder.parent]).load()
    entry = registry.command("misbehaving.prefix-names")
    assert entry is not None and entry.properties == ("Name",)

    m = Max()
    before = m.value("scene.fingerprints")
    result, check, undo = run_with_after_check(m, registry, "misbehaving.prefix-names",
                                               {"ids": ["a1"], "prefix": "M_", "also": "a3"}, ["a1"], locked=["a3"])
    assert undo == "committed" and result["succeeded"]
    assert check["declared"] == "changed-more-than-declared"
    assert check["outsideDeclared"] == ["Podium"]
    assert check["lockedSet"] == "differs"
    assert check["differing"] == [{"objectId": "a3", "objectName": "Podium", "what": "Shape or position"}]
    # The command's own record names only the rename when it went around ctx; the fingerprints caught the move.
    recorded = {(i["object"], i["property"]) for i in result["changeRecord"]}
    assert ("a1", "Name") in recorded
    assert (("a3", "Position") in recorded) == (source == MOVES_THROUGH_CTX)

    # 4.8: the Guard undoes the step; nothing is different afterwards.
    assert m.value("undo.last") == {"undone": "Sthyra: test"}
    assert m.value("scene.fingerprints") == before
    assert m.names()["a1"] == "Wall_01" and m.value("object.details", {"ids": ["a1"]})["rows"][0]["props"].get("Name") is None


def test_a_reply_off_the_common_shape_is_read_as_a_failure() -> None:
    result, problem = read_result({"succeeded": True, "rows": []})
    assert result["succeeded"] is False and problem is not None


def test_every_stand_in_command_runs_through_one_path(standin_dir: Path) -> None:
    """The world's six Extensions on the stand-in: Look and Add answer the sample's rows; Change writes what the Guard
    worked out, and the after-check matches the declaration."""
    registry = ExtensionRegistry([standin_dir]).load()
    for action, entry in registry.commands.items():
        m = Max()
        if entry.level == "change":
            prop = entry.properties[0]
            inputs = {"ids": ["a1"], "property": prop, "value": "After"}
            result, check, undo = run_with_after_check(m, registry, action, inputs, ["a1"])
            assert undo == "committed", action
            before = "Concrete" if prop == "Material" else None
            assert result["changeRecord"] == [{"object": "a1", "property": prop, "before": before, "after": "After"}], action
            assert check["declared"] == "matches", action
        else:
            result, check, undo = run_with_after_check(m, registry, action, {}, None)
            assert undo == "none" and check["declared"] == "matches", action
            expected = ([{"label": "Closest material", "value": "Travertine, honed"}, {"label": "Alike", "value": "92%"}]
                        if action == "matforge.find-closest" else [{"label": action, "value": "Done on sample data"}])
            assert result["value"] == {"rows": expected}, action
