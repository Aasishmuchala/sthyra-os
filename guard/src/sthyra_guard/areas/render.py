"""Render, on member `render`: sending cameras to the Pool, one job's attempts and V-Ray messages, outputs by camera,
the Rendering Role's settings advice and Vantage.

A port of app/src/guard/sample/areas/render.ts (`render.jobs`, `pool`, `retry` and `cancel` are core/studio.py's). The
Guard's rules stay here, in the sample's order and words: a render is sent only once the Attached Scene's latest
pre-render check passes (read through `scene.checks`), only to workstations with enough free memory, from a frozen copy
of the scene, into a new folder per job. Settings advice goes through `k.submit` as a Change.

What real infrastructure changes:
- The Pool, the queue's own attempts and V-Ray's messages are the render manager's (adapters/render_manager.py): the
  world's on the stand-in; with the carrier, not connected until the Pulze RenderFlow trial is done. The jobs, their
  numbers and folders stay the Guard's (`state.renderJobs`), as in the sample.
- Sending saves the frozen copy through 3ds Max (`scene.save-copy`) into the Project's real folder
  (`Renders/_frozen/`) and makes each job's own folder (`Renders/<job>/`) before the manager is asked; the names the
  screens show keep the Project's own folder, as in the sample. So 3ds Max must be free to send a render (refused
  `max-unavailable` otherwise), after the sample's own checks.
- Vantage is reached through adapters/vantage.py; opening it asks it to start the live link for the Project's window.
- Settings advice is the Rendering Role's work: in stand-in and test modes it is the sample's, with the before values
  read from 3ds Max where it holds them; with the carrier `adviseSettings` answers that the conversation does this
  work (a waiting advice Change is still answered).
"""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..adapters.render_manager import RenderOrder, render_manager_for
from ..adapters.vantage import vantage_for
from ..clock import ms_from_iso
from ..core.max_area import call_max, not_free_reason
from ..core.text import js_number_string, js_round, js_string, js_trim
from ..registry import rpc
from ..storage import safe_name

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# Sentence l1: licence counting waits on a vendor.
# [vendor] Chaos licence counting: how many render licences one send takes is counted once Chaos answers in writing.
LICENCE_NOTE = "Render licence counting waits for Chaos's written answer."

# Sentence v1: what the Vantage live link is, and what is unproven.
VANTAGE_NOTE = "Live review only. Whether the live link can be started by script is unproven; the fallback is one click in 3ds Max."

ADVICE_IN_CONVERSATION = "Render settings advice is the Rendering Role's work in the conversation. Ask for it there."

# The sizes each Project renders at; the first is the size its last renders used, and the base for the estimates.
RESOLUTIONS: dict[str, list[str]] = {
    "veranza": ["5120 × 2880", "6000 × 3375", "3840 × 2160"],
    "alder": ["4096 × 2304", "5120 × 2880", "3840 × 2160"],
    "birchfield": ["4096 × 2304", "5120 × 2880", "3840 × 2160"],
}
DEFAULT_RESOLUTIONS = ["5120 × 2880", "3840 × 2160"]

# Memory one camera needs at the Project's base size, in GB, read from its last render.
CAMERA_MEMORY: dict[str, dict[str, float]] = {
    "veranza": {"C01": 96, "C02": 96, "C03": 110, "C04": 120, "C05": 48, "C06": 96, "C07": 160, "C08": 96, "C09": 140, "C10": 96},
    "alder": {"C01": 72, "C02": 72, "C03": 72},
    "birchfield": {"C01": 64, "C02": 64, "C03": 64},
}
DEFAULT_MEMORY_GB = 96

# Render hours one camera takes at the Project's base size on one workstation.
CAMERA_HOURS: dict[str, dict[str, float]] = {
    "veranza": {"C01": 2.5, "C02": 2.5, "C03": 3, "C04": 3, "C05": 0.5, "C06": 2.5, "C07": 3.5, "C08": 2.5, "C09": 3, "C10": 2},
    "alder": {"C01": 1.5, "C02": 1.5, "C03": 1.5},
    "birchfield": {"C01": 1.5, "C02": 1.5, "C03": 1.5},
}
DEFAULT_HOURS = 2.5

