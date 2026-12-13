"""Recovery Points (rule RP): a port of app/src/guard/sample/core/recovery.ts.

At most five per Project, kept beside the scene in `_sthyra_recovery`. Restoring one is a Change at the strictest
setting, made by a person; what it discards is worked out again when it runs, on live state.

What real infrastructure changes:
- A point is a real file: a copy of the scene file when 3ds Max says the scene is not changed since it was saved
  (`scene.dirty`), else a copy saved from 3ds Max (`scene.save-copy`). `method` and `sizeBytes` say which and how
  big. In test mode the stand-in never writes its scene files back, so the file on disk is not the scene even when
  3ds Max says it is unchanged: there a point is always saved from 3ds Max.
- A point dropped from the five, or taken for a step that never ran, has its file removed.
- Restoring copies the point's file over the scene file and opens it again in 3ds Max, after a point of the present
  state. What the sample did by writing values back (the Changes discarded, the objects added, the hand edits) is
  done by the file; the Guard's own bookkeeping (Change states, the scene edits, the object counts, what a
  before-restore point brings back) is the sample's.
- The world's seeded points have no file. On the stand-in one is made when such a point is restored: the scene now,
  with everything since the point taken back from the Guard's records, newest first (`file_from_records`), which is
  what the sample's restore did by writing values back.

Departures: a session-start point that 3ds Max cannot make (the window is not free) is still listed, so the session
starts, and restoring it is refused with a plain sentence; any other point that cannot be made refuses the step it
stands before, and nothing is recorded. The preview's time is the Guard's local time. A Reverse holds its Change
`applying` while it writes (core/apply.py `claim`), so a restore or a new point waits for it, with its own sentence.
"""

from __future__ import annotations

import functools
import os
import re
import shutil
import tempfile
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..clock import ms_from_iso
from ..errors import GuardError
from ..registry import rpc
from .max_area import call_max, error_code, not_free_reason
from .rules import fingerprint_difference
from .scene_values import ValueProblem, parse_vector
from .text import js_string, plural

if TYPE_CHECKING:
    from ..kernel import GuardKernel

KEEP = 5
MB = 1024 * 1024
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_RECOVERY_NUMBER = re.compile(r"_recovery_(\d+)\.max$", re.IGNORECASE)
TRANSFORM_PROPS = {"Position": "position", "Rotation": "rotation", "Scale": "scale"}


def _unconfirmed(k: GuardKernel, project_id: str | None = None) -> None:
    """Settles a Change whose write 3ds Max never confirmed, once 3ds Max answers again (core/apply.py)."""
    from .apply import resolve_unconfirmed

    resolve_unconfirmed(k, project_id)


