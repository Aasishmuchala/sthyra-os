"""Workflows, member `workflows`: a saved list of Typed Actions and Extension Commands. A port of
app/src/guard/sample/areas/workflows.ts and the step table of data/workflows.ts.

A run is not a pre-approved list: each step is sent through `k.submit`, in order, as this Seat's person, so the
Locked Set, NDA, cap, Extension and Max rules apply unchanged. A paid step waits for its Quote, a Change step waits
until the Change is applied (it does not wait for Keep or Reverse), a refusal stops the run with its reason, and a step
covered by a Standing Approval given in this session goes on. A run never approves anything by itself. Levels and paid
steps are read from the Guard's own tables when a Workflow is saved, never from the draft (P1).

Workflows are studio data: the Workflows, their runs (newest first, kept when their Workflow is removed, so a run's
address still opens) and the Task that follows each run are kept in `workstation/workflows.json`, written after every
method and every decision that moves a run, and read first when the Guard loads. The same object stays the area
`state["areas"]["workflows"]` (the sample world writes it there), so the kernel's own save keeps a copy in
`workstation/areas/workflows.json`; when the two differ, workflows.json wins.

Departures from workflows.ts, because the Guard runs with the carrier too:
- `draft` (a Workflow written from a sentence) is stand-in Role work (`standin/role_work_proposals.py`), in stand-in
  and test modes. With the carrier it answers that the conversation writes Workflows.
- `save` with no summary takes the stand-in's summary in stand-in and test modes (as the sample does); with the
  carrier, the sentence the Workflow was written from, else its name.
- A step sent on the selection reads the selection from 3ds Max when it can be reached (`selection_names`).
- A draft or step that is not an object, or a step whose sentence is not text, is refused like a missing one.
"""

from __future__ import annotations

import re
from contextlib import contextmanager
from typing import Any, Iterator

from ..core.max_area import selection_names
from ..core.rules import classify
from ..core.text import js_string, js_trim
from ..errors import UNDEFINED, GuardError
from ..registry import LOAD_ORDER, on_load, rpc

AREA = "workflows"

FREE_SCRIPT_REFUSED = "A Workflow holds only Typed Actions and Extension Commands. A Free Script cannot be part of one."
NO_STEPS = "A Workflow needs at least one step."
NAME_NEEDED = "Give the Workflow a name."
WRITTEN_IN_CONVERSATION = "A Workflow is written from a sentence in the conversation. Ask there."

# What a step is sent with when a run reaches it. Anything not listed is sent on the Project's selection when it is a
# Change, else on nothing. `target`: none, the Project's selection, or the scene's main lights.
STEP_REQUESTS: dict[str, dict[str, Any]] = {
    "selection.read": {"target": "none"},
    "scene.summary": {"target": "none"},
    "scene.dependencies": {"target": "none"},
    "object.details": {"target": "selection"},
    "matforge.build-from-photo": {"target": "none"},
    "matforge.find-closest": {"target": "none"},
    "matforge.assign": {"target": "selection", "values": {"material": "Travertine_Honed_MatForge"}},
    "material.assign": {"target": "selection", "values": {"material": "Travertine_Honed_MatForge"}},
    "maxslim.report": {"target": "none"},
    "maxslim.slim-scene": {"target": "none", "values": {"title": "Slim the scene with MaxSlim"}},
    "maxgaffer.match-camera": {
        "target": "lights",
        "values": {
            "property": "Light settings",
            "before": "As lit now",
            "value": "Matched to the dusk reference",
            "title": "Match the main lights to the dusk reference",
        },
    },
    "picture.generate": {
        "target": "none",
        "paid": {"connectorId": "higgsfield", "amountCents": 60, "label": "A Finish of the dusk view"},
        "sendsPicture": {"connectorId": "higgsfield"},
    },
    "object.set-aside": {"target": "selection", "values": {"title": "Set the selected objects aside"}},
}

# The scene's main lights, by name: the sun and the facade washes.
MAIN_LIGHTS = re.compile(r"(Sun_|Light_Facade_Wash_)")
# How many lights a lighting step names when the scene has no main lights.
FIRST_LIGHTS = 8