# The Rendering Role's settings advice for a Project's Attached Scene: one Change with every setting in it.
SETTINGS_ADVICE: dict[str, dict[str, Any]] = {
    "veranza": {
        "why": "From the V-Ray messages of the last ten renders: the light cache and the noise threshold are finer than these cameras need, and WS-04 ran out of memory on C07. These three settings cut render time by about a quarter and lower the memory need.",
        "items": [
            {"property": "Light cache subdivisions", "before": "3000", "after": "2000"},
            {"property": "Noise threshold", "before": "0.005", "after": "0.01"},
            {"property": "Dynamic memory limit", "before": "0 (no limit)", "after": "96000 MB"},
        ],
    },
}
DEFAULT_ADVICE: dict[str, Any] = {
    "why": "From the V-Ray messages of the last renders: the noise threshold is finer than these cameras need.",
    "items": [
        {"property": "Noise threshold", "before": "0.005", "after": "0.01"},
        {"property": "Max subdivisions", "before": "24", "after": "16"},
    ],
}

FROZEN_NOT_SAVED = "The frozen copy of {scene} could not be saved, so nothing was sent to render."

_JOB_NUMBER = re.compile(r"(\d+)$")
# JavaScript's \s is Unicode, its \d ASCII.
_PIXELS = re.compile(r"^\s*([0-9]{3,5})\s*[×xX]\s*([0-9]{3,5})\s*$")
_MAX_FILE = re.compile(r"\.max$", re.IGNORECASE)
_SENTENCE_END = re.compile(r"[.!?]$")
_DIGITS = re.compile(r"(\d+)")


def _job_number(id: str) -> int:
    found = _JOB_NUMBER.search(id)
    return int(found.group(1)) if found else 0


def _job_id(n: int) -> str:
    return f"job-{n:04d}"


def _stem_of(file_name: str) -> str:
    return _MAX_FILE.sub("", file_name)


def _camera_key(name: str) -> tuple[Any, ...]:
    """`localeCompare(…, 'en', { numeric: true })` for camera names: numbers by value, letters without case."""
    parts = tuple((0, int(part), "") if part.isdigit() else (1, 0, part.casefold()) for part in _DIGITS.split(name) if part)
    return (parts, name)


def _whole(n: float) -> float:
    """A whole float as an int, so it is written as JavaScript writes it."""
    return int(n) if isinstance(n, float) and n.is_integer() else n


def _pixels(resolution: Any) -> int | None:
    """Width times height of "5120 × 2880" (or with an x), or None."""
    text = "" if resolution is None else js_string(resolution)
    m = _PIXELS.match(text)
    return int(m.group(1)) * int(m.group(2)) if m else None


def _clock(iso: str, minutes_later: int) -> str:
    """The hour and minute, on this workstation's clock, `minutes_later` after `iso`."""
    at = datetime.fromtimestamp((ms_from_iso(iso) + minutes_later * 60_000) / 1000).astimezone()
    return f"{at.hour:02d}:{at.minute:02d}"


def _sentence(text: str) -> str:
    t = js_trim(text)
    return t if _SENTENCE_END.search(t) else f"{t}."


def _area(k: GuardKernel) -> dict[str, Any]:
    return k.area(
        "render",
        lambda: {
            "nextJob": max((_job_number(j["id"]) for j in k.state["renderJobs"]), default=0) + 1,
            "frozen": {},
            "advice": {},
            "vantage": {},
        },
    )


def _cameras_of(k: GuardKernel, project_id: str) -> list[str]:
    names: dict[str, None] = {}
    for s in k.state["shots"]:
        if s["projectId"] == project_id:
            names[s["camera"]] = None
    for j in k.state["renderJobs"]:
        if j["projectId"] == project_id:
            names[j["camera"]] = None
    return sorted(names, key=_camera_key)


def _folder_of(project: dict[str, Any], id: str) -> str:
    return f"{project['folder']}\\Renders\\{id}\\"


def _frozen_name(project: dict[str, Any], scene_file_name: str, n: int) -> str:
    return f"{project['folder']}\\Renders\\_frozen\\{_stem_of(scene_file_name)}_frozen_{n:04d}.max"