# ---------------------------------------------------------------- order
def before(k: GuardKernel, a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Whether `a` came before `b`: by the order of writes the Guard recorded when both have one (a point when it was
    taken, a Change when it wrote), and by time only for seeded records."""
    sequence = k.state["sequence"]
    sa = sequence.get(a["id"])
    sb = sequence.get(b["id"])
    if sa is not None and sb is not None:
        return sa < sb
    if a["at"] != b["at"]:
        return a["at"] < b["at"]
    return (sa or 0) < (sb or 0)


def point_key(p: dict[str, Any]) -> dict[str, Any]:
    return {"id": p["id"], "at": p["takenAt"]}


def applied_key(c: dict[str, Any]) -> dict[str, Any]:
    return {"id": c["id"], "at": c.get("decidedAt") or c["createdAt"]}


def applying_change(k: GuardKernel, project_id: str) -> dict[str, Any] | None:
    """The Change of the Project being applied now, if any."""
    return next((c for c in k.state["changes"] if c["projectId"] == project_id and c["state"] == "applying"), None)


def refuse_while_applying(k: GuardKernel, project_id: str, what: str) -> None:
    """Refuses a step that would pull the scene from under a Change being applied."""
    _unconfirmed(k, project_id)
    change = applying_change(k, project_id)
    if change:
        if _reversing(k, change):
            k.fail("invalid-state", f"{change['id']} is being reversed. Wait until it is reversed before you {what}.")
        k.fail("invalid-state", f"{change['id']} is being applied. Wait until it is applied before you {what}.")


def _reversing(k: GuardKernel, change: dict[str, Any]) -> bool:
    """Whether the Change is `applying` because a Reverse claimed it (core/apply.py `claim`)."""
    from .apply import UNCONFIRMED

    entry = (k.state["areas"].get(UNCONFIRMED) or {}).get(change["id"])
    return isinstance(entry, dict) and entry.get("reverse") is True


def require_same_scene(k: GuardKernel, project_id: str, record_name: str, scene_file_name: str) -> None:
    """Refuses a record of one scene being used on another: the record acts only on the scene it was made in."""
    project = k.project(project_id)
    attached = (project.get("attachedScene") or {}).get("fileName")
    if attached != scene_file_name:
        k.fail(
            "invalid-state",
            f"{record_name} belongs to {scene_file_name}, but the Attached Scene is {attached}. Attach {scene_file_name} to use it."
            if attached
            else f"{record_name} belongs to {scene_file_name}, and {project['name']} has no Attached Scene. "
            f"Attach {scene_file_name} to use it.",
        )


def points_of(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    """A Project's Recovery Points, newest first."""

    def order(a: dict[str, Any], b: dict[str, Any]) -> int:
        if before(k, point_key(a), point_key(b)):
            return 1
        if before(k, point_key(b), point_key(a)):
            return -1
        return 0

    return sorted((p for p in k.state["recoveryPoints"] if p["projectId"] == project_id), key=functools.cmp_to_key(order))


def point_or_throw(k: GuardKernel, id: Any) -> dict[str, Any]:
    point = next((p for p in k.state["recoveryPoints"] if p["id"] == id), None)
    if point is None:
        k.fail("not-found", f"There is no Recovery Point {js_string(id)}.")
    assert point is not None
    return point


def newest_point_before(k: GuardKernel, project_id: str, change: dict[str, Any]) -> dict[str, Any] | None:
    """The newest point of the Change's scene taken before the Change wrote: the one to offer when its write cannot
    be taken back otherwise."""
    for point in points_of(k, project_id):
        if point["sceneFileName"] == change["sceneFileName"] and before(k, point_key(point), applied_key(change)):
            return point
    return None


# ---------------------------------------------------------------- the files
def point_file(k: GuardKernel, point: dict[str, Any]) -> Path:
    """Where a point's file is: `<scene folder>/_sthyra_recovery/<file name>`."""
    project = k.project(point["projectId"])
    return k.stores.recovery(k.state_files.scene_folder_of(project, point)).file_of(point)


def _remove_file(k: GuardKernel, point: dict[str, Any]) -> None:
    try:
        point_file(k, point).unlink()
    except (FileNotFoundError, ValueError, GuardError):
        pass


def _copy_atomically(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=target.parent)
    os.close(fd)
    try:
        shutil.copyfile(source, temp)
        with open(temp, "rb+") as handle:
            os.fsync(handle.fileno())
        os.replace(temp, target)
    except BaseException:
        try:
            os.unlink(temp)
        except FileNotFoundError:
            pass
        raise


def scene_path(k: GuardKernel, project_id: str) -> Path | None:
    """The file of the scene 3ds Max holds for the Project, as 3ds Max reports it."""
    summary = call_max(k, project_id, "scene.summary", {})
    path = ((summary or {}).get("value") or {}).get("path") if summary is not None and summary.get("ok") else None
    return Path(path) if isinstance(path, str) and path else None


def _max_reason(k: GuardKernel, project_id: str, result: dict[str, Any] | None) -> str:
    code = error_code(result) or "failed"
    free = not_free_reason(k, project_id, code)
    if free is not None:
        return free["reason"]
    error = (result or {}).get("error") or {}
    message = error.get("message") if isinstance(error, dict) else None
    return message if isinstance(message, str) and message else "3ds Max did not save it."


def _make_file(k: GuardKernel, project_id: str, target: Path) -> str:
    """Makes a point's file from the scene 3ds Max holds now. Answers the method; raises GuardError when it cannot."""
    target.parent.mkdir(parents=True, exist_ok=True)
    path = scene_path(k, project_id)
    dirty = call_max(k, project_id, "scene.dirty", {})
    unchanged = dirty is not None and dirty.get("ok") and (dirty.get("value") or {}).get("dirty") is False
    if unchanged and path is not None and path.is_file() and k.config.mode != "test":
        _copy_atomically(path, target)
        return "file-copy"
    fd, temp = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".saving", dir=target.parent)
    os.close(fd)
    try:
        # [box] Stage 0 question 2: how long `scene.save-copy` takes on a 900 MB scene, and that it leaves the scene
        # open and its undo steps as they were.
        result = call_max(k, project_id, "scene.save-copy", {"dest": temp})
        if result is None or not result.get("ok") or not Path(temp).is_file():
            raise GuardError("max-unavailable", _max_reason(k, project_id, result))
        os.replace(temp, target)
    finally:
        try:
            os.unlink(temp)
        except FileNotFoundError:
            pass
    return "saved-from-max"


