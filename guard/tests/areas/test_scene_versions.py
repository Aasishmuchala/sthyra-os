"""Scene versions (areas/scene_versions.py) on a world wired to the stand-in for 3ds Max: numbered versions saved in
3ds Max with the whole scene kept beside them, comparing versions, Set Aside, and the Attached Scene following a save
the AI side asked for."""

from __future__ import annotations

from typing import Any

import pytest

from sthyra_guard.clock import FixedClock, iso_from_ms, ms_from_iso
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"
SCENES = "P:\\Projects\\2026\\Trifecta Veranza\\Scenes"


class StepClock:
    """A clock the test moves on by hand, so a save and a decision are not at the same instant."""

    def __init__(self, iso: str) -> None:
        self.at_ms = ms_from_iso(iso)

    def now_ms(self) -> int:
        return self.at_ms

    def step(self) -> None:
        self.at_ms += 60_000

    def describe(self) -> dict[str, object]:
        return {"fixedAt": iso_from_ms(self.at_ms), "offsetMs": 0}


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


def standin(k: GuardKernel) -> Any:
    return k.max_link.standin  # type: ignore[union-attr]


def scene(k: GuardKernel, window: str = "mw-01") -> Any:
    return standin(k).scene(window)


def in_max(k: GuardKernel, action: str, values: dict[str, Any]) -> Any:
    """A write in 3ds Max, as a person or an applied Change makes it."""
    with k.lock:
        result = k.max_link.call("mw-01", action, values, undo_label="Sthyra: test")  # type: ignore[union-attr]
    assert result["ok"], result
    return result["value"]


def applied_by_hand(k: GuardKernel, change_id: str, state: str = "kept") -> None:
    """chg-0147 applied in 3ds Max and decided, as core/apply.py (T18, not part of these tests) leaves it."""
    change = k.change(change_id)
    in_max(k, "material.assign", {"ids": [i["objectId"] for i in change["items"]], "material": change["items"][0]["after"]})
    change["state"] = state
    change["decidedAt"] = k.now()


def version_file(k: GuardKernel, project_id: str, version_id: str) -> Any:
    return k.stores.project(project_id).read_version(version_id)


# ---------------------------------------------------------------- versions
def test_veranza_has_five_versions_newest_first_one_attached(k: GuardKernel) -> None:
    versions = call(k, "scene.versions", "veranza")
    assert [v["version"] for v in versions] == [14, 13, 12, 11, 10]
    assert [v["fileName"] for v in versions if v["isAttached"]] == ["Veranza_Tower_A_v14.max"]
    assert all("path" not in v for v in versions)
    assert len(call(k, "scene.versions", "alder")) == 3
    assert [v["isAttached"] for v in call(k, "scene.versions", "cedar")] == [False]
    assert rejected(k, "scene.versions", "nowhere").code == "not-found"


def test_the_worlds_versions_get_their_files_when_the_world_is_written(k: GuardKernel) -> None:
    v13 = version_file(k, "veranza", "ver-veranza-13")
    assert (v13["previous"], v13["objects"]) == ("ver-veranza-12", None)
    assert [r["objectName"] for r in v13["changeRows"]] == ["Site_Hoarding_North", "Site_Hoarding_East", "Planter_Podium_03"]
    assert version_file(k, "veranza", "ver-veranza-10")["previous"] is None
    assert version_file(k, "birchfield", "ver-birchfield-22")["changeRows"] == []
    assert version_file(k, "cedar", "ver-cedar-2")["fileName"] == "Cedar_Row_Massing_v02.max"


