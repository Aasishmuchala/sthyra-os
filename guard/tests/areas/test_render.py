"""The render area (areas/render.py) on a world wired to the stand-in for 3ds Max: the plan against the Pool, the
pre-render check before a send, the frozen copy and new folders on disk, the render manager and Vantage adapters, the
job sheet, outputs and settings advice; and the carrier's answers while its outside parts are not connected."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard import registry
from sthyra_guard.adapters import render_manager as manager_module
from sthyra_guard.adapters import vantage as vantage_module
from sthyra_guard.adapters.render_manager import PulzeRenderManager
from sthyra_guard.adapters.vantage import WorkstationVantage
from sthyra_guard.areas import render as render_area
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin.render_manager import StandInRenderManager, StandInVantage
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"
THREE = {"cameras": ["C01", "C02", "C03"], "resolution": "5120 × 2880", "when": "tonight"}


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    """A Guard on the sample world, its scenes in the stand-in for 3ds Max."""
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def pre_render(passes: bool | None) -> Callable[..., Any]:
    """`scene.checks` as the scene health area answers it: a pre-render check of the Attached Scene, or none."""

    def checks(k: GuardKernel, project_id: Any) -> Any:
        project = k.project(project_id)
        scene = project.get("attachedScene")
        if passes is None or not scene:
            return []
        findings = [] if passes else [{"id": "f1", "severity": "problem", "state": "open"}]
        return [{"id": "chk-t", "projectId": project_id, "sceneFileName": scene["fileName"], "kind": "pre-render", "ranAt": NOW, "findings": findings, "memoryEstimateGb": None, "passes": passes}]

    return checks


@pytest.fixture
def passing() -> Iterator[None]:
    with registry.overriding("scene.checks", pre_render(True)):
        yield


def as_carrier(k: GuardKernel) -> GuardKernel:
    """The same Guard as if it ran with the carrier: the stand-in's adapters are not chosen and no Role work runs."""
    k.config.mode = "carrier"
    for key in (manager_module.RUNTIME_KEY, vantage_module.RUNTIME_KEY):
        k.runtime.pop(key, None)
    return k


# ---------------------------------------------------------------- the plan
def test_cameras_of_a_project_in_camera_order(k: GuardKernel) -> None:
    assert call(k, "render.cameras", "veranza") == [f"C{n:02d}" for n in range(1, 11)]
    assert call(k, "render.cameras", "cedar") == []
    assert refused(k, "render.cameras", "nowhere").code == "not-found"


def test_plan_covers_the_whole_pool_with_reasons(k: GuardKernel) -> None:
    with registry.overriding("scene.checks", pre_render(None)):
        plan = call(k, "render.plan", "veranza", THREE)
    ids = sorted([w["workstationId"] for w in plan["eligible"]] + [w["workstationId"] for w in plan["notEligible"]])
    assert ids == sorted(w["id"] for w in call(k, "render.pool"))
    reasons = {w["workstationId"]: w["reason"] for w in plan["notEligible"]}
    assert reasons["ws-01"] == "Taken back by Meera. Meera is working on Trifecta Veranza."
    assert reasons["ws-05"] == "Offline. Switched off for a driver update."
    assert reasons["ws-02"] == "Rendering camera C03: 68 GB free, this render needs 110 GB."
    assert "ws-06" in [w["workstationId"] for w in plan["eligible"]]
    assert plan["memoryNeedGb"] == 110
    assert plan["preRender"] == {"ranAt": None, "passes": False, "openProblems": 0}
    assert plan["frozenCopy"] == "P:\\Projects\\2026\\Trifecta Veranza\\Renders\\_frozen\\Veranza_Tower_A_v14_frozen_0446.max"
    assert plan["outputFolders"] == [f"P:\\Projects\\2026\\Trifecta Veranza\\Renders\\job-{n:04d}\\" for n in (446, 447, 448)]
    assert plan["licences"] == {"needed": 3, "note": "Render licence counting waits for Chaos's written answer."}
    assert sorted(w["workstationId"] for w in plan["eligible"]) == ["ws-03", "ws-04", "ws-06"]
    assert plan["estimate"] == {"hours": 8, "perImageCents": 0}


