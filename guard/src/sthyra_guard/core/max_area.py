"""3ds Max windows, sessions, and Max not being free (rule MX): a port of app/src/guard/sample/core/max.ts.

Sthyra OS waits and never interrupts 3ds Max; anything that touches the scene is refused with a plain reason while it
is not free. `max.*`, `session.*` and `demo.*` keep the sample's rules, order of operations, ids and sentences.

What real infrastructure changes:
- The Max windows the Guard keeps (`state.maxWindows`) are its record; the scene behind each is in 3ds Max (the
  stand-in on the Mac), reached through `k.max_link`. With the stand-in, `demo.*` also works its faults
  (`world/scene_wiring.py`), so a window the Guard calls busy answers busy when it is called.
- The selection is read from 3ds Max when it can be reached (`selection_names`); the Guard's record follows it.
- A Max call answered `gone` or `outcome-unknown` marks the session interrupted, with a History entry (4.8).
- Recovery Points belong to core/recovery.py (T18). Until it exists, `take_point` and `refuse_while_applying` are
  the sample's own, on the state only.

Departures: `demo.setMaxConnection` and `demo.setMaxRunning` refuse a state that is not one of 3ds Max's (the sample
stores whatever it is given). `demo.disturbLockedObject` moves the object as the stand-in's own hand edit does (0.01
along x, outside any undo group) rather than the sample's 5; with no stand-in, the sample's 5 on the scene last read.
"""

from __future__ import annotations

import functools
import importlib
import re
from typing import TYPE_CHECKING, Any, Callable, Protocol

from ..errors import UNDEFINED
from ..registry import rpc
from .text import CHANGE_KIND_LABELS, js_string, js_truthy, plural

if TYPE_CHECKING:
    from ..kernel import GuardKernel

BUSY_TEXT = "Saving the scene."
MAX_STATES = ("connected", "busy", "dialog-waiting", "not-responding")
# Where `world/scene_wiring.py` leaves the stand-in's controls on a kernel.
STAND_IN = "stand-in"
DEV = {"seatId": "seat-02", "name": "Dev"}
KEEP_POINTS = 5
MB = 1024 * 1024


class StandInControls(Protocol):
    """What the Guard asks of the stand-in for 3ds Max when the person (or `demo.*`) changes it."""

    def attached(self, window_id: str) -> None: ...

    def set_connection(self, project_id: str, window_id: str, state: str) -> None: ...

    def set_running(self, running: bool) -> None: ...

    def launched(self, window: dict[str, Any]) -> None: ...

    def disturb(self, project_id: str, window_id: str | None, object_id: str) -> None: ...


def stand_in(k: GuardKernel) -> StandInControls | None:
    return k.runtime.get(STAND_IN)


# ---------------------------------------------------------------- reaching 3ds Max
def reachable_instance(k: GuardKernel, project_id: str) -> str | None:
    """The Project's attached window, when the Max link can be asked at all."""
    return k._reachable_instance(project_id)


def call_max(
    k: GuardKernel, project_id: str, action: str, values: dict[str, Any], *, undo_label: str | None = None
) -> dict[str, Any] | None:
    """One C4 action on the Project's attached window. None when there is no window to ask."""
    instance = reachable_instance(k, project_id)
    if instance is None or k.max_link is None:
        return None
    return dict(k.max_link.call(instance, action, values, undo_label=undo_label))


def error_code(result: dict[str, Any] | None) -> str | None:
    if result is None:
        return "gone"
    error = result.get("error")
    return error.get("code") if isinstance(error, dict) else None