# ---------------------------------------------------------------- the area, on disk
def _empty() -> dict[str, Any]:
    return {"workflows": [], "runs": [], "runTask": {}}


def _load(k: Any) -> dict[str, Any]:
    """workstation/workflows.json; on the first load of a world, the area the world wrote, saved there."""
    stored = k.stores.workstation.read("workflows", None)
    written = k.state["areas"].get(AREA)
    area = stored if isinstance(stored, dict) else written if isinstance(written, dict) else _empty()
    for name, value in _empty().items():
        if not isinstance(area.get(name), type(value)):
            area[name] = value
    k.state["areas"][AREA] = area
    _save(k)
    return area


def _area(k: Any) -> dict[str, Any]:
    area = k.state["areas"].get(AREA)
    return area if isinstance(area, dict) else _load(k)


def _save(k: Any) -> None:
    area = k.state["areas"].get(AREA)
    if isinstance(area, dict):
        k.stores.workstation.write("workflows", area)


@contextmanager
def _saving(k: Any) -> Iterator[dict[str, Any]]:
    """Runs a method or a listener that may move a Workflow or a run, and writes workflows.json after it."""
    try:
        yield _area(k)
    finally:
        _save(k)


# ---------------------------------------------------------------- reading
def _stored(k: Any, workflow_id: Any) -> dict[str, Any]:
    found = next((w for w in _area(k)["workflows"] if w["id"] == workflow_id), None)
    if found is None:
        k.fail("not-found", f"There is no Workflow {js_string(workflow_id)}.")
    return found


def _run_of(k: Any, run_id: Any) -> dict[str, Any]:
    found = next((r for r in _area(k)["runs"] if r["id"] == run_id), None)
    if found is None:
        k.fail("not-found", f"There is no Workflow run {js_string(run_id)}.")
    return found


def _view(k: Any, workflow: dict[str, Any]) -> dict[str, Any]:
    return {**workflow, "runs": [r for r in _area(k)["runs"] if r["workflowId"] == workflow["id"]]}


def _current(run: dict[str, Any]) -> dict[str, Any] | None:
    """The run's entry at its current step (`run.steps[run.atStep - 1]`)."""
    at = run["atStep"] - 1
    return run["steps"][at] if 0 <= at < len(run["steps"]) else None


# ---------------------------------------------------------------- running
def _request_for(k: Any, step: dict[str, Any], project_id: str) -> dict[str, Any]:
    """The request a step is sent as, on the Project's selection, asked by this Seat's person."""
    action = step["action"]
    spec = STEP_REQUESTS.get(action) if isinstance(action, str) else None
    if spec is None:
        spec = {"target": "selection" if step["level"] == "change" else "none"}
    request: dict[str, Any] = {"projectId": project_id, "role": step["role"], "requestKind": step["requestKind"], "action": action}
    if spec["target"] == "selection":
        names = selection_names(k, project_id)
        request["objectIds"] = [o["id"] for o in k.objects(project_id) if o["name"] in names]
    elif spec["target"] == "lights":
        lights = [o for o in k.objects(project_id) if o["kind"] == "light"]
        main = [o for o in lights if MAIN_LIGHTS.match(o["name"] or "")]
        request["objectIds"] = [o["id"] for o in (main if main else lights[:FIRST_LIGHTS])]
    for name in ("values", "paid", "sendsPicture"):
        if name in spec:
            request[name] = dict(spec[name])
    request["requestedBy"] = k.person()
    return request


def _follow_task(k: Any, run: dict[str, Any]) -> None:
    task_id = _area(k)["runTask"].get(run["id"])
    if not task_id:
        return
    total = len(run["steps"])
    done = sum(1 for s in run["steps"] if s.get("status") == "done")
    note = (_current(run) or {}).get("note")
    if run["state"] == "done":
        k.task.update(task_id, {"state": "done", "progress": 1, "finishedAt": k.now(), "detail": "Done"})
    elif run["state"] in ("stopped", "failed"):
        patch = {"state": "failed", "progress": None, "finishedAt": k.now(), "detail": f"Stopped at step {run['atStep']}", "error": note}
        task = k.task.update(task_id, patch)
        if note is None:
            task.pop("error", None)
    else:
        detail = note if note is not None else f"Step {run['atStep']} of {total}"
        k.task.update(task_id, {"state": "waiting", "progress": done / total, "detail": detail})