def test_plan_refuses_what_cannot_render(k: GuardKernel, passing: None) -> None:
    small = call(k, "render.plan", "veranza", {**THREE, "cameras": ["C07"]})
    large = call(k, "render.plan", "veranza", {**THREE, "cameras": ["C07"], "resolution": "6000 × 3375"})
    assert large["memoryNeedGb"] > small["memoryNeedGb"]
    cases = [
        ({**THREE, "cameras": []}, "invalid-input", "Tick at least one camera."),
        ({**THREE, "cameras": ["C99"]}, "invalid-input", "C99 is not a camera in Veranza_Tower_A_v14.max."),
        ({**THREE, "resolution": "big"}, "invalid-input", "Choose a resolution."),
        ({**THREE, "when": "later"}, "invalid-input", "Choose Now or Tonight."),
    ]
    for given, code, message in cases:
        error = refused(k, "render.plan", "veranza", given)
        assert (error.code, error.message) == (code, message)
    error = refused(k, "render.plan", "cedar", THREE)
    assert (error.code, error.message) == ("invalid-state", "Cedar Row has no Attached Scene. Attach the scene to render first, then send its cameras.")


# ---------------------------------------------------------------- sending
def test_submit_needs_a_passing_pre_render_check(k: GuardKernel) -> None:
    before = call(k, "render.jobs", "veranza")
    with registry.overriding("scene.checks", pre_render(None)):
        error = refused(k, "render.submit", "veranza", THREE)
    assert error.code == "pre-render-check-needed"
    assert error.message == "Run the pre-render check of Veranza_Tower_A_v14.max first. A render is sent only once it passes."
    with registry.overriding("scene.checks", pre_render(False)):
        error = refused(k, "render.submit", "veranza", THREE)
        assert call(k, "render.plan", "veranza", THREE)["preRender"]["openProblems"] == 1
    assert error.message == "The pre-render check of Veranza_Tower_A_v14.max has not passed: settle its open problem first."
    assert call(k, "render.jobs", "veranza") == before
    assert not (k.stores.folder_of("veranza") / "Renders").exists()


def test_submit_freezes_the_scene_and_gives_each_job_a_new_folder(k: GuardKernel, passing: None) -> None:
    plan = call(k, "render.plan", "veranza", THREE)
    history_before = len(call(k, "history.list", "veranza"))
    jobs = call(k, "render.submit", "veranza", THREE)
    assert [j["id"] for j in jobs] == ["job-0446", "job-0447", "job-0448"]
    assert [j["camera"] for j in jobs] == ["C01", "C02", "C03"]
    assert all(j["state"] == "queued" and j["memoryNeedGb"] in (96, 110) for j in jobs)

    real = k.stores.folder_of("veranza") / "Renders"
    frozen = real / "_frozen" / "Veranza_Tower_A_v14_frozen_0446.max"
    assert frozen.is_file() and frozen.stat().st_size > 0
    assert all((real / j["id"]).is_dir() for j in jobs)
    manager = manager_module.render_manager_for(k)
    assert isinstance(manager, StandInRenderManager)
    assert [(o.job_id, o.scene_file, o.output_folder, o.when) for o in manager.taken] == [(j["id"], frozen, real / j["id"], "tonight") for j in jobs]

    details = [call(k, "render.job", j["id"]) for j in jobs]
    assert [d["folder"] for d in details] == plan["outputFolders"]
    assert {d["frozenCopy"] for d in details} == {plan["frozenCopy"]}
    history = call(k, "history.list", "veranza")
    assert len(history) == history_before + 1
    assert history[0]["summary"] == (
        "Meera sent 3 cameras to render tonight (C01, C02, C03, 5120 × 2880), from a frozen copy of Veranza_Tower_A_v14.max, each into a new folder."
    )
    # A second send takes new numbers, a new frozen copy and new folders.
    second = call(k, "render.submit", "veranza", {**THREE, "cameras": ["C05"], "when": "now"})
    assert second[0]["id"] == "job-0449"
    assert (real / "_frozen" / "Veranza_Tower_A_v14_frozen_0449.max").is_file()
    assert call(k, "history.list", "veranza")[0]["summary"].startswith("Meera sent one camera to render now (C05,")


def test_submit_is_on_disk_after_a_restart(k: GuardKernel, passing: None) -> None:
    jobs = call(k, "render.submit", "veranza", THREE)
    k.persist()
    again = load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert [j["id"] for j in call(again, "render.jobs", "veranza")][-3:] == [j["id"] for j in jobs]
    assert call(again, "render.plan", "veranza", THREE)["outputFolders"][0].endswith("job-0449\\")