# ---------------------------------------------------------------- keeping five
def _prune(k: GuardKernel, project_id: str, protect_id: str | None) -> None:
    """Drops the oldest beyond five. A point being restored is never the one dropped, and neither is a point a Free
    Script is waiting on (its Change is applying or waiting for Keep or Reverse): those are kept beside the five.
    A session that named a dropped point no longer names it."""

    def waited_on(p: dict[str, Any]) -> bool:
        return p.get("changeId") is not None and any(
            c["id"] == p["changeId"] and c["state"] in ("awaiting-verdict", "applying") for c in k.state["changes"]
        )

    others = [p for p in points_of(k, project_id) if not waited_on(p)]
    excess = len(others) - KEEP
    for point in reversed(others):
        if excess <= 0:
            break
        if point["id"] == protect_id:
            continue
        k.state["recoveryPoints"] = [p for p in k.state["recoveryPoints"] if p["id"] != point["id"]]
        _remove_file(k, point)
        for session in k.state["sessions"]:
            if session.get("recoveryPointId") != point["id"]:
                continue
            session["recoveryPointId"] = None
            session["recoveryPoint"] = None
            k.store.emit(["session"], session["projectId"])
        excess -= 1


def prune_points(k: GuardKernel, project_id: str) -> None:
    """Prunes a Project's points to the five kept (and the ones a Free Script waits on)."""
    _prune(k, project_id, None)
    k.store.emit(["recovery"], project_id)


def drop_point(k: GuardKernel, point_id: str) -> None:
    """Removes a point that was taken for a step that never ran, and its file, so the list is as it was before."""
    point = next((p for p in k.state["recoveryPoints"] if p["id"] == point_id), None)
    if point is None:
        return
    k.state["recoveryPoints"] = [p for p in k.state["recoveryPoints"] if p["id"] != point_id]
    k.state["sequence"].pop(point_id, None)
    _remove_file(k, point)
    k.store.emit(["recovery"], point["projectId"])


def take_point(
    k: GuardKernel,
    project_id: str,
    reason: str,
    change_id: str | None,
    protect_id: str | None = None,
    *,
    prune: bool = True,
) -> dict[str, Any]:
    """Takes a Recovery Point of the Project's Attached Scene. The caller has checked the scene and 3ds Max. With
    `prune=False` nothing is pruned yet: the caller prunes once the step the point stands before has run."""
    project = k.project(project_id)
    scene = project.get("attachedScene")
    if not scene:
        k.fail("invalid-state", f"{project['name']} has no Attached Scene, so there is nothing to take a Recovery Point of.")
    if reason == "session-start":
        # 3ds Max is there again: a Change it never confirmed is settled first.
        _unconfirmed(k, project_id)
    base = re.sub(r"\.max$", "", scene["fileName"], flags=re.IGNORECASE)
    numbers = []
    for p in k.state["recoveryPoints"]:
        if p["projectId"] != project_id:
            continue
        found = _RECOVERY_NUMBER.search(p["fileName"])
        numbers.append(int(found.group(1)) if found else 0)
    n = max([0, *numbers]) + 1
    path: str = scene["path"]
    explorer_size = next(
        (e["sizeBytes"] for e in k.state["explorer"] if e["projectId"] == project_id and e["name"] == scene["fileName"]),
        None,
    )
    point = {
        "id": k.store.next_id("other", "rp"),
        "projectId": project_id,
        "sceneFileName": scene["fileName"],
        "fileName": f"{base}_recovery_{n:02d}.max",
        "folder": f"{path[: max(0, path.rfind(chr(92)))]}\\_sthyra_recovery",
        "takenAt": k.now(),
        "takenBy": k.person()["name"],
        "sizeBytes": explorer_size if explorer_size is not None else 900 * MB,
        "changeId": change_id,
        "reason": reason,
        "method": "file-copy" if reason == "session-start" else "saved-from-max",
    }
    target = point_file(k, point)
    try:
        point["method"] = _make_file(k, project_id, target)
        point["sizeBytes"] = target.stat().st_size
    except GuardError as error:
        if reason != "session-start":
            raise GuardError(
                "max-unavailable",
                f"A Recovery Point of {scene['fileName']} could not be taken: {error.message.rstrip('.')}. Nothing was changed.",
            ) from None
    k.state["recoveryPoints"].append(point)
    k.mark(point["id"])
    if prune:
        _prune(k, project_id, protect_id)
    k.store.emit(["recovery"], project_id)
    return point


