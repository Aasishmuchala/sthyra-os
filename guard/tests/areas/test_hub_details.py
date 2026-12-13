"""The Hub's detail (areas/hub_details.py): an Extension's sheet from live state and from its extension.json, the
settings kept on disk, a Connector's sheet, and the SDK document from the Extension contract."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.areas.hub_details import REGISTRY, SDK_SECTIONS, at_least
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import REPO_DIR, GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.extensions.manifest import CHANGE_KINDS, INPUT_TYPES
from sthyra_guard.extensions.registry import ExtensionRegistry
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def test_maxslims_sheet_from_live_state(k: GuardKernel) -> None:
    maxslim = call(k, "hub.extension", "maxslim")
    assert maxslim["name"] == "MaxSlim" and maxslim["documentation"] and maxslim["settings"]
    run_id, detail = next((r, d) for r, d in maxslim["runDetail"].items() if d["changeId"] == "chg-0122")
    assert (detail["afterCheck"], detail["undone"]) == ("changed-more-than-declared", True) and detail["error"]
    run = next(r for r in maxslim["recentRuns"] if r["id"] == run_id)
    assert (run["outcome"], run["commandName"]) == ("failed", "slim-scene")
    assert [r["at"] for r in maxslim["recentRuns"]] == sorted((r["at"] for r in maxslim["recentRuns"]), reverse=True)
    assert set(maxslim["commandDetail"]) == {c["id"] for c in maxslim["commands"]}
    needs = {n["name"]: n for n in maxslim["needsDetail"]}
    assert needs["3ds Max 2026"]["met"] is True
    assert needs["Forest Pack 9.0 or later"] == {"name": "Forest Pack 9.0 or later", "wants": "9.0 or later", "found": "8.2.1", "met": False}
    assert "technical" in maxslim["roles"]
    # The Hub's list is untouched by the detail, and holds the undone run once.
    listed = next(e for e in call(k, "hub.extensions") if e["id"] == "maxslim")
    assert "documentation" not in listed
    assert [r["id"] for r in listed["recentRuns"]].count("run-0884") == 1
    assert refused(k, "hub.extension", "nope").code == "not-found"


def test_3ds_max_not_running_means_the_need_is_not_met(k: GuardKernel) -> None:
    call(k, "demo.setMaxRunning", False)
    needs = {n["name"]: n for n in call(k, "hub.extension", "maxslim")["needsDetail"]}
    assert needs["3ds Max 2026"] == {"name": "3ds Max 2026", "wants": "2026 or later", "found": None, "met": False}


def test_settings_are_checked_and_kept_on_disk(k: GuardKernel, config: GuardConfig) -> None:
    before = call(k, "hub.extension", "maxslim")
    choice = next(s for s in before["settings"] if s["kind"] == "choice")
    toggle = next(s for s in before["settings"] if s["kind"] == "switch")
    text = next(s for s in before["settings"] if s["kind"] == "text")
    error = refused(k, "hub.setExtensionSetting", "maxslim", choice["id"], "not an option")
    assert (error.code, error.message) == ("invalid-input", f"{choice['label']} is one of {', '.join(choice['options'])}.")
    assert refused(k, "hub.setExtensionSetting", "maxslim", toggle["id"], "yes").message == f"{toggle['label']} is on or off."
    assert refused(k, "hub.setExtensionSetting", "maxslim", choice["id"], 4).message == f"{choice['label']} needs a value."
    assert refused(k, "hub.setExtensionSetting", "maxslim", text["id"], "   ").message == f"{text['label']} cannot be empty."
    assert refused(k, "hub.setExtensionSetting", "maxslim", "no-such-setting", True).code == "not-found"
    assert refused(k, "hub.setExtensionSetting", "nope", choice["id"], "2K").code == "not-found"

    other = next(o for o in choice["options"] if o != choice["value"])
    after = call(k, "hub.setExtensionSetting", "maxslim", choice["id"], other)
    assert next(s for s in after["settings"] if s["id"] == choice["id"])["value"] == other
    call(k, "hub.setExtensionSetting", "maxslim", toggle["id"], not toggle["value"])
    call(k, "hub.setExtensionSetting", "maxslim", text["id"], "  _reports  ")
    k.persist()  # what /rpc does after every method
    assert json.loads((config.workstation_dir / "areas" / "hubDetails.json").read_text(encoding="utf-8"))["settings"]["maxslim"]
    again = load_guard(config, clock=FixedClock.at(NOW), options={"now": NOW})
    values = {s["id"]: s["value"] for s in call(again, "hub.extension", "maxslim")["settings"]}
    assert values == {choice["id"]: other, toggle["id"]: not toggle["value"], text["id"]: "_reports"}
    assert [r["id"] for r in next(e for e in again.state["extensions"] if e["id"] == "maxslim")["recentRuns"]].count("run-0884") == 1


def test_a_waiting_change_of_the_extension_is_listed(k: GuardKernel) -> None:
    assert call(k, "hub.extension", "maxslim")["waitingChanges"] == []
    out = call(k, "tools.submit", {"projectId": "veranza", "role": "technical", "requestKind": "extension-command", "action": "maxslim.slim-scene"})
    assert out["status"] == "awaiting-decision"
    assert [c["id"] for c in call(k, "hub.extension", "maxslim")["waitingChanges"]] == [out["changeId"]]
    assert call(k, "hub.extension", "matforge")["waitingChanges"] == []
    k.change(out["changeId"])["state"] = "rejected"
    assert call(k, "hub.extension", "maxslim")["waitingChanges"] == []


def test_a_connectors_sheet(k: GuardKernel) -> None:
    higgsfield = call(k, "hub.connector", "higgsfield")
    assert (higgsfield["keyId"], higgsfield["keyPresent"]) == ("key-higgsfield", True)
    assert sum(line["cents"] for line in higgsfield["spendLines"]) == higgsfield["spendCents"]
    call(k, "settings.removeKey", "key-higgsfield")
    after = call(k, "hub.connector", "higgsfield")
    assert (after["keyPresent"], after["state"]) == (False, "signed-out")
    poliigon = call(k, "hub.connector", "poliigon")
    assert poliigon["keyId"] is None and poliigon["writtenAnswer"]["state"] == "drafted"
    assert call(k, "hub.connector", "cosmos")["writtenAnswer"]["state"] == "drafted"
    assert call(k, "hub.connector", "polyhaven")["writtenAnswer"] is None
    assert refused(k, "hub.connector", "nope").code == "not-found"


def test_the_sdk_document_sets_out_the_extension_contract(k: GuardKernel) -> None:
    sections = call(k, "hub.sdk")["sections"]
    assert sections[: len(SDK_SECTIONS)] == SDK_SECTIONS
    contract = sections[-1]
    assert contract["heading"] == "The extension.json file"
    assert all(t in contract["body"] for t in INPUT_TYPES)
    assert len(CHANGE_KINDS) == 7 and "Free Script" not in contract["body"]


def test_an_extension_from_its_extension_json(k: GuardKernel) -> None:
    """An Extension the Guard loaded (the sample Extension) and merged into the Hub's list shows its own contract."""
    ExtensionRegistry.for_config(k.config).load().merge_into(k.state["extensions"])
    sample = call(k, "hub.extension", "sample")
    assert sample["documentation"][0]["body"] == sample["summary"]
    assert sample["documentation"][1] == {"heading": "What it sends out", "body": "Nothing leaves the studio."}
    assert sample["keyKeptIn"] == "Needs no key."
    assert sample["settings"] == [] and sample["runDetail"] == {}
    assert sample["commandDetail"]["prefix-names"] == {
        "inputs": [{"name": "ids", "kind": "object-ids", "required": True}, {"name": "prefix", "kind": "text", "required": True}],
        "returns": "A Change Record: each object, its name before and after.",
        "longRunning": False,
    }
    assert sample["needsDetail"] == [{"name": "3ds Max 2026", "wants": "2026 or later", "found": "3ds Max 2026.3", "met": True}]