# ---------------------------------------------------------------- saving
def test_saving_a_version_saves_the_scene_in_3ds_max_and_makes_it_the_attached_scene(k: GuardKernel) -> None:
    before = next(v for v in call(k, "scene.versions", "veranza") if v["version"] == 14)
    requests = len(call(k, "history.list", "veranza", {"kinds": ["request"]}))
    saved = call(k, "scene.saveAsVersion", "veranza", "  before the canopy change ")
    assert {name: saved[name] for name in ("id", "version", "fileName", "note", "isAttached", "savedBy")} == {
        "id": "ver-veranza-15",
        "version": 15,
        "fileName": "Veranza_Tower_A_v15.max",
        "note": "before the canopy change",
        "isAttached": True,
        "savedBy": "Meera",
    }
    # 3ds Max now has the new file open, saved beside the one it had.
    summary = scene(k).summary()
    assert summary["fileName"] == "Veranza_Tower_A_v15.max"
    assert summary["path"].endswith("/Veranza_Tower_A_v15.max")
    assert (k.config.stand_in_dir / "max" / "scenes" / "Veranza_Tower_A_v15.max").is_file()
    # The whole scene is kept with the version: every object, with its fingerprint.
    record = version_file(k, "veranza", "ver-veranza-15")
    assert (record["previous"], record["changeRows"]) == ("ver-veranza-14", [])
    assert len(record["objects"]) == 4812
    podium = record["objects"]["obj-vz-0007"]
    assert (podium["name"], podium["layer"], podium["locked"]) == ("Podium_Wall_East", "ARCH_Podium", True)
    assert len(podium["fingerprint"]) == 64
    # The Attached Scene's file, everywhere the Guard keeps it.
    path = f"{SCENES}\\Veranza_Tower_A_v15.max"
    assert call(k, "projects.get", "veranza")["attachedScene"]["path"] == path
    assert call(k, "max.status", "veranza")["attachedScene"]["fileName"] == "Veranza_Tower_A_v15.max"
    assert next(w for w in k.state["maxWindows"] if w["id"] == "mw-01")["path"] == path
    attached = [e for e in call(k, "explorer.list", "veranza") if e["isAttached"]]
    assert [(e["name"], e["note"]) for e in attached] == [("Veranza_Tower_A_v15.max", "before the canopy change")]
    # v14 is untouched, and the Changes still in play follow the scene.
    v14 = next(v for v in call(k, "scene.versions", "veranza") if v["version"] == 14)
    assert {**v14, "isAttached": True} == before
    assert k.change("chg-0147")["sceneFileName"] == "Veranza_Tower_A_v15.max"
    entries = call(k, "history.list", "veranza", {"kinds": ["request"]})
    assert len(entries) == requests + 1
    assert entries[0]["summary"] == (
        "Saved Veranza_Tower_A_v14.max as a new version, Veranza_Tower_A_v15.max: before the canopy change. Nothing was saved over."
    )
    assert entries[0]["level"] == "add"


def test_saving_twice_never_reuses_a_file_name(k: GuardKernel) -> None:
    a = call(k, "scene.saveAsVersion", "veranza")
    b = call(k, "scene.saveAsVersion", "veranza")
    assert [a["fileName"], b["fileName"]] == ["Veranza_Tower_A_v15.max", "Veranza_Tower_A_v16.max"]
    assert a["note"] == ""
    assert len([e for e in call(k, "explorer.list", "veranza") if e["name"].startswith("Veranza_Tower_A_v1")]) == 4


def test_a_name_already_on_the_disk_beside_the_scene_is_skipped(k: GuardKernel) -> None:
    (k.config.stand_in_dir / "max" / "scenes" / "Veranza_Tower_A_v15.max").write_text("{}", encoding="utf-8")
    assert call(k, "scene.saveAsVersion", "veranza")["fileName"] == "Veranza_Tower_A_v16.max"


def test_saving_is_refused_where_the_sample_refuses_it(k: GuardKernel) -> None:
    busy = rejected(k, "scene.saveAsVersion", "alder", "x")
    assert (busy.code, busy.details) == ("max-unavailable", {"refusalCode": "max-busy"})
    assert len(call(k, "scene.versions", "alder")) == 3
    assert rejected(k, "scene.saveAsVersion", "cedar").code == "invalid-state"
    assert rejected(k, "scene.saveAsVersion", "veranza", 5).code == "invalid-input"
    k.change("chg-0147")["state"] = "applying"
    assert rejected(k, "scene.saveAsVersion", "veranza").code == "invalid-state"
    k.change("chg-0147")["state"] = "awaiting-approval"
    k.project("veranza")["archived"] = True
    assert rejected(k, "scene.saveAsVersion", "veranza").code == "project-archived"
    assert len(call(k, "scene.versions", "veranza")) == 5


def test_a_save_3ds_max_refuses_records_nothing(k: GuardKernel) -> None:
    counters = dict(k.state["counters"])
    standin(k).fail_next("scene.save-as-version")
    error = rejected(k, "scene.saveAsVersion", "veranza", "x")
    assert error.code == "invalid-state"
    assert len(call(k, "scene.versions", "veranza")) == 5
    assert call(k, "projects.get", "veranza")["attachedScene"]["fileName"] == "Veranza_Tower_A_v14.max"
    assert scene(k).summary()["fileName"] == "Veranza_Tower_A_v14.max"
    assert version_file(k, "veranza", "ver-veranza-15") is None
    assert k.state["counters"] == counters


