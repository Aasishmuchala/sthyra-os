"""Scene health (areas/scene_health.py) on a world wired to the stand-in for 3ds Max: checks read from the scene,
fixes through the Guard, the files a scene depends on, and drawing revisions."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.areas import scene_health
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"
VZ = "P:\\Projects\\2026\\Trifecta Veranza"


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


def scene(k: GuardKernel, window: str = "mw-01") -> Any:
    return k.max_link.standin.scene(window)  # type: ignore[union-attr]


def finding(k: GuardKernel, kind: str, test: Any) -> dict[str, Any]:
    check = next(c for c in call(k, "scene.checks", "veranza") if c["kind"] == kind)
    return next(f for f in check["findings"] if test(f))


def apply_by_hand(k: GuardKernel, change_id: str, *, reverse: bool = False) -> None:
    """What applying (or reversing) a Change does to the scene, done here through the Max link, with the Change's state
    set as a decision leaves it. core/apply.py (T18) is not part of these tests."""
    change = k.change(change_id)
    with k.lock:
        if change["kind"] == "relink-paths":
            pairs = [(i["after"], i["before"]) if reverse else (i["before"], i["after"]) for i in change["items"]]
            values: dict[str, Any] = {"items": [{"from": a, "to": b} for a, b in pairs]}
            action = "paths.relink"
        else:
            item = change["items"][0]
            values = {"property": item["property"], "value": item["before"] if reverse else item["after"]}
            action = "render-settings.change"
        result = k.max_link.call("mw-01", action, values, undo_label="Sthyra: test")  # type: ignore[union-attr]
        assert result["ok"], result
        change["state"] = "reversed" if reverse else "awaiting-verdict"
        change["decidedAt"] = k.now()


# ---------------------------------------------------------------- the world's facts in the stand-in's scene
def test_a_new_world_puts_the_samples_facts_into_the_stand_ins_scenes(k: GuardKernel) -> None:
    veranza = scene(k)
    deps = {d["path"]: d for d in veranza.dependencies()}
    assert len(deps) == 14
    assert deps["D:\\Downloads\\Terracotta_Ribbed_Red_bump.png"]["missing"] is True
    assert len(deps["D:\\Downloads\\Terracotta_Ribbed_Red_bump.png"]["usedBy"]) == 4102
    assert deps["R:\\Entourage\\Trees\\Veranza_Entourage_Trees.vrmesh"]["missing"] is True
    assert deps[f"{VZ}\\Maps\\Facade\\Terracotta_Ribbed_Red_diffuse.jpg"]["missing"] is False
    values = veranza.render_settings()["values"]
    assert values["Output folder"] == f"{VZ}\\Renders\\v13"
    assert values["Output gamma"] == "1.0"
    assert (values["Cryptomatte"], values["Z-depth"]) == ("Off", "Off")
    assert veranza.summary()["units"] == "Millimeters"
    assert [x["name"] for x in veranza.lights() if not x["on"]] == ["Light_Facade_Wash_03"]
    # Every other scene: millimetres and an output gamma of 1.0, and no files the world does not name.
    birchfield = scene(k, "mw-06")
    assert birchfield.render_settings()["values"] == {"Output gamma": "1.0"}
    assert birchfield.dependencies() == []


def test_the_stand_in_keeps_them_across_a_restart_in_stand_in_mode(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="stand-in", contract_dir=contract_dir)
    create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})
    again = load_guard(config, clock=FixedClock.at(NOW))
    assert len(scene(again).dependencies()) == 14
    assert scene(again).render_settings()["values"]["Output folder"] == f"{VZ}\\Renders\\v13"
    pre = call(again, "scene.runCheck", "veranza", "pre-render")
    assert len(pre["findings"]) == 6


# ---------------------------------------------------------------- checks
def test_the_seeded_health_check_stays_as_the_world_wrote_it(k: GuardKernel) -> None:
    checks = call(k, "scene.checks", "veranza")
    assert [c["kind"] for c in checks] == ["health"]
    health = checks[0]
    assert health["id"] == "chk-0001"
    assert len(health["findings"]) == 9
    assert health["sceneFileName"] == "Veranza_Tower_A_v14.max"
    assert health["ranAt"] == "2026-12-09T09:20:00.000Z"
    assert health["passes"] is False
    assert all("key" not in f and "spec" not in f for f in health["findings"])


def test_the_pre_render_check_reads_the_scene_and_changes_nothing(k: GuardKernel) -> None:
    changes = call(k, "changes.list", "veranza")
    requests = len(call(k, "history.list", "veranza", {"kinds": ["request"]}))
    check = call(k, "scene.runCheck", "veranza", "pre-render")
    assert check["id"] == "chk-0002"
    assert [f["group"] for f in check["findings"]] == [
        "render-output",
        "render-elements",
        "missing-files",
        "memory",
        "lights",
        "render-output",
    ]
    problem = check["findings"][0]
    assert problem["severity"] == "problem"
    assert problem["title"] == "The output folder is the previous version's"
    assert problem["detail"] == f"Frames would be written to {VZ}\\Renders\\v13, among the v13 renders, not to {VZ}\\Renders\\v14."
    assert problem["fix"] == {"label": "Point the output at the v14 folder", "level": "change", "extensionName": None}
    assert check["findings"][1]["title"] == "Cryptomatte and Z-depth are switched off"
    assert check["findings"][2]["title"] == "2 textures are still missing"
    assert check["findings"][4]["title"] == "Light_Facade_Wash_03 is switched off"
    assert check["findings"][5]["title"] == "Ten cameras are set to render at 5120 × 2880, as 16-bit EXR"
    assert check["memoryEstimateGb"] == 160
    assert check["passes"] is False
    assert call(k, "changes.list", "veranza") == changes
    entries = call(k, "history.list", "veranza", {"kinds": ["request"]})
    assert len(entries) == requests + 1
    assert entries[0]["summary"] == "Meera ran the pre-render check on Veranza_Tower_A_v14.max: 6 findings."
    assert entries[0]["level"] == "look"
    assert [c["kind"] for c in call(k, "scene.checks", "veranza")] == ["health", "pre-render"]


def test_a_check_reads_whatever_the_scene_holds_now(k: GuardKernel) -> None:
    veranza = scene(k)
    # A person points the output at the right folder, switches Cryptomatte on and another light off, by hand.
    veranza._render_values["Output folder"] = f"{VZ}\\Renders\\v14"
    veranza._render_values["Cryptomatte"] = "On"
    sun = next(r for r in veranza._objects.values() if r.name == "Sun_Main")
    sun.data["on"] = False
    check = call(k, "scene.runCheck", "veranza", "pre-render")
    titles = [f["title"] for f in check["findings"]]
    assert "The output folder is the previous version's" not in titles
    assert "Z-depth is switched off" in titles
    assert "Two lights are switched off" in titles
    assert check["passes"] is True


def test_a_file_only_3ds_max_reports_is_listed_and_found_missing(k: GuardKernel) -> None:
    veranza = scene(k)
    veranza._deps["C:\\Temp\\Stray_Normal.png"] = {"kind": "texture", "missing": True, "usedBy": ["obj-vz-0012"]}
    deps = call(k, "scene.dependencies", "veranza")
    assert len(deps) == 15
    stray = deps[-1]
    assert stray["fileName"] == "Stray_Normal.png"
    assert (stray["type"], stray["state"], stray["usedBy"], stray["suggestedPath"]) == ("texture", "missing", 1, None)
    assert "usedByIds" not in stray
    health = call(k, "scene.runCheck", "veranza", "health")
    found = next(f for f in health["findings"] if f["title"] == "Stray_Normal.png is missing")
    assert found["objectNames"] == ["Tower_Core_Shell"]
    assert found["fix"] is None
    assert found["detail"] == "Not found at C:\\Temp\\Stray_Normal.png."


def test_the_health_check_on_veranza_finds_the_samples_nine(k: GuardKernel) -> None:
    check = call(k, "scene.runCheck", "veranza", "health")
    assert [f["group"] for f in check["findings"]] == [
        "missing-files",
        "missing-files",
        "broken-paths",
        "heavy-objects",
        "heavy-objects",
        "materials",
        "layers",
        "memory",
        "lights",
    ]
    seeded = next(c for c in k.state["areas"]["sceneHealth"]["checks"] if c["id"] == "chk-0001")
    assert [f["title"] for f in check["findings"]] == [f["title"] for f in seeded["findings"]]
    assert [f["detail"] for f in check["findings"]] == [f["detail"] for f in seeded["findings"]]


def test_the_standards_check_reads_names_layers_units_and_gamma_from_the_scene(k: GuardKernel) -> None:
    check = call(k, "scene.runCheck", "veranza", "standards")
    assert [f["title"] for f in check["findings"]] == [
        "Output gamma is 1.0",
        "Two textures are outside the Project's Maps folder",
    ]
    assert check["memoryEstimateGb"] is None
    gamma = check["findings"][0]
    assert gamma["fix"] == {"label": "Set output gamma to 2.2", "level": "change", "extensionName": None}
    # Objects and units that break the standards, made in 3ds Max.
    veranza = scene(k)
    with k.lock:
        k.add_objects("veranza", [{"name": "Box001", "layer": "0"}, {"name": "Omni004", "layer": "0", "kind": "light"}])
    veranza._file["units"] = "Centimeters"
    titles = [f["title"] for f in call(k, "scene.runCheck", "veranza", "standards")["findings"]]
    assert "2 objects keep the name 3ds Max gave it" in titles
    assert "Omni004 is not on the LIGHTS layer" in titles
    assert "System units are centimetres" in titles
    for s in call(k, "settings.standards"):
        call(k, "settings.setStandardEnabled", s["id"], False)
    none = call(k, "scene.runCheck", "veranza", "standards")
    assert none["findings"] == []
    assert none["passes"] is True


def test_a_check_needs_a_scene_3ds_max_free_and_a_known_kind(k: GuardKernel) -> None:
    assert rejected(k, "scene.runCheck", "cedar", "health").code == "invalid-state"
    busy = rejected(k, "scene.runCheck", "alder", "health")
    assert (busy.code, busy.details) == ("max-unavailable", {"refusalCode": "max-busy"})
    assert rejected(k, "scene.runCheck", "veranza", "nothing").code == "invalid-input"
    assert rejected(k, "scene.runCheck", "veranza", 5).code == "invalid-input"
    assert rejected(k, "scene.checks", "nowhere").code == "not-found"
    call(k, "demo.setMaxConnection", "veranza", "dialog-waiting")
    assert rejected(k, "scene.runCheck", "veranza", "pre-render").code == "max-unavailable"
    assert [c["kind"] for c in call(k, "scene.checks", "veranza")] == ["health"]


def test_a_look_3ds_max_refuses_leaves_no_check_and_takes_no_number(k: GuardKernel) -> None:
    # 3ds Max turns busy between the Guard's record of it and the check's first Look.
    k.max_link.standin.set_state("mw-01", "busy")  # type: ignore[union-attr]
    error = rejected(k, "scene.runCheck", "veranza", "pre-render")
    assert (error.code, error.details) == ("max-unavailable", {"refusalCode": "max-busy"})
    assert k.state["areas"]["sceneHealth"]["counter"] == 1
    k.max_link.standin.set_state("mw-01", "connected")  # type: ignore[union-attr]
    assert call(k, "scene.runCheck", "veranza", "pre-render")["id"] == "chk-0002"


def test_reads_for_the_screens_do_not_fail_while_3ds_max_is_busy(k: GuardKernel) -> None:
    k.max_link.standin.set_state("mw-01", "busy")  # type: ignore[union-attr]
    assert len(call(k, "scene.dependencies", "veranza")) == 14
    assert call(k, "scene.dependencies", "cedar") == []


# ---------------------------------------------------------------- fixes
def test_a_missing_texture_fix_is_a_relink_change_the_finding_follows(k: GuardKernel) -> None:
    texture = finding(k, "health", lambda f: f["group"] == "missing-files")
    outcome = call(k, "scene.fix", texture["id"])
    assert outcome["status"] == "awaiting-decision"
    change = call(k, "changes.get", outcome["changeId"])
    assert change["kind"] == "relink-paths"
    assert change["items"] == [
        {
            "objectId": "dep-vz-02",
            "objectName": "Terracotta_Ribbed_Red_bump.png",
            "property": "Path",
            "before": "D:\\Downloads\\Terracotta_Ribbed_Red_bump.png",
            "after": f"{VZ}\\Maps\\Facade\\Terracotta_Ribbed_Red_bump.png",
            "locked": False,
        }
    ]
    assert finding(k, "health", lambda f: f["id"] == texture["id"])["state"] == "fix-waiting"
    assert rejected(k, "scene.fix", texture["id"]).code == "invalid-state"

    apply_by_hand(k, outcome["changeId"])
    assert finding(k, "health", lambda f: f["id"] == texture["id"])["state"] == "fixed"
    deps = call(k, "scene.dependencies", "veranza")
    assert len(deps) == 14
    relinked = next(d for d in deps if d["id"] == "dep-vz-02")
    assert (relinked["path"], relinked["state"], relinked["suggestedPath"]) == (f"{VZ}\\Maps\\Facade\\Terracotta_Ribbed_Red_bump.png", "found", None)

    apply_by_hand(k, outcome["changeId"], reverse=True)
    now = finding(k, "health", lambda f: f["id"] == texture["id"])
    assert (now["state"], now["changeId"]) == ("open", None)
    assert next(d for d in call(k, "scene.dependencies", "veranza") if d["id"] == "dep-vz-02")["state"] == "missing"


def test_relinking_both_missing_files_checks_what_it_is_given(k: GuardKernel) -> None:
    missing = [d for d in call(k, "scene.dependencies", "veranza") if d["state"] == "missing"]
    items = [{"id": d["id"], "newPath": d["suggestedPath"]} for d in missing]
    assert rejected(k, "scene.relink", "veranza", []).code == "invalid-input"
    assert rejected(k, "scene.relink", "veranza", [{"id": missing[0]["id"], "newPath": " "}]).code == "invalid-input"
    assert rejected(k, "scene.relink", "veranza", [{"id": missing[0]["id"], "newPath": 5}]).code == "invalid-input"
    assert rejected(k, "scene.relink", "veranza", [{"id": missing[0]["id"], "newPath": None}]).code == "invalid-input"
    assert rejected(k, "scene.relink", "veranza", ["dep-vz-02"]).code == "invalid-input"
    assert rejected(k, "scene.relink", "veranza", [{"id": "dep-none", "newPath": "x"}]).code == "not-found"
    outcome = call(k, "scene.relink", "veranza", items)
    change = call(k, "changes.get", outcome["changeId"])
    assert change["title"] == "Relink 2 files"
    assert change["group"] == {"name": "2 files", "objectIds": ["dep-vz-02", "dep-vz-03"]}
    assert [i["before"] for i in change["items"]] == [d["path"] for d in missing]
    apply_by_hand(k, outcome["changeId"])
    assert [d["state"] for d in call(k, "scene.dependencies", "veranza") if d["id"] in ("dep-vz-02", "dep-vz-03")] == ["found", "found"]
    # The pre-render check reads the relinked files as found.
    pre = call(k, "scene.runCheck", "veranza", "pre-render")
    assert all(f["group"] != "missing-files" for f in pre["findings"])


def test_the_output_folder_fix_is_a_render_settings_change_and_then_the_check_passes(k: GuardKernel) -> None:
    check = call(k, "scene.runCheck", "veranza", "pre-render")
    problem = next(f for f in check["findings"] if f["severity"] == "problem")
    outcome = call(k, "scene.fix", problem["id"])
    change = call(k, "changes.get", outcome["changeId"])
    assert (change["kind"], change["role"], change["title"]) == ("render-settings", "rendering", "Point the render output at the v14 folder")
    assert change["items"][0]["property"] == "Output folder"
    assert next(c for c in call(k, "scene.checks", "veranza") if c["kind"] == "pre-render")["passes"] is False
    apply_by_hand(k, outcome["changeId"])
    assert scene(k).render_settings()["values"]["Output folder"] == f"{VZ}\\Renders\\v14"
    assert next(c for c in call(k, "scene.checks", "veranza") if c["kind"] == "pre-render")["passes"] is True
    again = call(k, "scene.runCheck", "veranza", "pre-render")
    assert not any(f["severity"] == "problem" for f in again["findings"])
    assert again["passes"] is True


def test_a_waiting_fix_is_carried_to_the_next_run_of_the_same_check(k: GuardKernel) -> None:
    check = call(k, "scene.runCheck", "veranza", "pre-render")
    problem = next(f for f in check["findings"] if f["severity"] == "problem")
    outcome = call(k, "scene.fix", problem["id"])
    again = call(k, "scene.runCheck", "veranza", "pre-render")
    carried = next(f for f in again["findings"] if f["severity"] == "problem")
    assert (carried["state"], carried["changeId"]) == ("fix-waiting", outcome["changeId"])


def test_the_fix_on_the_locked_core_is_refused_by_the_locked_set(k: GuardKernel) -> None:
    core = finding(k, "health", lambda f: "Tower_Core_Shell" in f["objectNames"])
    assert core["fix"]["extensionName"] == "MaxOptimizer"
    changes = call(k, "changes.list", "veranza")
    outcome = call(k, "scene.fix", core["id"])
    assert outcome["status"] == "refused"
    assert outcome["refusal"]["code"] == "locked-set"
    assert finding(k, "health", lambda f: f["id"] == core["id"])["state"] == "open"
    assert call(k, "changes.list", "veranza") == changes


def test_a_finding_with_no_fix_and_an_unknown_finding(k: GuardKernel) -> None:
    memory = finding(k, "health", lambda f: f["group"] == "memory")
    assert rejected(k, "scene.fix", memory["id"]).code == "invalid-state"
    assert rejected(k, "scene.fix", "nope").code == "not-found"
    assert rejected(k, "scene.ignore", "nope", "x").code == "not-found"


def test_ignoring_needs_a_note_as_text_and_then_the_check_passes(k: GuardKernel) -> None:
    check = call(k, "scene.runCheck", "veranza", "pre-render")
    problem = next(f for f in check["findings"] if f["severity"] == "problem")
    assert rejected(k, "scene.ignore", problem["id"], "").code == "invalid-input"
    assert rejected(k, "scene.ignore", problem["id"], "   ").code == "invalid-input"
    assert rejected(k, "scene.ignore", problem["id"], None).code == "invalid-input"
    assert rejected(k, "scene.ignore", problem["id"], 5).code == "invalid-input"
    ignored = call(k, "scene.ignore", problem["id"], "  The v13 folder is being cleared tonight. ")
    assert (ignored["state"], ignored["ignoredNote"]) == ("ignored", "The v13 folder is being cleared tonight.")
    assert next(c for c in call(k, "scene.checks", "veranza") if c["kind"] == "pre-render")["passes"] is True
    assert rejected(k, "scene.ignore", problem["id"], "again").code == "invalid-state"
    # The next run of the same check keeps the note.
    again = call(k, "scene.runCheck", "veranza", "pre-render")
    assert next(f for f in again["findings"] if f["severity"] == "problem")["state"] == "ignored"


def test_an_archived_project_takes_no_check_fix_or_note(k: GuardKernel) -> None:
    k.project("veranza")["archived"] = True
    assert rejected(k, "scene.runCheck", "veranza", "health").code == "project-archived"
    assert rejected(k, "scene.fix", "chk-0001-f01").code == "project-archived"
    assert rejected(k, "scene.ignore", "chk-0001-f01", "Not needed").code == "project-archived"
    assert rejected(k, "scene.relink", "veranza", [{"id": "dep-vz-02", "newPath": "x"}]).code == "project-archived"
    assert rejected(k, "scene.setDrawingDifferenceState", "dd-vz-201d-1", "noted").code == "project-archived"
    assert len(call(k, "scene.checks", "veranza")) == 1


# ---------------------------------------------------------------- dependencies and drawings
def test_veranza_depends_on_fourteen_files_and_cedar_on_none(k: GuardKernel) -> None:
    deps = call(k, "scene.dependencies", "veranza")
    assert len(deps) == 14
    assert [d["id"] for d in deps if d["state"] == "missing"] == ["dep-vz-02", "dep-vz-03"]
    assert [d["id"] for d in deps if d["state"] == "drive-offline"] == ["dep-vz-08"]
    assert all("material" not in d for d in deps)
    assert call(k, "scene.dependencies", "cedar") == []


def test_drawing_differences_read_their_lock_marks_from_the_scene(k: GuardKernel) -> None:
    drawings = call(k, "scene.drawings", "veranza")
    assert [d["fileName"] for d in drawings] == ["A-201_Rev_D.dwg", "A-105_Rev_C.dwg"]
    rev_d = drawings[0]
    assert [x["locked"] for x in rev_d["differences"]] == [True, False, True, False]
    # Unlocking the podium wall shows at once on the drawing.
    del k.state["lockedObjects"]["veranza"]["obj-vz-0007"]
    assert call(k, "scene.drawings", "veranza")[0]["differences"][0]["locked"] is False
    changes = call(k, "changes.list", "veranza")
    after = call(k, "scene.setDrawingDifferenceState", "dd-vz-201d-2", "noted")
    assert [x["state"] for x in after["differences"]] == ["open", "noted", "open", "open"]
    assert call(k, "changes.list", "veranza") == changes
    assert rejected(k, "scene.setDrawingDifferenceState", "nope", "noted").code == "not-found"
    assert rejected(k, "scene.setDrawingDifferenceState", "dd-vz-201d-2", "done").code == "invalid-input"
    cedar = call(k, "scene.drawings", "cedar")
    assert [(d["state"], d["differences"]) for d in cedar] == [("waits-for-probe", [])]
    assert rejected(k, "scene.drawings", "nowhere").code == "not-found"


# ---------------------------------------------------------------- with no Max link at all
def test_with_no_max_link_a_check_reads_the_records_only(world: GuardKernel) -> None:
    assert len(call(world, "scene.dependencies", "veranza")) == 14
    pre = call(world, "scene.runCheck", "veranza", "pre-render")
    assert [f["group"] for f in pre["findings"]] == ["missing-files", "memory"]


def test_join_names_and_render_size() -> None:
    assert scene_health.join_names([]) == ""
    assert scene_health.join_names(["a"]) == "a"
    assert scene_health.join_names(["a", "b", "c"]) == "a, b and c"
    assert scene_health.render_size("alder") == "4096 × 2304"
    assert scene_health.render_size("cedar") == "5120 × 2880"