def _real_job_folder(k: GuardKernel, project_id: str, id: str) -> Path:
    return k.stores.folder_of(project_id) / "Renders" / safe_name(id)


def _real_frozen_file(k: GuardKernel, project_id: str, scene_file_name: str, n: int) -> Path:
    name = safe_name(f"{_stem_of(scene_file_name)}_frozen_{n:04d}.max")
    return k.stores.folder_of(project_id) / "Renders" / "_frozen" / name


def _scene_of(k: GuardKernel, project: dict[str, Any]) -> dict[str, Any]:
    """The scene the render would come from; a Project without one cannot render."""
    if not project.get("attachedScene"):
        k.fail("invalid-state", f"{project['name']} has no Attached Scene. Attach the scene to render first, then send its cameras.")
    return project["attachedScene"]


def _validate(k: GuardKernel, project: dict[str, Any], input: Any) -> tuple[list[str], dict[str, Any]]:
    given = input if isinstance(input, dict) else {}
    cameras = given.get("cameras")
    if cameras is None:
        cameras = []
    if not isinstance(cameras, list) or len(cameras) == 0:
        k.fail("invalid-input", "Tick at least one camera.")
    scene = _scene_of(k, project)
    known = _cameras_of(k, project["id"])
    unknown = [c for c in cameras if c not in known]
    if unknown:
        k.fail("invalid-input", f"{', '.join(js_string(c) for c in unknown)} is not a camera in {scene['fileName']}.")
    if _pixels(given.get("resolution")) is None:
        k.fail("invalid-input", "Choose a resolution.")
    if given.get("when") not in ("now", "tonight"):
        k.fail("invalid-input", "Choose Now or Tonight.")
    return sorted(dict.fromkeys(cameras), key=_camera_key), scene


def _size_factor(project_id: str, resolution: Any) -> float:
    """How much larger than the Project's usual size this render is, by pixels."""
    base = _pixels(RESOLUTIONS.get(project_id, DEFAULT_RESOLUTIONS)[0]) or 1
    found = _pixels(resolution)
    return (found if found is not None else base) / base


def _memory_for(project_id: str, camera: str, resolution: Any) -> float:
    """Geometry and textures dominate a render's memory; the frame buffer grows with the size."""
    need = CAMERA_MEMORY.get(project_id, {}).get(camera, DEFAULT_MEMORY_GB)
    return _whole(js_round(need * (0.75 + 0.25 * _size_factor(project_id, resolution))))


def _hours_for(project_id: str, camera: str, resolution: Any) -> float:
    return CAMERA_HOURS.get(project_id, {}).get(camera, DEFAULT_HOURS) * _size_factor(project_id, resolution)


def _reason_not_eligible(k: GuardKernel, ws: dict[str, Any], need: float) -> str | None:
    note = f" {_sentence(ws['note'])}" if ws.get("note") else ""
    if ws["state"] == "offline":
        return f"Offline.{note}"
    if ws["state"] == "taken-back":
        return f"Taken back by {ws['artist']}.{note}"
    used = ws.get("memoryUsedGb")
    free = _whole(ws["memoryGb"] - (used if used is not None else 0))
    if free >= need:
        return None
    busy = next((j for j in k.state["renderJobs"] if j["id"] == ws.get("currentJobId")), None) if ws.get("currentJobId") else None
    doing = f"Rendering camera {busy['camera']}: " if busy else ""
    return f"{doing}{js_number_string(free)} GB free, this render needs {js_number_string(need)} GB."


def _pre_render_of(checks: Any, scene_file_name: str) -> dict[str, Any]:
    """The Attached Scene's latest pre-render check, read through `scene.checks`."""
    check = next(
        (c for c in checks or [] if isinstance(c, dict) and c.get("kind") == "pre-render" and c.get("sceneFileName") == scene_file_name),
        None,
    )
    if check is None:
        return {"ranAt": None, "passes": False, "openProblems": 0}
    open_problems = sum(
        1 for f in check.get("findings") or [] if f.get("severity") == "problem" and f.get("state") in ("open", "fix-waiting")
    )
    return {"ranAt": check.get("ranAt"), "passes": check.get("passes"), "openProblems": open_problems}