# ---------------------------------------------------------------- what a restore discards
def discarded(k: GuardKernel, point: dict[str, Any]) -> list[dict[str, Any]]:
    """The Changes of that scene applied after the point and still in it, newest first."""
    found = [
        c
        for c in k.state["changes"]
        if c["projectId"] == point["projectId"]
        and c["sceneFileName"] == point["sceneFileName"]
        and c["state"] in ("awaiting-verdict", "kept")
        and before(k, point_key(point), applied_key(c))
    ]
    return sorted(found, key=functools.cmp_to_key(lambda a, b: 1 if before(k, applied_key(a), applied_key(b)) else -1))


def compare_locked_set(k: GuardKernel, project_id: str) -> list[dict[str, str]]:
    """Compares every locked object with its fingerprint, now."""
    out = []
    for o in k.objects(project_id):
        if not o["locked"]:
            continue
        what = fingerprint_difference(o)
        if what:
            out.append({"objectId": o["id"], "objectName": o["name"], "what": what})
    return out


def _taken_out(k: GuardKernel) -> dict[str, Any]:
    """What a restore took out, kept against the point taken just before it, so restoring that point brings it back."""
    return k.area("restoreTakenOut", dict)


def _count_by(k: GuardKernel, project_id: str, delta: int) -> None:
    """The window's object count follows the Project's, so attaching again keeps them in step."""
    project = k.project(project_id)
    if project.get("objectCount") is not None:
        project["objectCount"] += delta
    window = next((w for w in k.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)
    if window is not None:
        window["objectCount"] = window.get("objectCount", 0) + delta


def _brings_back_note(k: GuardKernel, point: dict[str, Any]) -> str:
    """What restoring a before-restore point brings back: what the restore after it took out."""
    back = _taken_out(k).get(point["id"])
    if not back:
        return ""
    changes = [c["id"] for c in back["changes"]]
    objects = len([e for e in back["edits"] if e["kind"] == "add"])
    parts = []
    if changes:
        parts.append(", ".join(changes))
    if objects:
        parts.append(plural(objects, "object"))
    if any(e["kind"] == "write" for e in back["edits"]):
        parts.append("the values written outside any Change")
    if not parts:
        return ""
    return f" Restoring it brings back what the restore of {back['restoredFileName']} took out: {', and '.join(parts)}."


def format_date_time(iso: str) -> str:
    """"9 Dec 2026, 10:00", in the Guard's local time."""
    d = datetime.fromtimestamp(ms_from_iso(iso) / 1000)
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}, {d.hour:02d}:{d.minute:02d}"


def _preview(k: GuardKernel, point: dict[str, Any]) -> dict[str, Any]:
    return {
        "point": point,
        "changes": [{"id": c["id"], "title": c["title"], "state": c["state"]} for c in discarded(k, point)],
        "standingApprovals": len(k.session(point["projectId"])["standingApprovals"]),
        "ownWorkNote": f"Anything done in 3ds Max since {format_date_time(point['takenAt'])}, by a person or by Sthyra OS, "
        f"is discarded.{_brings_back_note(k, point)}",
    }