def test_needs_and_keys_written_in_extension_json(k: GuardKernel, tmp_path: Path) -> None:
    manifest = json.loads((REPO_DIR / "extensions" / "sthyra-sample" / "extension.json").read_text(encoding="utf-8"))
    manifest.update(
        id="lighter",
        name="Lighter",
        needs={"max": "2027", "renderer": "V-Ray 7", "maxPlugins": [{"name": "Forest Pack", "version": "8.0"}, {"name": "Unknown Thing"}]},
        sendsOut=[{"service": "Higgsfield", "connector": "higgsfield", "data": "The reference photo, on Cloud Allowed Projects"}],
    )
    manifest["commands"][0].update(connector="higgsfield", priceCents=35)
    folder = tmp_path / "more" / "lighter"
    (folder / "python").mkdir(parents=True)
    (folder / "python" / "sthyra_sample.py").write_text("", encoding="utf-8")
    (folder / "extension.json").write_text(json.dumps(manifest), encoding="utf-8")
    registry = ExtensionRegistry([tmp_path / "more"]).load()
    assert registry.problems == []
    registry.merge_into(k.state["extensions"])
    k.runtime[REGISTRY] = registry

    lighter = call(k, "hub.extension", "lighter")
    needs = {n["name"]: (n["found"], n["met"]) for n in lighter["needsDetail"]}
    assert needs == {
        "3ds Max 2027": ("3ds Max 2026.3", False),
        "V-Ray 7": ("7.10.02", True),
        "Forest Pack 8.0": ("8.2.1", True),
        "Unknown Thing": (None, False),
    }
    assert lighter["keyKeptIn"] == "The Higgsfield key, in the Windows credential store. Only the Guard reads it."
    assert lighter["documentation"][1]["body"] == "Higgsfield: The reference photo, on Cloud Allowed Projects"