def _plan_for(k: GuardKernel, project: dict[str, Any], input: Any, checks: Any) -> dict[str, Any]:
    cameras, scene = _validate(k, project, input)
    resolution = input["resolution"]
    memory_need = max(_memory_for(project["id"], c, resolution) for c in cameras)
    eligible: list[dict[str, Any]] = []
    not_eligible: list[dict[str, Any]] = []
    for ws in render_manager_for(k).pool():
        reason = _reason_not_eligible(k, ws, memory_need)
        if reason:
            not_eligible.append({"workstationId": ws["id"], "name": ws["name"], "reason": reason})
        else:
            eligible.append({"workstationId": ws["id"], "name": ws["name"], "memoryGb": ws["memoryGb"]})
    first = _area(k)["nextJob"]
    hours = sum(_hours_for(project["id"], c, resolution) for c in cameras)
    return {
        "cameras": cameras,
        "memoryNeedGb": memory_need,
        "eligible": eligible,
        "notEligible": not_eligible,
        "preRender": _pre_render_of(checks, scene["fileName"]),
        "frozenCopy": _frozen_name(project, scene["fileName"], first),
        "outputFolders": [_folder_of(project, _job_id(first + i)) for i in range(len(cameras))],
        "licences": {"needed": min(len(cameras), len(eligible)), "note": LICENCE_NOTE},
        "estimate": {"hours": _whole(js_round(hours * 2) / 2), "perImageCents": 0},
    }


def _attempt_lines(k: GuardKernel, job: dict[str, Any]) -> list[dict[str, Any]]:
    manager = render_manager_for(k)
    seeded = manager.attempts(job["id"]) if manager.connected() else []
    ws = next((w["name"] for w in k.state["pool"] if w["id"] == job.get("workstationId")), None) if job.get("workstationId") else None
    lines = []
    for n in range(1, job["attempts"] + 1):
        known = seeded[n - 1] if n - 1 < len(seeded) else None
        if n < job["attempts"]:
            lines.append(known if known is not None else {"n": n, "workstation": "Not recorded", "outcome": "failed", "reason": None})
        elif known is not None and known.get("outcome") == job["state"]:
            lines.append(known)
        else:
            lines.append({"n": n, "workstation": ws if ws is not None else "Not assigned yet", "outcome": job["state"], "reason": job.get("failure")})
    return lines


def _messages_of(k: GuardKernel, job: dict[str, Any]) -> list[str]:
    manager = render_manager_for(k)
    seeded = manager.messages(job["id"]) if manager.connected() else None
    if seeded is not None:
        return [f"[{_clock(job['submittedAt'], minutes)}] {line}" for minutes, line in seeded]
    if job["state"] == "failed" and job.get("failure"):
        return [f"error: {job['failure']}"]
    if job["state"] == "done":
        return ["Frame saved", "Render finished"]
    return []


def _vantage_view(k: GuardKernel, project: dict[str, Any]) -> dict[str, Any]:
    started = _area(k)["vantage"].get(project["id"]) is True
    scene = project.get("attachedScene")
    if started:
        note = VANTAGE_NOTE
    elif scene:
        note = f"Not started. Vantage shows {scene['fileName']} as it changes, beside 3ds Max."
    else:
        note = f"{project['name']} has no Attached Scene. Attach one to review it live."
    installed, version = vantage_for(k).installed()
    return {"installed": installed, "version": version, "liveLink": "started" if started else "not-started", "note": note}


def _freeze(k: GuardKernel, project: dict[str, Any], scene: dict[str, Any], n: int) -> Path:
    """The frozen copy every job of this send renders from, saved by 3ds Max into the Project's real folder."""
    dest = _real_frozen_file(k, project["id"], scene["fileName"], n)
    dest.parent.mkdir(parents=True, exist_ok=True)
    # [box] question 2: saving the frozen copy of the heavy scene holds the Guard for as long as 3ds Max takes; measure it
    # on the workstation and let the lock go during the save if it is long.
    result = call_max(k, project["id"], "scene.save-copy", {"dest": str(dest)})
    if result is not None and result.get("ok") and dest.is_file():
        return dest
    error = (result or {}).get("error") or {}
    code = error.get("code") if isinstance(error, dict) else None
    problem = not_free_reason(k, project["id"], code or "gone") if result is None or code else None
    if problem is not None:
        k.fail("max-unavailable", problem["reason"], {"refusalCode": problem["code"]})
    k.fail("invalid-state", FROZEN_NOT_SAVED.format(scene=scene["fileName"]))
    raise AssertionError("unreachable")