# ---------------------------------------------------------------- putting a point's file back
def _reopen(k: GuardKernel, project_id: str, path: Path) -> dict[str, Any] | None:
    """Opens the scene file again in the Project's 3ds Max. None when it is open again; else the failed answer."""
    link = k.max_link
    standin = getattr(link, "standin", None)
    window_id = k.attached_instance(project_id)
    if standin is not None and window_id is not None and hasattr(link, "standin_id"):
        # The stand-in reads the file as it does when its window starts. Its own `scene.open` would name the scene
        # after its file, which on the stand-in is the window's id, not the scene's name.
        try:
            standin.scene(link.standin_id(window_id))._read_file(path)  # type: ignore[union-attr]
        except Exception:
            return {"ok": False, "error": {"code": "failed", "message": "The scene file could not be opened again."}}
        return None
    # [box] Stage 0 question 2: that 3ds Max opens the scene file again after it was replaced on disk, with no dialog.
    result = call_max(k, project_id, "scene.open", {"path": str(path)})
    return None if result is not None and result.get("ok") else (result or {"ok": False, "error": {"code": "gone"}})


def _put_file_back(k: GuardKernel, project_id: str, source: Path, target: Path, fallback: Path) -> None:
    """The point's file over the scene file, opened again. On failure the present state (`fallback`) goes back."""
    _copy_atomically(source, target)
    failed = _reopen(k, project_id, target)
    if failed is None:
        return
    _copy_atomically(fallback, target)
    _reopen(k, project_id, target)
    raise GuardError("max-unavailable", f"3ds Max could not open the restored scene: {_max_reason(k, project_id, failed).rstrip('.')}. "
                     "The scene is as it was.")


# ---------------------------------------------------------------- the methods
@rpc("recovery.list")
def recovery_list(k: GuardKernel, project_id: Any) -> Any:
    def run() -> Any:
        k.project(project_id)
        return points_of(k, project_id)

    return k.reply(run)


@rpc("recovery.take")
def recovery_take(k: GuardKernel, project_id: Any) -> Any:
    def run() -> Any:
        project = k.require_not_archived(project_id)
        refuse_while_applying(k, project_id, "take a Recovery Point")
        if not project.get("attachedScene"):
            k.fail("invalid-state", f"{project['name']} has no Attached Scene, so there is nothing to take a Recovery Point of.")
        k.require_max(project_id)
        point = take_point(k, project_id, "by-person", None)
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "recovery-point",
                "summary": f"Took Recovery Point {point['fileName']} of {point['sceneFileName']}.",
                "person": k.person()["name"],
            }
        )
        k.store.emit(["recovery", "history"], project_id)
        return point

    return k.reply(run)


@rpc("recovery.preview")
def recovery_preview(k: GuardKernel, recovery_point_id: Any) -> Any:
    return k.reply(lambda: _preview(k, point_or_throw(k, recovery_point_id)))