# ---------------------------------------------------------------- comparing
def test_comparing_seeded_versions_chains_the_neighbouring_rows(k: GuardKernel) -> None:
    a = call(k, "scene.compare", "veranza", "ver-veranza-12", "ver-veranza-13")
    b = call(k, "scene.compare", "veranza", "ver-veranza-13", "ver-veranza-14")
    both = call(k, "scene.compare", "veranza", "ver-veranza-12", "ver-veranza-14")
    assert both["rows"] == a["rows"] + b["rows"]
    assert (both["from"], both["to"], both["computedAt"]) == ("ver-veranza-12", "ver-veranza-14", NOW)
    assert call(k, "scene.compare", "veranza", "ver-veranza-14", "ver-veranza-12")["rows"] == both["rows"]
    assert call(k, "scene.compare", "birchfield", "ver-birchfield-21", "ver-birchfield-22")["rows"] == []


def test_comparing_a_version_with_itself_or_another_projects(k: GuardKernel) -> None:
    assert rejected(k, "scene.compare", "veranza", "ver-veranza-14", "ver-veranza-14").code == "invalid-input"
    assert rejected(k, "scene.compare", "veranza", "ver-veranza-14", "ver-none").code == "not-found"
    assert rejected(k, "scene.compare", "veranza", "ver-veranza-14", "ver-alder-7").code == "not-found"


def test_a_saved_version_lists_the_changes_applied_since_the_one_before(k: GuardKernel) -> None:
    applied_by_hand(k, "chg-0147")
    saved = call(k, "scene.saveAsVersion", "veranza")
    comparison = call(k, "scene.compare", "veranza", "ver-veranza-14", saved["id"])
    assert [(r["kind"], r["objectName"], r["detail"], r["changeId"]) for r in comparison["rows"]] == [
        ("material", "Facade_Cladding_West_T1", "Terracotta_Ribbed_Red to Travertine_Veranza_01", "chg-0147"),
        ("material", "Facade_Cladding_West_T2", "Terracotta_Ribbed_Red to Travertine_Veranza_01", "chg-0147"),
        ("material", "Facade_Cladding_West_Return", "Terracotta_Ribbed_Dark to Travertine_Veranza_01", "chg-0147"),
    ]
    assert k.state["areas"]["sceneVersions"]["pairs"][f"ver-veranza-14>{saved['id']}"] == comparison["rows"]


def test_two_saved_versions_are_compared_from_their_files(config: GuardConfig) -> None:
    clock = StepClock(NOW)
    k = create_world(config, clock=clock, options={"now": NOW})
    v15 = call(k, "scene.saveAsVersion", "veranza")
    clock.step()
    # Between the two saves: a Change applied, and what people did by hand in 3ds Max.
    applied_by_hand(k, "chg-0147", "awaiting-verdict")
    crane = next(o for o in k.objects("veranza") if o["name"] == "Site_Crane_Temp")
    in_max(k, "object.transform", {"ids": [crane["id"]], "position": [100, 0, 0]})
    in_max(k, "property.set", {"ids": ["obj-vz-6001"], "property": "Intensity", "value": "1.4"})
    in_max(k, "object.set-aside", {"ids": ["obj-vz-g0649"]})
    in_max(k, "object.create", {"name": "Bench_01", "shape": "Box", "position": [0, 0, 0], "size": [200, 50, 45], "layer": "SITE_Hard"})
    del scene(k)._objects["obj-vz-g0650"]
    clock.step()
    v16 = call(k, "scene.saveAsVersion", "veranza")
    clock.step()
    rows = call(k, "scene.compare", "veranza", v15["id"], v16["id"])["rows"]
    seen = [(r["kind"], r["objectName"], r["detail"], r["changeId"]) for r in rows]
    # The Change's rows first, and nothing it explains twice.
    assert seen[:3] == [
        ("material", "Facade_Cladding_West_T1", "Terracotta_Ribbed_Red to Travertine_Veranza_01", "chg-0147"),
        ("material", "Facade_Cladding_West_T2", "Terracotta_Ribbed_Red to Travertine_Veranza_01", "chg-0147"),
        ("material", "Facade_Cladding_West_Return", "Terracotta_Ribbed_Dark to Travertine_Veranza_01", "chg-0147"),
    ]
    rest = sorted(seen[3:])
    assert rest == sorted(
        [
            ("moved", "Site_Crane_Temp", f"Position {crane['props']['Position']} to 100, 0, 0", None),
            ("light", "Sun_Main", "Intensity 0.9 to 1.4", None),
            ("set-aside", "Site_Barrier_01", "From SITE_Temporary to the Sthyra set-aside layer", None),
            ("added", "Bench_01", "New on SITE_Hard", None),
            ("removed", "Site_Barrier_02", "Was on SITE_Temporary", None),
        ]
    )
    # A locked object that moves reads as locked.
    in_max(k, "object.transform", {"ids": ["obj-vz-0007"], "position": [1, 2, 3]})
    v17 = call(k, "scene.saveAsVersion", "veranza")
    moved = call(k, "scene.compare", "veranza", v16["id"], v17["id"])["rows"]
    assert [(r["kind"], r["objectName"], r["locked"]) for r in moved] == [("moved", "Podium_Wall_East", True)]
    # Over several versions, the rows of each neighbouring pair.
    whole = call(k, "scene.compare", "veranza", v15["id"], v17["id"])["rows"]
    assert whole == rows + moved