def _live_settings(k: GuardKernel, project_id: str) -> dict[str, Any]:
    """The render settings 3ds Max holds now, by name; nothing when it cannot be asked."""
    result = call_max(k, project_id, "render-settings.read", {})
    if result is None or not result.get("ok"):
        return {}
    values = (result.get("value") or {}).get("values")
    return values if isinstance(values, dict) else {}


# ---------------------------------------------------------------- the methods
@rpc("render.cameras")
def render_cameras(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return _cameras_of(k, project_id)

    return k.reply(answer)


@rpc("render.plan")
def render_plan(k: GuardKernel, project_id: Any, input: Any = None) -> Any:
    checks = k.guard().scene.checks(project_id)
    return k.reply(lambda: _plan_for(k, k.project(project_id), input, checks))


@rpc("render.submit")
def render_submit(k: GuardKernel, project_id: Any, input: Any = None) -> Any:
    checks = k.guard().scene.checks(project_id)

    def answer() -> Any:
        project = k.require_not_archived(project_id)
        plan = _plan_for(k, project, input, checks)
        scene = project["attachedScene"]
        if not plan["preRender"]["passes"]:
            k.fail(
                "pre-render-check-needed",
                f"The pre-render check of {scene['fileName']} has not passed: settle its open problem first."
                if plan["preRender"]["ranAt"]
                else f"Run the pre-render check of {scene['fileName']} first. A render is sent only once it passes.",
            )
        if not plan["eligible"]:
            k.fail(
                "no-machine-with-enough-memory",
                f"No workstation in the Pool has {js_number_string(plan['memoryNeedGb'])} GB free for this render. Choose a smaller size, or wait for a workstation.",
            )
        # The frozen copy is saved by 3ds Max, so it must be free now.
        k.require_max(project_id)
        a = _area(k)
        first = a["nextJob"]
        resolution = js_trim(input["resolution"])
        frozen = _freeze(k, project, scene, first)
        orders = []
        for i, camera in enumerate(plan["cameras"]):
            id = _job_id(first + i)
            folder = _real_job_folder(k, project_id, id)
            folder.mkdir(parents=True, exist_ok=True)
            orders.append(
                RenderOrder(
                    job_id=id,
                    project_id=project_id,
                    camera=camera,
                    resolution=resolution,
                    when=input["when"],
                    scene_file=frozen,
                    output_folder=folder,
                    memory_need_gb=_memory_for(project_id, camera, input["resolution"]),
                )
            )
        render_manager_for(k).send(orders)

        person = k.person()
        jobs = []
        for order in orders:
            a["frozen"][order.job_id] = plan["frozenCopy"]
            jobs.append(
                {
                    "id": order.job_id,
                    "projectId": project_id,
                    "camera": order.camera,
                    "sceneFileName": scene["fileName"],
                    "resolution": resolution,
                    "state": "queued",
                    "progress": 0,
                    "workstationId": None,
                    "submittedBy": person["name"],
                    "submittedAt": k.now(),
                    "etaMinutes": None,
                    "memoryNeedGb": order.memory_need_gb,
                    "attempts": 1,
                    "failure": None,
                    "output": None,
                }
            )
        a["nextJob"] = first + len(jobs)
        k.state["renderJobs"].extend(jobs)
        count = "one camera" if len(jobs) == 1 else f"{len(jobs)} cameras"
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "request",
                "summary": f"{person['name']} sent {count} to render {'tonight' if input['when'] == 'tonight' else 'now'} "
                f"({', '.join(plan['cameras'])}, {resolution}), from a frozen copy of {scene['fileName']}, each into a new folder.",
                "person": person["name"],
                "role": "rendering",
            }
        )
        k.touch(project_id, f"Sent {count} to render")
        k.store.emit(["render", "history"], project_id)
        return jobs

    return k.reply(answer)