@rpc("recovery.restore")
def recovery_restore(k: GuardKernel, recovery_point_id: Any, options: Any = None) -> Any:
    def run() -> Any:
        point = point_or_throw(k, recovery_point_id)
        project_id = point["projectId"]
        project = k.require_not_archived(project_id)
        if not (isinstance(options, dict) and options.get("confirm") is True):
            k.fail("confirmation-needed", f"Restoring {point['fileName']} discards work done since it was taken. Confirm to restore it.")
        refuse_while_applying(k, project_id, "restore a Recovery Point")
        k.require_max(project_id)
        require_same_scene(k, project_id, point["fileName"], point["sceneFileName"])
        source = point_file(k, point)
        if not source.is_file() and not file_from_records(k, point, source):
            k.fail(
                "invalid-state",
                f"The file of {point['fileName']} was not made (3ds Max was not free when it was taken), so it cannot be "
                "restored. Nothing was changed.",
            )
        target = scene_path(k, project_id)
        if target is None:
            k.fail("max-unavailable", "3ds Max did not say where the scene file is, so nothing was restored.")
        assert target is not None
        person = k.person()
        state = k.state

        # What is in the scene now, read before anything changes: the objects, and the values the edits wrote.
        present = {o["id"]: o for o in k.objects(project_id)}
        point_seq = state["sequence"].get(point["id"], 0)
        back = _taken_out(k).get(point["id"])
        before_restore = take_point(k, project_id, "before-restore", None, point["id"])
        undone = discarded(k, point)
        edits = [e for e in k.scene_edits() if e["projectId"] == project_id and e["seq"] > point_seq]

        # The file: the point's over the scene's, opened again. The point just taken holds the present state.
        try:
            _put_file_back(k, project_id, source, target, point_file(k, before_restore))
        except GuardError:
            drop_point(k, before_restore["id"])
            raise

        # Everything since the restored point, newest first: the Changes applied since, and the scene edits made
        # outside any Change (objects added, the disturbance). The file took them out; the Guard records it.
        out: dict[str, Any] = {"restoredFileName": point["fileName"], "changes": [], "edits": []}

        def undo_change(change: dict[str, Any]) -> None:
            out["changes"].append({"id": change["id"], "state": change["state"], "verdictAt": change.get("verdictAt")})
            change["state"] = "reversed"
            change["reversedVia"] = "recovery-point"
            change["verdictAt"] = k.now()
            k.sync_tasks(change)

        def undo_edit(edit: dict[str, Any]) -> None:
            if edit["kind"] == "write":
                found = present.get(edit["objectId"])
                if found is not None:
                    value = found["props"].get(edit["property"])
                    out["edits"].append(
                        {
                            "kind": "write",
                            "objectId": edit["objectId"],
                            "property": edit["property"],
                            "value": value if value is not None else "",
                            "before": edit.get("before"),
                        }
                    )
                return
            if edit["objectId"] not in present:
                return
            out["edits"].append({"kind": "add", "objectId": edit["objectId"], "name": present[edit["objectId"]].get("name")})
            _count_by(k, project_id, -1)

        steps = [(state["sequence"].get(c["id"], 0), "change", c) for c in undone] + [(e["seq"], "edit", e) for e in edits]
        for _, what, item in sorted(steps, key=lambda s: -s[0]):
            undo_change(item) if what == "change" else undo_edit(item)
        gone_edits = {id(e) for e in edits}
        kept_edits = [e for e in k.scene_edits() if id(e) not in gone_edits]
        k.scene_edits()[:] = kept_edits
        _taken_out(k)[before_restore["id"]] = out

        # A before-restore point brings back what the restore after it took out, oldest first, placed just before the
        # point in the order of writes: an older restore takes it out again, restoring this point again does not.
        brought_back: list[dict[str, Any]] = []
        if back:
            _taken_out(k).pop(point["id"], None)
            seq = point_seq - 0.5
            step = 0.5 / (len(back["changes"]) + len(back["edits"]) + 1)
            for entry in reversed(back["edits"]):
                seq += step
                if entry["kind"] == "add":
                    if entry["objectId"] not in present:
                        _count_by(k, project_id, 1)
                    k.scene_edits().append({"projectId": project_id, "kind": "add", "objectId": entry["objectId"], "seq": seq})
                else:
                    k.scene_edits().append(
                        {
                            "projectId": project_id,
                            "kind": "write",
                            "objectId": entry["objectId"],
                            "property": entry["property"],
                            "before": entry.get("before"),
                            "seq": seq,
                        }
                    )
            for saved in reversed(back["changes"]):
                change = next((c for c in state["changes"] if c["id"] == saved["id"]), None)
                if change is None or change["state"] != "reversed" or change.get("reversedVia") != "recovery-point":
                    continue
                seq += step
                state["sequence"][change["id"]] = seq
                change["state"] = saved["state"]
                change["reversedVia"] = None
                change["verdictAt"] = saved.get("verdictAt")
                k.sync_tasks(change)
                brought_back.append(change)
            k.scene_edits().sort(key=lambda e: e["seq"])

        session = k.session(project_id)
        dropped = len(session["standingApprovals"])
        session["standingApprovals"] = []

        meta = state["lockedSets"].get(project_id)
        if meta:
            meta["lastCheckedAt"] = k.now()
            meta["lastCheckResult"] = "differs" if compare_locked_set(k, project_id) else "unchanged"

        count = plural(len(undone), "Change")
        verb = "is" if len(undone) == 1 else "are"
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "recovery-point",
                "summary": f"Took Recovery Point {before_restore['fileName']} before restoring {point['fileName']}.",
                "person": person["name"],
                "level": "change",
            }
        )
        listed = f": {', '.join(c['id'] for c in undone)}" if undone else ""
        back_in = f" Back in the scene: {', '.join(c['id'] for c in brought_back)}." if brought_back else ""
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "recovery-point",
                "summary": f"Restored Recovery Point {point['fileName']}. {count} {verb} no longer in the scene{listed}.{back_in}",
                "person": person["name"],
                "level": "change",
            }
        )
        scene = (project.get("attachedScene") or {}).get("fileName") or point["sceneFileName"]
        dropped_text = (
            f", and {plural(dropped, 'Standing Approval')} {'was' if dropped == 1 else 'were'} dropped" if dropped else ""
        )
        k.say(
            project_id,
            {"kind": "guard"},
            [
                {
                    "type": "notice",
                    "tone": "warning",
                    "text": f"Restored {point['fileName']} in {scene}. {count} {verb} no longer in the scene{dropped_text}. "
                    f"A Recovery Point of the state before the restore is {before_restore['fileName']}.",
                }
            ],
        )
        k.touch(project_id, f"Restored Recovery Point {point['fileName']}")
        k.store.emit(
            ["recovery", "changes", "conversation", "history", "tasks", "session", "max", "locked-set", "scene", "projects"],
            project_id,
        )
        from .decisions import notify_safely

        for change in [*undone, *brought_back]:
            notify_safely(k, change)
        return {"point": point, "beforeRestore": before_restore, "reversedChangeIds": [c["id"] for c in undone]}

    return k.reply(run)


