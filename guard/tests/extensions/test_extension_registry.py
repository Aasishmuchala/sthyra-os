"""The Guard's Extension table: manifests loaded from folders, the command table (P1), on and off, the Hub list."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any, Callable

from sthyra_guard.config import REPO_DIR, GuardConfig
from sthyra_guard.core.rules import classify
from sthyra_guard.extensions import ExtensionRegistry, hub_entry

WORLD = json.loads((REPO_DIR / "contract" / "sample-world.json").read_text(encoding="utf-8"))


def without_switch(entry: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in entry.items() if k not in ("enabled", "recentRuns")}


def test_the_repository_extensions_load_into_the_command_table(sample_dir: Path) -> None:
    registry = ExtensionRegistry([sample_dir.parent]).load()
    assert registry.problems == []
    assert list(registry.extensions) == ["sample"]
    assert registry.extensions["sample"].folder == sample_dir
    table = {a: (e.level, e.kind, e.change_kinds, e.properties) for a, e in registry.commands.items()}
    assert table == {
        "sample.count-by-layer": ("look", None, (), ()),
        "sample.add-marker": ("add", None, (), ()),
        "sample.prefix-names": ("change", "set-property", ("set-property",), ("Name",)),
    }
    assert [i.name for i in registry.commands["sample.prefix-names"].inputs] == ["ids", "prefix"]


def test_for_config_reads_the_repository_folder_and_keeps_switches_in_the_workstation(tmp_path: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="test")
    registry = ExtensionRegistry.for_config(config, [tmp_path / "more"]).load()
    assert registry.folders == [REPO_DIR / "extensions", tmp_path / "more"]
    assert registry.on_off_file == config.workstation_dir / "extensions.json"
    assert "sample.prefix-names" in registry.commands


def test_the_table_answers_only_for_actions_it_holds(sample_dir: Path) -> None:
    registry = ExtensionRegistry([sample_dir.parent]).load()
    assert registry.command("sample.prefix-names") is not None
    for action in ["sample.nothing", "sample", "prefix-names", "matforge.assign", "", None, 7]:
        assert registry.command(action) is None  # type: ignore[arg-type]
    # The table cannot be written to from outside.
    try:
        registry.commands["sample.x"] = registry.commands["sample.prefix-names"]  # type: ignore[index]
        raise AssertionError("the table took a write")
    except TypeError:
        pass


def test_the_level_comes_from_the_table_never_from_the_request(sample_dir: Path) -> None:
    """P1: a request that calls a Change command a Look is classified as the manifest says."""
    registry = ExtensionRegistry([sample_dir.parent]).load()
    extensions = registry.merge_into([])
    extensions[0]["enabled"] = True
    request = {"requestKind": "extension-command", "action": "sample.prefix-names", "level": "look",
               "values": {"level": "look", "changeKind": "transform"}}
    outcome = classify(request, extensions)
    assert outcome["ok"] is True
    assert outcome["classification"]["level"] == "change"  # type: ignore[typeddict-item]
    assert outcome["classification"]["kind"] == "set-property"  # type: ignore[typeddict-item]
    assert registry.command("sample.prefix-names").level == "change"  # type: ignore[union-attr]


def test_a_new_extension_is_off_until_switched_on_and_the_switch_is_kept(tmp_path: Path, sample_dir: Path) -> None:
    on_off = tmp_path / "workstation" / "extensions.json"
    registry = ExtensionRegistry([sample_dir.parent], on_off_file=on_off).load()
    assert registry.is_enabled("sample") is False
    assert registry.hub_entry("sample")["enabled"] is False
    registry.set_enabled("sample", True)
    again = ExtensionRegistry([sample_dir.parent], on_off_file=on_off).load()
    assert again.is_enabled("sample") is True
    written = json.loads(on_off.read_text(encoding="utf-8"))
    assert [e["id"] for e in written] == ["sample"] and written[0]["enabled"] is True
    assert without_switch(written[0]) == without_switch(hub_entry(again.extensions["sample"].manifest, enabled=True))
    again.set_enabled("sample", False)
    assert ExtensionRegistry([sample_dir.parent], on_off_file=on_off).load().is_enabled("sample") is False


def test_the_switch_file_is_the_hub_list_the_guard_writes(tmp_path: Path, sample_dir: Path) -> None:
    """extensions.json holds the whole Hub list: switching one Extension leaves the others as they were."""
    on_off = tmp_path / "extensions.json"
    world = copy.deepcopy(WORLD["state"]["extensions"])
    on_off.write_text(json.dumps(world, indent=2) + "\n", encoding="utf-8")
    registry = ExtensionRegistry([sample_dir.parent], on_off_file=on_off).load()
    assert registry.on_off() == {e["id"]: e["enabled"] for e in world}
    assert registry.is_enabled("sample") is False
    registry.set_enabled("sample", True)
    written = json.loads(on_off.read_text(encoding="utf-8"))
    assert written[:6] == world
    assert written[6]["id"] == "sample" and written[6]["enabled"] is True


def test_only_true_is_on_and_an_unreadable_switch_file_is_all_off(tmp_path: Path, sample_dir: Path) -> None:
    on_off = tmp_path / "extensions.json"
    on_off.write_text(json.dumps([{"id": "sample", "enabled": "yes"}]), encoding="utf-8")
    registry = ExtensionRegistry([sample_dir.parent], on_off_file=on_off).load()
    assert registry.is_enabled("sample") is False
    for text in ["{", '{"sample": true}', '[{"id": "sample", "enabled": NaN}]']:
        on_off.write_text(text, encoding="utf-8")
        assert registry.on_off() == {}


def test_merge_adds_new_extensions_in_the_types_shape(sample_dir: Path) -> None:
    registry = ExtensionRegistry([sample_dir.parent]).load()
    extensions = copy.deepcopy(WORLD["state"]["extensions"])
    registry.merge_into(extensions)
    assert [e["id"] for e in extensions][-1] == "sample"
    sample = extensions[-1]
    assert list(sample) == ["id", "name", "version", "summary", "enabled", "needs", "outsideServices", "dataLeaving",
                            "commands", "recentRuns"]
    assert sample["enabled"] is False and sample["recentRuns"] == []
    assert sample["needs"] == ["3ds Max 2026"] and sample["outsideServices"] == [] and sample["dataLeaving"] == "Nothing"
    assert sample["commands"] == [
        {"id": "count-by-layer", "name": "count-by-layer", "level": "look", "description": "Count the objects on each layer.", "paid": False},
        {"id": "add-marker", "name": "add-marker", "level": "add",
         "description": "Add a marker on the Sthyra_Markers layer, at an object or at the origin.", "paid": False},
        {"id": "prefix-names", "name": "prefix-names", "level": "change",
         "description": "Put a prefix in front of the given objects' names.", "paid": False, "changeKind": "set-property"},
    ]
    assert extensions[:6] == WORLD["state"]["extensions"]


def test_merge_keeps_the_switch_and_the_runs_and_takes_the_manifest(sample_dir: Path) -> None:
    registry = ExtensionRegistry([sample_dir.parent]).load()
    runs = [{"id": "run-1", "at": "2026-12-09T10:00:00.000Z", "commandName": "prefix-names", "projectName": "P",
             "outcome": "succeeded", "durationSec": 1, "message": None}]
    old = {"id": "sample", "name": "Old", "version": "0.1.0", "summary": "Old", "enabled": True, "needs": [],
           "outsideServices": [], "dataLeaving": "Nothing", "commands": [], "recentRuns": runs}
    extensions = [old]
    registry.merge_into(extensions)
    assert extensions[0] is old
    assert old["enabled"] is True and old["recentRuns"] == runs
    assert old["name"] == "Sthyra Sample" and old["version"] == "1.0.0" and len(old["commands"]) == 3


def test_the_stand_in_manifests_mirror_the_world_hub(standin_dir: Path) -> None:
    """The stand-ins carry the sample Hub's entries exactly, so merging them changes nothing the screens see."""
    registry = ExtensionRegistry([standin_dir]).load()
    assert registry.problems == []
    world = WORLD["state"]["extensions"]
    for entry in world:
        assert without_switch(registry.hub_entry(entry["id"])) == without_switch(entry), entry["id"]
    merged = registry.merge_into(copy.deepcopy(world))
    assert merged == world
    # Every Change command declares the kind the world classifies it by.
    for entry in world:
        for command in entry["commands"]:
            row = registry.command(f"{entry['id']}.{command['id']}")
            assert row is not None and row.level == command["level"] and row.kind == command.get("changeKind")