@pytest.mark.parametrize(
    ("found", "wanted", "met"),
    [
        ("3ds Max 2026.3", "2026", True),
        ("2025.9", "2026", False),
        ("7.10.02", "7.0", True),
        ("1.118", "1.100", True),
        ("1.99", "1.100", False),
        ("8.2.1", "9.0", False),
        ("v9", "9.0", False),
        ("", "0", True),
    ],
)
def test_versions_compare_number_by_number(found: str, wanted: str, met: bool) -> None:
    assert at_least(found, wanted) is met


# ---------------------------------------------------------------- the full Extension list
SAMPLE_SIX = ["matforge", "maxslim", "maxoptimizer", "maxrescue", "maxgaffer", "maxdirector"]


def test_test_worlds_keep_the_samples_list(k: GuardKernel) -> None:
    assert [e["id"] for e in call(k, "hub.extensions")] == SAMPLE_SIX


def test_the_stand_in_list_takes_in_the_installed_extension_and_keeps_the_six_as_they_are(tmp_path: Path, contract_dir: Path) -> None:
    sample = create_world(GuardConfig(data_dir=tmp_path / "test", mode="test", contract_dir=contract_dir), clock=FixedClock.at(NOW), options={"now": NOW})
    config = GuardConfig(data_dir=tmp_path / "standin", mode="stand-in", contract_dir=contract_dir)
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})
    listed = call(k, "hub.extensions")
    assert [e["id"] for e in listed] == [*SAMPLE_SIX, "sample"]
    assert listed[:6] == call(sample, "hub.extensions")
    added = listed[6]
    assert (added["name"], added["enabled"]) == ("Sthyra Sample", False)
    assert [c["id"] for c in added["commands"]] == ["count-by-layer", "add-marker", "prefix-names"]
    # Switched on, it stays on after a restart.
    call(k, "hub.setExtensionEnabled", "sample", True)
    k.persist()
    again = load_guard(config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert next(e for e in call(again, "hub.extensions") if e["id"] == "sample")["enabled"] is True
    assert [e["id"] for e in call(again, "hub.extensions")] == [*SAMPLE_SIX, "sample"]


def test_with_the_carrier_only_installed_extensions_are_taken_in(tmp_path: Path, contract_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    standin_only = tmp_path / "max"
    (standin_only / "sthyra_max" / "standin" / "extensions").mkdir(parents=True)
    config = GuardConfig(data_dir=tmp_path / "carrier", mode="carrier", contract_dir=contract_dir, max_dir=standin_only)
    from sthyra_guard.world import open_guard

    k = open_guard(config, clock=FixedClock.at(NOW), options={})
    ids = [e["id"] for e in call(k, "hub.extensions")]
    assert ids[-1] == "sample" and ids.count("sample") == 1