def test_submit_refuses_without_enough_memory_or_with_3ds_max_busy(k: GuardKernel, passing: None) -> None:
    huge = {"cameras": ["C07"], "resolution": "15360 × 8640", "when": "now"}
    assert call(k, "render.plan", "veranza", huge)["eligible"] == []
    error = refused(k, "render.submit", "veranza", huge)
    assert (error.code, error.message) == (
        "no-machine-with-enough-memory",
        "No workstation in the Pool has 480 GB free for this render. Choose a smaller size, or wait for a workstation.",
    )
    before = call(k, "render.jobs", "alder")
    error = refused(k, "render.submit", "alder", {"cameras": ["C01"], "resolution": "4096 × 2304", "when": "now"})
    assert error.code == "max-unavailable"
    assert error.details == {"refusalCode": "max-busy"}
    assert call(k, "render.jobs", "alder") == before
    assert not (k.stores.folder_of("alder") / "Renders").exists()


def test_a_frozen_copy_that_cannot_be_saved_sends_nothing(k: GuardKernel, passing: None) -> None:
    class Failing:
        def __init__(self, link: Any) -> None:
            self.link = link

        def call(self, instance_id: str, action: str, values: dict[str, Any], **kw: Any) -> Any:
            if action == "scene.save-copy":
                return {"ok": False, "value": None, "error": {"code": "failed", "message": "Disk full."}, "undo": "none"}
            return self.link.call(instance_id, action, values, **kw)

        def __getattr__(self, name: str) -> Any:
            return getattr(self.link, name)

    k.max_link = Failing(k.max_link)  # type: ignore[assignment]
    before = call(k, "render.jobs", "veranza")
    error = refused(k, "render.submit", "veranza", THREE)
    assert (error.code, error.message) == ("invalid-state", "The frozen copy of Veranza_Tower_A_v14.max could not be saved, so nothing was sent to render.")
    assert call(k, "render.jobs", "veranza") == before
    assert manager_module.render_manager_for(k).taken == []  # type: ignore[attr-defined]


def test_the_stand_in_manager_takes_no_order_without_its_files(k: GuardKernel, tmp_path: Path) -> None:
    manager = StandInRenderManager(k)
    order = manager_module.RenderOrder("job-1", "veranza", "C01", "5120 × 2880", "now", tmp_path / "none.max", tmp_path, 96)
    with pytest.raises(GuardError):
        manager.send([order])
    assert manager.taken == []


# ---------------------------------------------------------------- the carrier, not connected yet
def test_with_the_carrier_the_pool_is_not_connected_and_nothing_is_sent(k: GuardKernel, passing: None) -> None:
    as_carrier(k)
    assert isinstance(manager_module.render_manager_for(k), PulzeRenderManager)
    before = call(k, "render.jobs", "veranza")
    for name in ("render.plan", "render.submit"):
        error = refused(k, name, "veranza", THREE)
        assert (error.code, error.message) == ("invalid-state", manager_module.POOL_NOT_CONNECTED)
    assert call(k, "render.jobs", "veranza") == before
    assert not (k.stores.folder_of("veranza") / "Renders").exists()
    # The job sheet reads what the Guard knows: no attempts or messages from a manager that is not connected.
    job = call(k, "render.job", "job-0439")
    assert [line["workstation"] for line in job["attemptLines"]] == ["Not recorded", "WS-04"]
    assert job["messages"] == ([f"error: {job['failure']}"] if job["failure"] else [])
    with pytest.raises(GuardError):
        PulzeRenderManager().send([])


def test_with_the_carrier_settings_advice_is_the_conversations(k: GuardKernel) -> None:
    as_carrier(k)
    error = refused(k, "render.adviseSettings", "veranza")
    assert (error.code, error.message) == ("invalid-state", render_area.ADVICE_IN_CONVERSATION)
    assert all(c["id"] != "chg-0148" for c in k.state["changes"])


def test_with_the_carrier_vantage_cannot_be_started_yet(k: GuardKernel) -> None:
    as_carrier(k)
    assert isinstance(vantage_module.vantage_for(k), WorkstationVantage)
    view = call(k, "render.vantage", "veranza")
    assert (view["installed"], view["version"], view["liveLink"]) == (False, None, "not-started")
    error = refused(k, "render.openVantage", "veranza")
    assert (error.code, error.message) == ("invalid-state", vantage_module.NOT_CONNECTED)
    assert call(k, "render.vantage", "veranza")["liveLink"] == "not-started"