def not_free_reason(k: GuardKernel, project_id: str, code: str) -> dict[str, str] | None:
    """Architecture 4.8: a Max link error that says 3ds Max is not free, as the refusal `max_problem` gives."""
    if code == "busy":
        status = k.state["maxStatus"].get(project_id) or {}
        busy = status.get("busyText") or "it is working."
        return {
            "code": "max-busy",
            "reason": f"3ds Max is busy: {busy} Sthyra OS waits and never interrupts it. Ask again when it is free.",
        }
    if code == "dialog":
        return {"code": "max-dialog", "reason": "A dialog is waiting in 3ds Max. Answer it there, then ask again."}
    if code == "not-responding":
        return {"code": "max-not-responding", "reason": "3ds Max is not responding. Nothing was sent."}
    if code == "gone":
        return {"code": "max-not-connected", "reason": "3ds Max is not running. Open it, then ask again."}
    return None


def interrupt(k: GuardKernel, project_ids: list[str], why: str) -> None:
    """Marks every attached Project's session interrupted, once, with one session entry each."""
    for project_id in project_ids:
        status = k.state["maxStatus"].get(project_id)
        if not status or status.get("interrupted"):
            continue
        status["interrupted"] = True
        k.session(project_id)["state"] = "interrupted"
        k.store.append_history(
            {"projectId": project_id, "kind": "session", "summary": f"Session interrupted: {why}", "person": k.person()["name"]}
        )
        k.store.emit(["session", "history", "max"], project_id)


def read_selection(k: GuardKernel, project_id: str) -> list[tuple[str, dict[str, Any] | None]]:
    """The objects selected in the Project's 3ds Max, in its order, by name. The Guard's record follows what 3ds Max
    answers; while it cannot be asked, the record stands and its names are looked up in the scene last read."""
    status = k.state["maxStatus"].get(project_id)
    stored = list(((status or {}).get("selection") or {}).get("names") or [])
    result = call_max(k, project_id, "selection.read", {})
    if result is None or not result.get("ok"):
        objects = k.objects(project_id) if stored else []
        return [(name, next((o for o in objects if o["name"] == name), None)) for name in stored]
    ids = [i for i in (result.get("value") or {}).get("ids") or [] if isinstance(i, str)]
    found = k._objects_by_id(project_id, ids) if ids else {}
    selected = [(found[i]["name"], found[i]) for i in ids if i in found]
    names = [name for name, _ in selected]
    if status is not None and names != stored:
        status["selection"] = {"count": len(names), "names": names}
    return selected


def selection_names(k: GuardKernel, project_id: str) -> list[str]:
    """The names of the objects selected in the Project's 3ds Max, in its order (see `read_selection`)."""
    return [name for name, _ in read_selection(k, project_id)]


# ---------------------------------------------------------------- Recovery Points (core/recovery.py when it exists)
def _recovery(name: str) -> Callable[..., Any] | None:
    try:
        module = importlib.import_module("sthyra_guard.core.recovery")
    except ModuleNotFoundError as error:
        if error.name == "sthyra_guard.core.recovery":
            return None
        raise
    return getattr(module, name, None)


def _applying_change(k: GuardKernel, project_id: str) -> dict[str, Any] | None:
    return next((c for c in k.state["changes"] if c["projectId"] == project_id and c["state"] == "applying"), None)


def refuse_while_applying(k: GuardKernel, project_id: str, what: str) -> None:
    """Refuses a step that would pull the scene from under a Change being applied."""
    own = _recovery("refuse_while_applying")
    if own is not None:
        own(k, project_id, what)
        return
    change = _applying_change(k, project_id)
    if change:
        k.fail("invalid-state", f"{change['id']} is being applied. Wait until it is applied before you {what}.")


def _before(k: GuardKernel, a: dict[str, str], b: dict[str, str]) -> bool:
    sequence = k.state["sequence"]
    sa = sequence.get(a["id"])
    sb = sequence.get(b["id"])
    if sa is not None and sb is not None:
        return sa < sb
    if a["at"] != b["at"]:
        return a["at"] < b["at"]
    return (sa or 0) < (sb or 0)


def _point_key(point: dict[str, Any]) -> dict[str, str]:
    return {"id": point["id"], "at": point["takenAt"]}