@rpc("render.job")
def render_job(k: GuardKernel, job_id: Any) -> Any:
    def answer() -> Any:
        job = next((j for j in k.state["renderJobs"] if j["id"] == job_id), None)
        if job is None:
            k.fail("not-found", f"There is no render job {js_string(job_id)}.")
        project = k.project(job["projectId"])
        frozen = _area(k)["frozen"].get(job["id"])
        return {
            **job,
            "folder": _folder_of(project, job["id"]),
            "frozenCopy": frozen if frozen is not None else _frozen_name(project, job["sceneFileName"], _job_number(job["id"])),
            "attemptLines": _attempt_lines(k, job),
            "messages": _messages_of(k, job),
        }

    return k.reply(answer)


@rpc("render.outputs")
def render_outputs(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        shots = sorted((s for s in k.state["shots"] if s["projectId"] == project_id), key=lambda s: _camera_key(s["camera"]))
        guard = k.guard()
        renders = [guard.shots.renders(s["id"]) for s in shots]
        finished = [j for j in k.state["renderJobs"] if j["projectId"] == project_id and j["state"] == "done" and j.get("output")]
        out = []
        for s, rendered in zip(shots, renders):
            versions = sorted(rendered, key=lambda v: v["version"], reverse=True)
            own = sorted((j for j in finished if j["camera"] == s["camera"]), key=lambda j: j["submittedAt"], reverse=True)
            job = own[0] if own else None
            if not versions:
                continue
            out.append(
                {
                    "camera": s["camera"],
                    "versions": [
                        {
                            "version": v["version"],
                            "fileName": v["fileName"],
                            "renderedAt": v["renderedAt"],
                            "jobId": job["id"] if n == 0 and job else None,
                            "media": v["media"],
                        }
                        for n, v in enumerate(versions)
                    ],
                }
            )
        return out

    return k.reply(answer)


@rpc("render.adviseSettings")
def render_advise_settings(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        a = _area(k)
        waiting = next((c for c in k.state["changes"] if c["id"] == a["advice"].get(project_id) and c["state"] == "awaiting-approval"), None)
        if waiting is not None:
            return {"status": "awaiting-decision", "changeId": waiting["id"]}
        if not k.config.uses_stand_in:
            k.fail("invalid-state", ADVICE_IN_CONVERSATION)
        advice = SETTINGS_ADVICE.get(project_id, DEFAULT_ADVICE)
        outcome = k.submit(
            {
                "projectId": project_id,
                "role": "rendering",
                "requestKind": "typed-action",
                "action": "render-settings.change",
                "groupName": "Render settings",
                "values": {
                    "title": "Render settings advice from the Rendering Role",
                    "property": advice["items"][0]["property"],
                    "value": advice["items"][0]["after"],
                },
            }
        )
        if outcome["status"] in ("awaiting-decision", "applied-under-standing-approval"):
            change = k.change(outcome["changeId"])
            live = _live_settings(k, project_id)
            change["items"] = [
                {
                    "objectId": "render-settings",
                    "objectName": "Render settings",
                    "property": item["property"],
                    "before": live[item["property"]] if isinstance(live.get(item["property"]), str) else item["before"],
                    "after": item["after"],
                    "locked": False,
                }
                for item in advice["items"]
            ]
            a["advice"][project_id] = change["id"]
            k.say(project_id, {"kind": "role", "role": "rendering"}, [{"type": "text", "text": advice["why"]}, {"type": "change", "changeId": change["id"]}])
            k.store.emit(["changes", "conversation", "render"], project_id)
        return outcome

    return k.reply(answer)


@rpc("render.vantage")
def render_vantage(k: GuardKernel, project_id: Any) -> Any:
    return k.reply(lambda: _vantage_view(k, k.project(project_id)))


@rpc("render.openVantage")
def render_open_vantage(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        scene = _scene_of(k, project)
        k.require_max(project_id)
        a = _area(k)
        if not a["vantage"].get(project_id):
            instance = k.attached_instance(project_id)
            vantage_for(k).start_live_link(instance or "")
            a["vantage"][project_id] = True
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "request",
                    "summary": f"{k.person()['name']} opened Vantage for live review of {scene['fileName']}.",
                    "person": k.person()["name"],
                }
            )
            k.store.emit(["render", "history"], project_id)
        return _vantage_view(k, project)

    return k.reply(answer)