# ---------------------------------------------------------------- the job sheet and outputs
def test_job_sheet_of_the_seeded_failed_job(k: GuardKernel) -> None:
    job = call(k, "render.job", "job-0439")
    assert job["state"] == "failed"
    assert len(job["attemptLines"]) == job["attempts"] == 2
    assert job["attemptLines"][1]["reason"].startswith("Out of memory at 37%")
    assert any("Not enough memory" in m for m in job["messages"])
    assert all(m.startswith("[") and m[3] == ":" and m[6] == "]" for m in job["messages"])
    assert job["folder"] == "P:\\Projects\\2026\\Trifecta Veranza\\Renders\\job-0439\\"
    assert job["frozenCopy"].endswith("Veranza_Tower_A_v14_frozen_0439.max")
    assert refused(k, "render.job", "job-9999").message == "There is no render job job-9999."
    call(k, "render.retry", "job-0439")
    lines = call(k, "render.job", "job-0439")["attemptLines"]
    assert [line["outcome"] for line in lines] == ["failed", "failed", "queued"]
    assert lines[2]["workstation"] == "Not assigned yet"


def test_outputs_by_camera_newest_first(k: GuardKernel) -> None:
    outputs = call(k, "render.outputs", "veranza")
    assert [o["camera"] for o in outputs] == [f"C{n:02d}" for n in range(1, 11)]
    c01 = outputs[0]
    versions = [v["version"] for v in c01["versions"]]
    assert versions == sorted(versions, reverse=True) and len(versions) >= 2
    assert c01["versions"][0]["jobId"] == "job-0436"
    assert all(v["jobId"] is None for v in c01["versions"][1:])
    assert call(k, "render.outputs", "cedar") == []


# ---------------------------------------------------------------- settings advice and Vantage
def test_settings_advice_is_one_waiting_change_from_the_rendering_role(k: GuardKernel) -> None:
    outcome = call(k, "render.adviseSettings", "veranza")
    assert outcome == {"status": "awaiting-decision", "changeId": "chg-0148"}
    change = call(k, "changes.get", "chg-0148")
    assert (change["kind"], change["role"], change["state"]) == ("render-settings", "rendering", "awaiting-approval")
    assert [(i["property"], i["after"]) for i in change["items"]] == [
        ("Light cache subdivisions", "2000"),
        ("Noise threshold", "0.01"),
        ("Dynamic memory limit", "96000 MB"),
    ]
    chat = call(k, "conversation.get", "veranza")
    assert any(b.get("changeId") == "chg-0148" for m in chat["messages"] for b in m["blocks"])
    assert call(k, "render.adviseSettings", "veranza") == outcome
    assert call(k, "render.adviseSettings", "cedar")["status"] == "refused"
    assert call(k, "render.adviseSettings", "alder")["status"] == "refused"


def test_settings_advice_takes_its_before_values_from_3ds_max(k: GuardKernel) -> None:
    live = {"Noise threshold": "0.002"}
    real_call = k.max_link.call  # type: ignore[union-attr]

    def reading(instance_id: str, action: str, values: dict[str, Any], **kw: Any) -> Any:
        if action == "render-settings.read":
            return {"ok": True, "value": {"renderer": "V-Ray 7", "values": live}, "error": None, "undo": "none"}
        return real_call(instance_id, action, values, **kw)

    k.max_link.call = reading  # type: ignore[union-attr,method-assign]
    call(k, "render.adviseSettings", "veranza")
    items = {i["property"]: i["before"] for i in k.change("chg-0148")["items"]}
    assert items == {"Light cache subdivisions": "3000", "Noise threshold": "0.002", "Dynamic memory limit": "0 (no limit)"}


def test_vantage_starts_its_live_link_once(k: GuardKernel) -> None:
    before = call(k, "render.vantage", "veranza")
    assert before == {"installed": True, "version": "3.5", "liveLink": "not-started", "note": "Not started. Vantage shows Veranza_Tower_A_v14.max as it changes, beside 3ds Max."}
    history = len(call(k, "history.list", "veranza"))
    opened = call(k, "render.openVantage", "veranza")
    assert (opened["liveLink"], opened["note"]) == ("started", render_area.VANTAGE_NOTE)
    call(k, "render.openVantage", "veranza")
    assert len(call(k, "history.list", "veranza")) == history + 1
    vantage = vantage_module.vantage_for(k)
    assert isinstance(vantage, StandInVantage) and vantage.started == ["mw-01"]
    assert refused(k, "render.openVantage", "cedar").code == "invalid-state"
    assert refused(k, "render.openVantage", "alder").code == "max-unavailable"
    assert call(k, "render.vantage", "cedar")["note"] == "Cedar Row has no Attached Scene. Attach one to review it live."