def _points_of(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    def order(a: dict[str, Any], b: dict[str, Any]) -> int:
        if _before(k, _point_key(a), _point_key(b)):
            return 1
        if _before(k, _point_key(b), _point_key(a)):
            return -1
        return 0

    return sorted((p for p in k.state["recoveryPoints"] if p["projectId"] == project_id), key=functools.cmp_to_key(order))


def _prune(k: GuardKernel, project_id: str, protect_id: str | None) -> None:
    def waited_on(point: dict[str, Any]) -> bool:
        return point.get("changeId") is not None and any(
            c["id"] == point["changeId"] and c["state"] in ("awaiting-verdict", "applying") for c in k.state["changes"]
        )

    others = [p for p in _points_of(k, project_id) if not waited_on(p)]
    excess = len(others) - KEEP_POINTS
    for point in reversed(others):
        if excess <= 0:
            break
        if point["id"] == protect_id:
            continue
        k.state["recoveryPoints"] = [p for p in k.state["recoveryPoints"] if p["id"] != point["id"]]
        for session in k.state["sessions"]:
            if session.get("recoveryPointId") != point["id"]:
                continue
            session["recoveryPointId"] = None
            session["recoveryPoint"] = None
            k.store.emit(["session"], session["projectId"])
        excess -= 1


_RECOVERY_NUMBER = re.compile(r"_recovery_(\d+)\.max$", re.IGNORECASE)


def take_point(k: GuardKernel, project_id: str, reason: str, change_id: str | None) -> dict[str, Any]:
    """A Recovery Point of the Project's Attached Scene (core/recovery.py's when it exists)."""
    own = _recovery("take_point")
    if own is not None:
        return own(k, project_id, reason, change_id)
    project = k.project(project_id)
    scene = project.get("attachedScene")
    if not scene:
        k.fail("invalid-state", f"{project['name']} has no Attached Scene, so there is nothing to take a Recovery Point of.")
    base = re.sub(r"\.max$", "", scene["fileName"], flags=re.IGNORECASE)
    numbers = []
    for point in k.state["recoveryPoints"]:
        if point["projectId"] != project_id:
            continue
        found = _RECOVERY_NUMBER.search(point["fileName"])
        numbers.append(int(found.group(1)) if found else 0)
    n = max([0, *numbers]) + 1
    path: str = scene["path"]
    folder = f"{path[: max(0, path.rfind(chr(92)))]}\\_sthyra_recovery"
    size = next(
        (e["sizeBytes"] for e in k.state["explorer"] if e["projectId"] == project_id and e["name"] == scene["fileName"]),
        None,
    )
    point = {
        "id": k.store.next_id("other", "rp"),
        "projectId": project_id,
        "sceneFileName": scene["fileName"],
        "fileName": f"{base}_recovery_{n:02d}.max",
        "folder": folder,
        "takenAt": k.now(),
        "takenBy": k.person()["name"],
        "sizeBytes": size if size is not None else 900 * MB,
        "changeId": change_id,
        "reason": reason,
        "method": "file-copy" if reason == "session-start" else "saved-from-max",
    }
    k.state["recoveryPoints"].append(point)
    k.mark(point["id"])
    _prune(k, project_id, None)
    k.store.emit(["recovery"], project_id)
    return point


# ---------------------------------------------------------------- the windows
def _window_of(k: GuardKernel, file_name: Any) -> dict[str, Any] | None:
    if not k.state["maxRunning"]:
        return None
    return next((w for w in k.state["maxWindows"] if w.get("fileName") == file_name), None)


def _attached_window(k: GuardKernel, project_id: str) -> dict[str, Any] | None:
    return next((w for w in k.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)


def _in_this_project(k: GuardKernel, project_id: str, file_name: Any) -> bool:
    return any(e["projectId"] == project_id and e["section"] == "scenes" and e["name"] == file_name for e in k.state["explorer"])


def _set_explorer_attached(k: GuardKernel, project_id: str, file_name: str | None) -> None:
    for item in k.state["explorer"]:
        if item["projectId"] != project_id or item["section"] != "scenes":
            continue
        item["isAttached"] = item["name"] == file_name
        if item["isAttached"]:
            item.pop("note", None)


def _new_session(k: GuardKernel, project_id: str) -> dict[str, Any]:
    return {
        "id": k.store.next_id("other", "session"),
        "projectId": project_id,
        "startedAt": k.now(),
        "recoveryPoint": None,
        "standingApprovals": [],
        "state": "active",
        "recoveryPointId": None,
    }


def start_session(k: GuardKernel, project_id: str) -> dict[str, Any]:
    """A new session with no Standing Approvals and its own session-start Recovery Point."""
    session = _new_session(k, project_id)
    k.state["sessions"] = [s for s in k.state["sessions"] if s["projectId"] != project_id]
    k.state["sessions"].append(session)
    point = take_point(k, project_id, "session-start", None)
    session["recoveryPoint"] = {"fileName": point["fileName"], "takenAt": point["takenAt"]}
    session["recoveryPointId"] = point["id"]
    return session


def _public_window(k: GuardKernel, window: dict[str, Any]) -> dict[str, Any]:
    return next(i for i in k.instances_view() if i["id"] == window["id"])


def _start_max(k: GuardKernel) -> None:
    """3ds Max starts: its windows come back as they were, connected."""
    k.state["maxRunning"] = True
    for window in k.state["maxWindows"]:
        window["state"] = "connected"
    for status in k.state["maxStatus"].values():
        status["busyText"] = None
    controls = stand_in(k)
    if controls is not None:
        controls.set_running(True)


@rpc("max.status")
def max_status(k: GuardKernel, project_id: str) -> Any:
    return k.reply(lambda: k.max_status_view(project_id))


@rpc("max.instances")
def max_instances(k: GuardKernel) -> Any:
    return k.reply(k.instances_view)


@rpc("max.openScenes")
def max_open_scenes(k: GuardKernel) -> Any:
    return k.reply(
        lambda: [
            {"fileName": w["fileName"], "path": w["path"]}
            for w in k.instances_view()
            if w["fileName"] and w["path"] and w["inProject"] and w["attachedToProjectId"] is None and w["openElsewhere"] is None
        ]
    )


@rpc("max.attach")
def max_attach(k: GuardKernel, project_id: str, file_name: str, options: dict[str, Any] | None = None) -> Any:
    def run() -> Any:
        project = k.require_not_archived(project_id)
        window = _window_of(k, file_name)
        if window is None:
            k.fail("not-found", f"{js_string(file_name)} is not open in 3ds Max.")
        assert window is not None
        if project.get("attachedScene"):
            k.fail("invalid-state", f"Detach {project['attachedScene']['fileName']} first.")
        owner = window.get("attachedToProjectId")
        if owner and owner != project_id:
            other = k.project(owner)
            k.fail("invalid-state", f"{js_string(file_name)} is attached to {other['name']}. Detach it there first.")
        elsewhere = window.get("openElsewhere")
        if elsewhere:
            k.fail(
                "scene-open-elsewhere",
                f"{elsewhere['person']['name']} has {js_string(file_name)} open on {elsewhere['workstation']}. "
                "Two Seats do not change one scene at the same time.",
            )
        if not _in_this_project(k, project_id, file_name):
            if not js_truthy((options or {}).get("linkScene")):
                k.fail("scene-not-in-project", f"{js_string(file_name)} is not part of {project['name']}. Link it to the Project first.")
            path = window.get("path")
            k.state["explorer"].append(
                {
                    "id": k.store.next_id("other", "ex"),
                    "projectId": project_id,
                    "section": "scenes",
                    "name": file_name,
                    "path": path if path is not None else file_name,
                    "type": "max",
                    "sizeBytes": max(1, window["objectCount"]) * 256 * 1024,
                    "modifiedAt": k.now(),
                    "media": None,
                    "note": "Linked from where it is; not copied",
                }
            )
        path = window.get("path")
        project["attachedScene"] = {
            "fileName": file_name,
            "path": path if path is not None else file_name,
            "maxVersion": window["maxVersion"],
            "renderer": window["renderer"],
        }
        project["objectCount"] = window["objectCount"]
        window["attachedToProjectId"] = project_id
        status = k.state["maxStatus"][project_id]
        status["selection"] = {"count": 0, "names": []}
        status["busyText"] = None
        status["interrupted"] = False
        controls = stand_in(k)
        if controls is not None:
            # The sample's rule: attaching starts with nothing selected. The stand-in's selection follows it.
            controls.attached(window["id"])
        _set_explorer_attached(k, project_id, file_name)
        session = start_session(k, project_id)
        point = session.get("recoveryPoint") or {}
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "session",
                "summary": f"Attached {js_string(file_name)}. A new session started with Recovery Point {js_string(point.get('fileName', UNDEFINED))}.",
                "person": k.person()["name"],
            }
        )
        k.touch(project_id, f"{js_string(file_name)} is now the Attached Scene")
        k.store.emit(["max", "projects", "explorer", "session", "recovery", "history", "scene"], project_id)
        return k.max_status_view(project_id)

    return k.reply(run)