# ---------------------------------------------------------------- Set Aside
def test_set_aside_lists_the_two_hoarding_objects_from_chg_0130(k: GuardKernel) -> None:
    objects = call(k, "scene.setAside", "veranza")
    assert sorted(o["name"] for o in objects) == ["Site_Hoarding_East", "Site_Hoarding_North"]
    assert all(o["changeId"] == "chg-0130" and o["originalLayer"] == "SITE_Temporary" and o["by"] == "Meera" for o in objects)
    assert call(k, "scene.setAside", "cedar") == []
    # Back on its layer in 3ds Max, an object is no longer listed.
    in_max(k, "object.return", {"layers": {"obj-vz-5131": "SITE_Temporary"}})
    assert [o["name"] for o in call(k, "scene.setAside", "veranza")] == ["Site_Hoarding_East"]


# ---------------------------------------------------------------- a save the AI side asked for
def test_the_attached_scene_follows_a_save_as_the_ai_side_asked_for(k: GuardKernel) -> None:
    out = call(
        k,
        "tools.submit",
        {"projectId": "veranza", "role": "technical", "requestKind": "typed-action", "action": "scene.save-as-version", "values": {"name": "Veranza_Tower_A_check"}},
    )
    assert out["status"] == "done"
    assert scene(k).summary()["fileName"] == "Veranza_Tower_A_check.max"
    attached = call(k, "projects.get", "veranza")["attachedScene"]
    assert (attached["fileName"], attached["path"]) == ("Veranza_Tower_A_check.max", f"{SCENES}\\Veranza_Tower_A_check.max")
    assert next(w for w in k.state["maxWindows"] if w["id"] == "mw-01")["fileName"] == "Veranza_Tower_A_check.max"
    assert [e["name"] for e in call(k, "explorer.list", "veranza") if e["isAttached"]] == ["Veranza_Tower_A_check.max"]
    assert k.change("chg-0147")["sceneFileName"] == "Veranza_Tower_A_check.max"
    assert all(p["sceneFileName"] != "Veranza_Tower_A_v14.max" for p in k.state["recoveryPoints"] if p["projectId"] == "veranza")
    # It is not a numbered version: none of them is attached now.
    assert not any(v["isAttached"] for v in call(k, "scene.versions", "veranza"))


def test_the_guards_own_save_is_followed_once(k: GuardKernel) -> None:
    before = len(k.state["explorer"])
    call(k, "scene.saveAsVersion", "veranza")
    assert len(k.state["explorer"]) == before + 1


def test_a_save_in_a_window_no_project_has_attached_changes_no_project(k: GuardKernel) -> None:
    projects = [dict(p.get("attachedScene") or {}) for p in k.state["projects"]]
    with k.lock:
        result = k.max_link.call("mw-02", "scene.save-as-version", {"path": str(k.config.stand_in_dir / "Other.max")}, undo_label="x")  # type: ignore[union-attr]
    assert result["ok"]
    assert [dict(p.get("attachedScene") or {}) for p in k.state["projects"]] == projects


def test_a_save_told_outside_any_method_is_written_to_disk(config: GuardConfig) -> None:
    config = GuardConfig(data_dir=config.data_dir, mode="stand-in", contract_dir=config.contract_dir)
    k = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})
    target = config.stand_in_dir / "max" / "scenes" / "Veranza_By_Hand.max"
    # A person saves under another name in 3ds Max itself: no Guard method is running.
    with standin(k)._get("mw-01").lock:
        scene(k).save_as(str(target))
    again = load_guard(config, clock=FixedClock.at(NOW))
    assert again.project("veranza")["attachedScene"]["fileName"] == "Veranza_By_Hand.max"