# ---------------------------------------------------------------- the world's seeded points, on the stand-in
def _write_back(scene: Any, object_id: str, prop: str, value: Any) -> None:
    """One value put back into a stand-in scene that is not open anywhere: what the world says was there."""
    from sthyra_max.scene_api import ActionError

    if not isinstance(prop, str) or not isinstance(value, str):
        return
    try:
        scene.get_objects([object_id])
    except ActionError:
        return
    if prop == "Material":
        if value != "None":
            try:
                scene.material_details(value)
            except ActionError:
                scene.create_material(value, "Physical Material", {})
        scene.set_property([object_id], "Material", value)
    elif prop == "Layer":
        scene.set_layer([object_id], value)
    elif prop in TRANSFORM_PROPS:
        try:
            vector = parse_vector(value, prop)
        except ValueProblem:
            scene.set_property([object_id], prop, value)
            return
        given = {name: vector if name == prop else None for name in TRANSFORM_PROPS}
        scene.set_transform([object_id], given["Position"], given["Rotation"], given["Scale"])
    else:
        scene.set_property([object_id], prop, value)


def file_from_records(k: GuardKernel, point: dict[str, Any], target: Path) -> bool:
    """On the stand-in, the file of a point that has none (the world's seeded points): the scene 3ds Max holds now
    with everything since the point taken back from the Guard's records, newest first, as the sample's restore does.
    False when there is no stand-in scene to make it from."""
    link = k.max_link
    standin = getattr(link, "standin", None)
    window_id = k.attached_instance(point["projectId"])
    if standin is None or window_id is None or not hasattr(link, "has") or not hasattr(link, "standin_id"):
        return False
    if not link.has(window_id):  # type: ignore[union-attr]
        return False
    from sthyra_max.memory_scene import MemorySceneApi

    live = standin.scene(link.standin_id(window_id))  # type: ignore[union-attr]
    work = MemorySceneApi(data=live.to_dict(), pid=live.pid)
    point_seq = k.state["sequence"].get(point["id"], 0)
    edits = [e for e in k.scene_edits() if e["projectId"] == point["projectId"] and e["seq"] > point_seq]
    steps = [(k.state["sequence"].get(c["id"], 0), "change", c) for c in discarded(k, point)]
    steps += [(e["seq"], "edit", e) for e in edits]
    for _, what, item in sorted(steps, key=lambda s: -s[0]):
        if what == "edit":
            if item["kind"] == "add":
                work._objects.pop(item["objectId"], None)
            else:
                _write_back(work, item["objectId"], item.get("property"), item.get("before"))
            continue
        record = next((r for r in k.state["records"] if r["changeId"] == item["id"]), None)
        if record is not None:
            for entry in record["items"]:
                _write_back(work, entry["objectId"], entry["property"], entry["before"])
        else:
            for effect in reversed(k.state["scriptEffects"].get(item["id"]) or []):
                _write_back(work, effect["objectId"], effect["property"], effect["before"])
    target.parent.mkdir(parents=True, exist_ok=True)
    work.save_copy(str(target))
    return True


__all__ = [
    "KEEP",
    "applying_change",
    "before",
    "compare_locked_set",
    "discarded",
    "drop_point",
    "format_date_time",
    "newest_point_before",
    "point_file",
    "point_or_throw",
    "points_of",
    "prune_points",
    "refuse_while_applying",
    "require_same_scene",
    "scene_path",
    "file_from_records",
    "take_point",
]