@rpc("max.detach")
def max_detach(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        project = k.project(project_id)
        refuse_while_applying(k, project_id, "detach the scene")
        if not project.get("attachedScene"):
            k.fail("invalid-state", f"{project['name']} has no Attached Scene.")
        file_name = project["attachedScene"]["fileName"]
        old = k.session(project_id)
        dropped = len(old["standingApprovals"])
        k.state["sessions"] = [s for s in k.state["sessions"] if s["projectId"] != project_id]
        k.state["sessions"].append(_new_session(k, project_id))
        window = _attached_window(k, project_id)
        if window is not None:
            window["attachedToProjectId"] = None
        project["attachedScene"] = None
        project["objectCount"] = None
        status = k.state["maxStatus"][project_id]
        status["selection"] = {"count": 0, "names": []}
        status["busyText"] = None
        status["interrupted"] = False
        status["sceneLock"] = None
        _set_explorer_attached(k, project_id, None)
        were = "was" if dropped == 1 else "were"
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "session",
                "summary": f"Detached {file_name}. The session ended; {plural(dropped, 'Standing Approval')} {were} dropped.",
                "person": k.person()["name"],
            }
        )
        k.touch(project_id, f"{file_name} was detached")
        k.store.emit(["max", "projects", "explorer", "session", "history", "changes", "scene"], project_id)
        return k.max_status_view(project_id)

    return k.reply(run)