def test_broken_and_duplicate_extensions_are_not_loaded_and_say_why(
    tmp_path: Path, sample_dir: Path, sample_manifest: dict[str, Any], make_extension: Callable[[dict[str, Any], str], Path]
) -> None:
    broken = copy.deepcopy(sample_manifest)
    broken["id"] = "broken"
    broken["commands"][0]["level"] = "everything"
    make_extension(broken, "COMMANDS = {}\n")
    twin = copy.deepcopy(sample_manifest)
    folder = make_extension({**twin, "id": "twin"}, "COMMANDS = {}\n")
    (folder / "extension.json").write_text(json.dumps(twin), encoding="utf-8")  # declares the id "sample" again
    moduleless = copy.deepcopy(sample_manifest)
    moduleless["id"] = "moduleless"
    gone = make_extension(moduleless, "COMMANDS = {}\n")
    (gone / "python" / "sthyra_sample.py").unlink()
    (tmp_path / "test-extensions" / "no-manifest").mkdir()

    registry = ExtensionRegistry([sample_dir.parent, tmp_path / "test-extensions", tmp_path / "missing"]).load()
    assert list(registry.extensions) == ["sample"]
    problems = {Path(p.folder).name: p.message for p in registry.problems}
    assert problems == {
        "broken": "commands[0].level must be look, add or change.",
        "twin": "Another folder already holds the Extension sample.",
        "moduleless": "There is no Python module called sthyra_sample in it.",
    }
    assert all(not a.startswith(("broken.", "moduleless.")) for a in registry.commands)


def test_an_id_that_starts_the_guards_own_actions_is_refused(
    tmp_path: Path, sample_manifest: dict[str, Any], make_extension: Callable[[dict[str, Any], str], Path]
) -> None:
    for reserved in ("object", "scene", "material", "free-script", "extension", "undo"):
        make_extension({**copy.deepcopy(sample_manifest), "id": reserved}, "COMMANDS = {}\n")
    registry = ExtensionRegistry([tmp_path / "test-extensions"]).load()
    assert registry.extensions == {} and registry.commands == {}
    assert sorted(Path(p.folder).name for p in registry.problems) == sorted(["object", "scene", "material", "free-script", "extension", "undo"])
    assert {p.message for p in registry.problems} >= {"The id object is the start of the Guard's own actions."}