def _changed(k: Any, run: dict[str, Any]) -> None:
    _follow_task(k, run)
    k.store.emit(["workflows", "conversation"], run["projectId"])


def _finished_text(run: dict[str, Any]) -> str:
    return f'Workflow "{run["workflowName"]}" finished'


def _stopped_text(run: dict[str, Any]) -> str:
    return f'Workflow "{run["workflowName"]}" stopped at step {run["atStep"]}'


def advance(k: Any, run: dict[str, Any]) -> None:
    """Sends steps from `run.atStep` on until one has to wait or stop, or the last is done. Called inside a method,
    after a Quote is accepted or declined, and after a Change is applied or rejected."""
    workflow = next((w for w in _area(k)["workflows"] if w["id"] == run["workflowId"]), None)
    while run["atStep"] <= len(run["steps"]):
        entry = run["steps"][run["atStep"] - 1]
        step = next((s for s in workflow["steps"] if s["n"] == entry["n"]), None) if workflow is not None else None
        if step is None:
            entry["status"] = "stopped"
            entry["note"] = "This step is no longer in the Workflow."
            run["state"] = "stopped"
            break
        run["state"] = "running"
        entry["status"] = "running"
        try:
            outcome = k.submit(_request_for(k, step, run["projectId"]))
        except GuardError as error:
            # A step the Guard cannot take stops the run, with the Guard's own reason; it is never left running.
            entry["status"] = "stopped"
            entry["note"] = error.message
            run["state"] = "stopped"
            k.say(run["projectId"], {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": error.message}])
            break
        status = outcome["status"]
        if status == "done":
            entry["status"] = "done"
            entry.pop("note", None)
        elif status == "applied-under-standing-approval":
            entry["status"] = "done"
            entry["changeId"] = outcome["changeId"]
            entry["note"] = "Applied under your Standing Approval."
            k.say(run["projectId"], {"kind": "role", "role": step["role"]}, [{"type": "change", "changeId": outcome["changeId"]}])
        elif status == "quoted":
            entry["status"] = "waiting"
            entry["quoteId"] = outcome["quoteId"]
            entry["note"] = f"Waiting for you to accept Quote {outcome['quoteId']}."
            run["state"] = "waiting-quote"
            k.say(run["projectId"], {"kind": "role", "role": step["role"]}, [{"type": "quote", "quoteId": outcome["quoteId"]}])
            break
        elif status == "awaiting-decision":
            entry["status"] = "waiting"
            entry["changeId"] = outcome["changeId"]
            entry["note"] = f"Waiting for your decision on {outcome['changeId']}."
            run["state"] = "waiting-approval"
            k.say(run["projectId"], {"kind": "role", "role": step["role"]}, [{"type": "change", "changeId": outcome["changeId"]}])
            break
        else:
            entry["status"] = "stopped"
            entry["note"] = outcome["refusal"]["reason"]
            run["state"] = "stopped"
            k.say(run["projectId"], {"kind": "guard"}, [{"type": "refusal", "refusal": outcome["refusal"]}])
            break
        if run["atStep"] == len(run["steps"]):
            run["state"] = "done"
            break
        run["atStep"] += 1
    if run["state"] == "done":
        k.touch(run["projectId"], _finished_text(run))
    elif run["state"] == "stopped":
        k.touch(run["projectId"], _stopped_text(run))
    _changed(k, run)


def _waiting_on(k: Any, key: str, id: Any, state: str) -> list[dict[str, Any]]:
    """The runs waiting on this Quote or Change at their current step."""
    return [r for r in _area(k)["runs"] if r["state"] == state and (_current(r) or {}).get(key) == id]


def _step_done(k: Any, run: dict[str, Any], entry: dict[str, Any]) -> None:
    entry["status"] = "done"
    entry.pop("note", None)
    if run["atStep"] == len(run["steps"]):
        run["state"] = "done"
        k.touch(run["projectId"], _finished_text(run))
        _changed(k, run)
    else:
        run["atStep"] += 1
        advance(k, run)


def _step_stopped(k: Any, run: dict[str, Any], entry: dict[str, Any], status: str, note: str) -> None:
    entry["status"] = status
    entry["note"] = note
    run["state"] = "stopped"
    _changed(k, run)


def on_quote(k: Any, quote: dict[str, Any]) -> None:
    state = quote.get("state")
    if state == "awaiting":
        return
    with _saving(k):
        for run in _waiting_on(k, "quoteId", quote.get("id"), "waiting-quote"):
            entry = run["steps"][run["atStep"] - 1]
            if state == "ran":
                _step_done(k, run, entry)
            else:
                _step_stopped(k, run, entry, "stopped", f"Quote {quote['id']} was declined. Nothing was spent.")


def on_change(k: Any, change: dict[str, Any]) -> None:
    state = change.get("state")
    if state in ("awaiting-approval", "applying"):
        return
    with _saving(k):
        for run in _waiting_on(k, "changeId", change.get("id"), "waiting-approval"):
            entry = run["steps"][run["atStep"] - 1]
            if state in ("awaiting-verdict", "kept"):
                # Applied. The run does not wait for Keep or Reverse.
                _step_done(k, run, entry)
            elif state == "rejected":
                _step_stopped(k, run, entry, "stopped", f"{change['id']} was rejected. Nothing changed in the scene.")
            else:
                _step_stopped(k, run, entry, "reversed", f"The Guard undid {change['id']} after its check.")


# ---------------------------------------------------------------- saving a Workflow
def _same(a: Any, b: Any) -> bool:
    """`a === b` for parsed JSON values: True is not 1."""
    return type(a) is type(b) and a == b


def checked_steps(k: Any, draft: Any, project_id: str) -> list[dict[str, Any]]:
    """Checks a draft against the Guard's own tables. Levels and paid steps come from the tables, never the draft."""
    steps = draft.get("steps") if isinstance(draft, dict) else None
    if not isinstance(steps, list) or not steps:
        k.fail("invalid-input", NO_STEPS)
    extensions = k.state["extensions"]
    out: list[dict[str, Any]] = []
    for i, given in enumerate(steps):
        s = given if isinstance(given, dict) else {}
        if s.get("requestKind") == "free-script" or s.get("action") == "free-script.propose":
            k.fail("invalid-input", FREE_SCRIPT_REFUSED)
        text = s.get("text")
        if not isinstance(text, str) or not js_trim(text):
            k.fail("invalid-input", f"Step {i + 1} needs a sentence.")
        asked = {"projectId": project_id, **{name: s[name] for name in ("role", "requestKind", "action") if name in s}}
        classified = classify(asked, extensions)
        if not classified["ok"] and classified["code"] != "extension-off":
            k.fail("invalid-input", classified["reason"])
        extension = None
        command = None
        if s.get("requestKind") == "extension-command":
            extension = next((e for e in extensions if s["action"].startswith(f"{e['id']}.")), None)
        if extension is not None:
            command = next((c for c in extension["commands"] if f"{extension['id']}.{c['id']}" == s["action"]), None)
        if classified["ok"]:
            level = classified["classification"]["level"]
            paid = classified["classification"]["paid"]
        else:
            level = command["level"] if command is not None and command.get("level") is not None else s.get("level")
            paid = command["paid"] if command is not None and command.get("paid") is not None else False
        out.append(
            {
                "n": i + 1,
                "text": js_trim(text),
                "requestKind": s["requestKind"],
                "action": s["action"],
                "role": s.get("role"),
                "level": level,
                "paid": paid,
                # Every Change step stops for approval, whatever the draft says.
                "approvalPoint": level == "change",
            }
        )
    return out


def _add_workflow(k: Any, name: str, summary: str, written_from: str, steps: list[dict[str, Any]]) -> dict[str, Any]:
    workflow = {
        "id": k.store.next_id("other", "wf"),
        "name": name,
        "summary": summary,
        "writtenFrom": written_from,
        "createdBy": k.person()["name"],
        "createdAt": k.now(),
        "steps": steps,
    }
    _area(k)["workflows"].insert(0, workflow)
    k.store.emit(["workflows"])
    return workflow


def _default_summary(k: Any, written_from: str, name: str) -> str:
    if k.config.uses_stand_in:
        from ..standin.role_work_proposals import REFERENCE_SUMMARY

        return REFERENCE_SUMMARY
    return js_trim(written_from) or name


def plan_action(k: Any, step: dict[str, Any]) -> str:
    """What a plan step is as a Workflow step: its Change's action, or the action its words and level point to."""
    change_id = step.get("changeId")
    change = next((c for c in k.state["changes"] if c["id"] == change_id), None) if change_id else None
    if change is not None:
        return change["action"]
    text = js_string(step.get("text")).lower()
    level = step.get("level")
    if step.get("requestKind") == "extension-command":
        extension = next((e for e in k.state["extensions"] if js_string(e.get("name")).lower() in text), None)
        command = None
        if extension is not None:
            command = next(
                (c for c in extension["commands"] if _same(c.get("level"), level) and _same(c.get("paid"), step.get("paid"))), None
            ) or next((c for c in extension["commands"] if _same(c.get("level"), level)), None)
        if extension is not None and command is not None:
            return f"{extension['id']}.{command['id']}"
    if level == "look":
        return "selection.read" if "selection" in text else "scene.summary"
    if level == "add":
        return "picture.generate" if step.get("paid") else "object.create"
    return "material.assign" if "material" in text else "object.transform"


def _name_of(value: Any) -> str:
    return js_trim(value) if isinstance(value, str) else ""


# ---------------------------------------------------------------- the methods
@rpc("workflows.list")
def workflows_list(k: Any) -> Any:
    return k.reply(lambda: [_view(k, w) for w in _area(k)["workflows"]])


@rpc("workflows.get")
def workflows_get(k: Any, workflow_id: Any) -> Any:
    return k.reply(lambda: _view(k, _stored(k, workflow_id)))


@rpc("workflows.draft")
def workflows_draft(k: Any, sentence: Any) -> Any:
    def answer() -> Any:
        if not k.config.uses_stand_in:
            k.fail("invalid-state", WRITTEN_IN_CONVERSATION)
        text = js_trim(sentence) if isinstance(sentence, str) else ""
        if not text:
            k.fail("invalid-input", "Write one sentence first.")
        from ..standin.role_work_proposals import draft_workflow

        return draft_workflow(text)

    return k.reply(answer)


@rpc("workflows.save")
def workflows_save(k: Any, draft: Any) -> Any:
    def answer() -> Any:
        given = draft if isinstance(draft, dict) else {}
        name = _name_of(given.get("name"))
        projects = k.state["projects"]
        steps = checked_steps(k, given, projects[0]["id"] if projects else "")
        if not name:
            k.fail("invalid-input", NAME_NEEDED)
        written_from = given.get("writtenFrom") if isinstance(given.get("writtenFrom"), str) else ""
        summary = _name_of(given.get("summary")) or _default_summary(k, written_from, name)
        return _view(k, _add_workflow(k, name, summary, written_from, steps))

    with _saving(k):
        return k.reply(answer)


@rpc("workflows.rename")
def workflows_rename(k: Any, workflow_id: Any, name: Any) -> Any:
    def answer() -> Any:
        workflow = _stored(k, workflow_id)
        value = _name_of(name)
        if not value:
            k.fail("invalid-input", NAME_NEEDED)
        workflow["name"] = value
        k.store.emit(["workflows"])
        return _view(k, workflow)

    with _saving(k):
        return k.reply(answer)


@rpc("workflows.remove")
def workflows_remove(k: Any, workflow_id: Any) -> Any:
    def answer() -> Any:
        _stored(k, workflow_id)
        area = _area(k)
        area["workflows"] = [w for w in area["workflows"] if w["id"] != workflow_id]
        k.store.emit(["workflows"])
        return UNDEFINED

    with _saving(k):
        return k.reply(answer)


@rpc("workflows.run")
def workflows_run(k: Any, workflow_id: Any, project_id: Any) -> Any:
    def answer() -> Any:
        workflow = _stored(k, workflow_id)
        project = k.project(project_id)
        run = {
            "id": k.store.next_id("other", "wfrun"),
            "workflowId": workflow["id"],
            "workflowName": workflow["name"],
            "projectId": project["id"],
            "projectName": project["name"],
            "startedAt": k.now(),
            "state": "running",
            "atStep": 1,
            "steps": [{"n": s["n"], "status": "pending"} for s in workflow["steps"]],
        }
        area = _area(k)
        area["runs"].insert(0, run)
        task = k.task.add(
            {
                "projectId": project["id"],
                "title": f"Workflow: {workflow['name']}",
                "role": "coordinator",
                "state": "running",
                "progress": 0,
                "detail": f"Step 1 of {len(run['steps'])}",
                "link": {"kind": "workflow-run", "id": run["id"]},
            }
        )
        area["runTask"][run["id"]] = task["id"]
        k.say(
            project["id"],
            {"kind": "guard"},
            [
                {
                    "type": "text",
                    "text": f'{k.person()["name"]} started the Workflow "{workflow["name"]}". Every step passes the Guard, '
                    "and every Change step stops for your approval.",
                },
                {"type": "workflow-run", "runId": run["id"]},
            ],
        )
        advance(k, run)
        return run

    with _saving(k):
        return k.reply(answer)


@rpc("workflows.getRun")
def workflows_get_run(k: Any, run_id: Any) -> Any:
    return k.reply(lambda: _run_of(k, run_id))


@rpc("workflows.retryStep")
def workflows_retry_step(k: Any, run_id: Any) -> Any:
    def answer() -> Any:
        run = _run_of(k, run_id)
        if run["state"] not in ("stopped", "failed"):
            k.fail("invalid-state", "Only a stopped step can be tried again.")
        entry = run["steps"][run["atStep"] - 1]
        entry["status"] = "pending"
        entry.pop("note", None)
        entry.pop("changeId", None)
        entry.pop("quoteId", None)
        advance(k, run)
        return run

    with _saving(k):
        return k.reply(answer)


@rpc("workflows.stopRun")
def workflows_stop_run(k: Any, run_id: Any) -> Any:
    def answer() -> Any:
        run = _run_of(k, run_id)
        if run["state"] in ("done", "stopped", "failed"):
            k.fail("invalid-state", "This run has already finished.")
        entry = run["steps"][run["atStep"] - 1]
        entry["status"] = "stopped"
        entry["note"] = f"Stopped by {k.person()['name']}. Anything waiting for a decision is left as it is."
        run["state"] = "stopped"
        k.touch(run["projectId"], _stopped_text(run))
        _changed(k, run)
        return run

    with _saving(k):
        return k.reply(answer)


@rpc("workflows.saveFromPlan")
def workflows_save_from_plan(k: Any, plan_id: Any, name: Any) -> Any:
    def answer() -> Any:
        plan = next((p for p in k.state["plans"] if p["id"] == plan_id), None)
        if plan is None:
            k.fail("not-found", f"There is no plan {js_string(plan_id)}.")
        value = _name_of(name)
        if not value:
            k.fail("invalid-input", NAME_NEEDED)
        kept = [s for s in plan["steps"] if s.get("requestKind") != "free-script"]
        left = len(plan["steps"]) - len(kept)
        steps = checked_steps(
            k,
            {
                "steps": [
                    {
                        "n": s.get("n"),
                        "text": s.get("text"),
                        "requestKind": s.get("requestKind"),
                        "action": plan_action(k, s),
                        "role": s.get("role"),
                        "level": s.get("level"),
                        "paid": s.get("paid"),
                        "approvalPoint": s.get("level") == "change",
                    }
                    for s in kept
                ]
            },
            plan["projectId"],
        )
        summary = plan["summary"]
        if left > 0:
            how_many = "One Free Script step was" if left == 1 else f"{left} Free Script steps were"
            summary = f"{plan['summary']} {how_many} left out: a Workflow holds only Typed Actions and Extension Commands."
        return _view(k, _add_workflow(k, value, summary, plan["summary"], steps))

    with _saving(k):
        return k.reply(answer)


@on_load(LOAD_ORDER["workflows"])
def assemble(k: Any) -> None:
    """`createWorkflows`: the studio's Workflows from disk, and a run moving on when its Quote or Change is decided."""
    _load(k)
    k.on_quote(lambda quote: on_quote(k, quote))
    k.on_change(lambda change: on_change(k, change))


__all__ = ["STEP_REQUESTS", "advance", "assemble", "checked_steps", "on_change", "on_quote", "plan_action"]