@rpc("max.launch")
def max_launch(k: GuardKernel, project_id: str, explorer_item_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        item = next((e for e in k.state["explorer"] if e["id"] == explorer_item_id and e["projectId"] == project_id), None)
        if item is None:
            k.fail("not-found", f"There is no file {js_string(explorer_item_id)} in this Project.")
        assert item is not None
        if item["type"] != "max":
            k.fail("invalid-input", f"{item['name']} is not a 3ds Max scene.")
        # With 3ds Max closed, opening a scene starts it: its windows come back as they were, connected. An
        # interrupted session stays interrupted until the person resumes it.
        started = not k.state["maxRunning"]
        if started:
            _start_max(k)
            back = next((w for w in k.state["maxWindows"] if w.get("fileName") == item["name"]), None)
            if back is not None:
                k.store.emit(["max", "projects", "changes", "library"], project_id)
                return _public_window(k, back)
        window = {
            "id": k.store.next_id("other", "mw"),
            "maxVersion": "3ds Max 2026.3",
            "fileName": item["name"],
            "path": item["path"],
            "state": "connected",
            "inProject": True,
            "attachedToProjectId": None,
            "openElsewhere": None,
            "objectCount": max(1, round(item["sizeBytes"] / (256 * 1024))),
            "renderer": "V-Ray 7",
        }
        k.state["maxWindows"].append(window)
        controls = stand_in(k)
        if controls is not None:
            controls.launched(window)
        elif k.max_link is not None:
            # [box] Stage 0 A3: a window opened through the carrier answers under the carrier's own instance id.
            k.max_link.launch(item["path"])
        k.store.emit(["max", "projects", "changes", "library"] if started else ["max"], project_id)
        return _public_window(k, window)

    return k.reply(run)


# ---------------------------------------------------------------- sessions
@rpc("session.get")
def session_get(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        return k.session(project_id)

    return k.reply(run)


@rpc("session.revokeStandingApproval")
def session_revoke_standing_approval(k: GuardKernel, approval_id: str) -> Any:
    def run() -> Any:
        found = next((s for s in k.state["sessions"] if any(sa["id"] == approval_id for sa in s["standingApprovals"])), None)
        if found is None:
            k.fail("not-found", f"There is no Standing Approval {js_string(approval_id)}.")
        assert found is not None
        approval = next(sa for sa in found["standingApprovals"] if sa["id"] == approval_id)
        found["standingApprovals"] = [sa for sa in found["standingApprovals"] if sa["id"] != approval_id]
        k.store.append_history(
            {
                "projectId": found["projectId"],
                "kind": "standing-approval",
                "summary": f"Revoked the Standing Approval for {CHANGE_KIND_LABELS.get(approval['kind'], 'undefined')} on {approval['group']['name']}.",
                "person": k.person()["name"],
            }
        )
        k.store.emit(["session", "history"], found["projectId"])
        return found

    return k.reply(run)


@rpc("session.end")
def session_end(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        old = k.session(project_id)
        dropped = len(old["standingApprovals"])
        following = _new_session(k, project_id)
        k.state["sessions"] = [s for s in k.state["sessions"] if s["projectId"] != project_id]
        k.state["sessions"].append(following)
        k.state["maxStatus"][project_id]["interrupted"] = False
        were = "1 Standing Approval was" if dropped == 1 else f"{dropped} Standing Approvals were"
        k.store.append_history(
            {"projectId": project_id, "kind": "session", "summary": f"Ended the session. {were} dropped.", "person": k.person()["name"]}
        )
        k.store.emit(["session", "history", "max"], project_id)
        return following

    return k.reply(run)


@rpc("session.resume")
def session_resume(k: GuardKernel, project_id: str) -> Any:
    def run() -> Any:
        project = k.require_not_archived(project_id)
        if not project.get("attachedScene"):
            k.fail("invalid-state", f"{project['name']} has no Attached Scene.")
        status = k.state["maxStatus"][project_id]
        if not status.get("interrupted"):
            k.fail("invalid-state", f"The session on {project['name']} was not interrupted.")
        k.require_max(project_id)
        status["interrupted"] = False
        following = start_session(k, project_id)
        point = following.get("recoveryPoint") or {}
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "session",
                "summary": "Resumed after the interruption: a new session with no Standing Approvals, and Recovery Point "
                f"{js_string(point.get('fileName', UNDEFINED))}.",
                "person": k.person()["name"],
            }
        )
        k.store.emit(["session", "history", "max", "recovery"], project_id)
        return following

    return k.reply(run)


# ---------------------------------------------------------------- the stand-in's controls (demo.*)
@rpc("demo.setMaxConnection")
def demo_set_max_connection(k: GuardKernel, project_id: str, connection: str) -> Any:
    def run() -> Any:
        k.project(project_id)
        window = _attached_window(k, project_id)
        if window is None:
            k.fail("invalid-state", "No 3ds Max window is attached to this Project.")
        assert window is not None
        if connection not in MAX_STATES:
            k.fail("invalid-input", "3ds Max is connected, busy, waiting on a dialog or not responding: name one of those.")
        controls = stand_in(k)
        if controls is not None:
            controls.set_connection(project_id, window["id"], connection)
        window["state"] = connection
        status = k.state["maxStatus"][project_id]
        status["busyText"] = (status.get("busyText") or BUSY_TEXT) if connection == "busy" else None
        if connection == "not-responding":
            interrupt(k, [project_id], "3ds Max stopped responding.")
        k.store.emit(["max", "projects", "changes"], project_id)
        return k.max_status_view(project_id)

    return k.reply(run)


@rpc("demo.setMaxRunning")
def demo_set_max_running(k: GuardKernel, running: bool) -> Any:
    if not isinstance(running, bool):
        k.fail("invalid-input", "Say whether 3ds Max runs: true or false.")
    if running == k.state["maxRunning"]:
        return UNDEFINED
    if not running:
        controls = stand_in(k)
        if controls is not None:
            controls.set_running(False)
        k.state["maxRunning"] = False
        interrupt(k, [p["id"] for p in k.state["projects"] if p.get("attachedScene")], "3ds Max closed.")
    else:
        _start_max(k)
    k.store.emit(["max", "projects", "changes", "library"])
    return UNDEFINED


@rpc("demo.disturbLockedObject")
def demo_disturb_locked_object(k: GuardKernel, project_id: str) -> Any:
    objects = [o for o in k.objects(project_id) if o["locked"]]
    target = next((o for o in objects if o["name"] == "Podium_Wall_East"), objects[0] if objects else None)
    if target is None:
        k.fail("invalid-state", "This Project has no locked object to move.")
    assert target is not None
    # Marked in the order of writes, so restoring a Recovery Point taken before it puts the object back.
    position = target["props"].get("Position")
    k.record_scene_edit(
        {"projectId": project_id, "kind": "write", "objectId": target["id"], "property": "Position", "before": position if position is not None else ""}
    )
    controls = stand_in(k)
    if controls is not None:
        # A hand edit in 3ds Max: the stand-in moves it a little, outside any undo group.
        controls.disturb(project_id, k.attached_instance(project_id), target["id"])
    else:
        _disturb_last_read(k, project_id, target["id"], position)
    k.store.emit(["locked-set", "scene"], project_id)
    return UNDEFINED


def _disturb_last_read(k: GuardKernel, project_id: str, object_id: str, position: str | None) -> None:
    """With no stand-in, the scene last read is all there is: the sample's own move, five units along x."""
    parts = []
    for part in (position if position is not None else "0, 0, 0").split(","):
        try:
            parts.append(float(part.strip()) if part.strip() else 0.0)
        except ValueError:
            parts.append(0.0)
    x, y, z = (parts + [0.0, 0.0, 0.0])[:3]
    for row in k._scene_cache.get(project_id, []):
        if row.get("id") == object_id:
            row["props"]["Position"] = f"{js_string(x + 5)}, {js_string(y)}, {js_string(z)}"


@rpc("demo.setSceneLock")
def demo_set_scene_lock(k: GuardKernel, project_id: str, on: bool) -> Any:
    def run() -> Any:
        k.project(project_id)
        k.state["maxStatus"][project_id]["sceneLock"] = (
            {"person": dict(DEV), "workstation": "WS-02", "since": k.now()} if js_truthy(on) else None
        )
        k.store.emit(["max"], project_id)
        return k.max_status_view(project_id)

    return k.reply(run)


__all__ = [
    "BUSY_TEXT",
    "MAX_STATES",
    "STAND_IN",
    "StandInControls",
    "call_max",
    "error_code",
    "interrupt",
    "not_free_reason",
    "reachable_instance",
    "read_selection",
    "refuse_while_applying",
    "selection_names",
    "stand_in",
    "start_session",
    "take_point",
]
