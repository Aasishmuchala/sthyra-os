"""Projects: list, create, bring in from a studio folder, and archive (rule AR).

A port of app/src/guard/sample/core/projects.ts (the projects area adds `update`, `folders`, `linkFolder`,
`unlinkFolder`, `duplicate` and `desk`). A new Project's `.sthyra/` folder is written by the state files after the
method: in the stand-in world on the Mac, in the Project's own folder with the carrier.

Departures from projects.ts, each because real infrastructure replaces sample state:
- A Project's spend is the month's: its spend lines are kept per month (`spend/<YYYY>-<MM>.json`), and `spendCents`
  is their sum, as in the sample world (the lines add up to the spend; every accepted Quote raises both). When the
  Guard is loaded, and on every read of spend here, a month with no lines yet starts at nothing spent.
- With the carrier, a new or brought-in Project's folder must be a full path: its `.sthyra/` is written there.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from ..clock import month_of
from ..jsonio import is_number
from ..registry import LOAD_ORDER, on_load, rpc
from .text import js_round, js_string, js_trim, percent_of_cap, spend_status

# Where the month the spend lines belong to is kept among the Guard's per-Guard values (`k.runtime`).
SPEND_MONTH = "spendMonth"


def slugify(name: str) -> str:
    slug = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", name.lower()))
    return slug or "project"


def unsettled_changes(k: Any, project_id: str) -> list[str]:
    """The Changes that stop a Project being archived: waiting for approval, applying, or waiting for Keep or Reverse."""
    return [
        c["id"]
        for c in k.state["changes"]
        if c["projectId"] == project_id and c["state"] in ("awaiting-approval", "applying", "awaiting-verdict")
    ]


def refresh_month_spend(k: Any) -> None:
    """Each Project's spend is the sum of this month's spend lines. A new month starts with no lines."""
    month = month_of(k.now())
    known = k.runtime.get(SPEND_MONTH)
    lines = k.state["spendLines"]
    if known is not None and tuple(known) != tuple(month):
        for project_id in list(lines):
            lines[project_id] = []
    k.runtime[SPEND_MONTH] = tuple(month)
    for project in k.state["projects"]:
        own = lines.setdefault(project["id"], [])
        project["spendCents"] = sum(line["cents"] for line in own if is_number(line.get("cents")))


@on_load(LOAD_ORDER["projects"])
def month_spend_on_load(k: Any) -> None:
    refresh_month_spend(k)


def _ensure_project_state(k: Any, project: dict[str, Any]) -> None:
    state = k.state
    pid = project["id"]
    state["spendLines"].setdefault(pid, [])
    state["maxStatus"].setdefault(
        pid,
        {
            "projectId": pid,
            "connection": "not-connected",
            "attachedScene": None,
            "selection": {"count": 0, "names": []},
            "busyText": None,
            "instances": [],
            "maxRunning": state["maxRunning"],
            "interrupted": False,
            "sceneLock": None,
        },
    )
    if pid not in state["lockedSets"]:
        state["lockedSets"][pid] = {
            "lastCheckedAt": k.now(),
            "lastCheckResult": "unchanged",
            "namedBy": k.person()["name"],
            "unknownLocked": 0,
            "unlockedRecently": [],
            "proposals": [],
        }
    state["lockedObjects"].setdefault(pid, {})
    k.session(pid)


def _new_project(k: Any, name: str, setting: Any, cap_cents: int, folder: Any, activity: str) -> dict[str, Any]:
    projects = k.state["projects"]
    id = slugify(name)
    if any(p["id"] == id for p in projects):
        n = 2
        while any(p["id"] == f"{id}-{n}" for p in projects):
            n += 1
        id = f"{id}-{n}"
    project = {
        "id": id,
        "name": name,
        "setting": setting,
        "folder": folder,
        "attachedScene": None,
        "objectCount": None,
        "lockedSetCount": 0,
        "capCents": cap_cents,
        "spendCents": 0,
        "lastActivityAt": k.now(),
        "lastActivityText": activity,
        "cover": None,
        "archived": False,
        "archivedAt": None,
        "folderState": "online",
    }
    projects.append(project)
    _ensure_project_state(k, project)
    return project


def _name_of(k: Any, input: Any) -> str:
    given = input.get("name") if isinstance(input, dict) else None
    name = js_trim(given) if isinstance(given, str) else ""
    if not name:
        k.fail("invalid-input", "A Project needs a name.")
    return name


def _check_folder(k: Any, folder: Any) -> None:
    """With the carrier the Project's records are written into its folder, so the folder must be a full path."""
    if k.config.mode != "carrier":
        return
    full = isinstance(folder, str) and "\x00" not in folder and Path(folder).is_absolute()
    if not full:
        k.fail("invalid-input", "Choose the Project's folder: a full path on this workstation or the studio's drives.")
    # Two Projects in one folder would write the same `.sthyra/`: the second would overwrite the first's records.
    wanted = _same_folder_key(folder)
    if any(isinstance(p.get("folder"), str) and _same_folder_key(p["folder"]) == wanted for p in k.state["projects"]):
        k.fail("invalid-state", "Another Project already uses this folder. Choose a folder of its own.")
    if (Path(folder) / ".sthyra" / "project.json").exists():
        k.fail("invalid-state", "This folder already holds a Project's records. Choose a folder of its own.")


def _same_folder_key(folder: str) -> str:
    """One spelling for one folder: normalised, and without case on Windows."""
    return os.path.normcase(os.path.normpath(folder))


def _sorted(k: Any) -> list[dict[str, Any]]:
    return sorted(k.state["projects"], key=lambda p: p["lastActivityAt"], reverse=True)


@rpc("projects.list")
def list_projects(k: Any) -> Any:
    def answer() -> Any:
        refresh_month_spend(k)
        return [k.project_view(p) for p in _sorted(k)]

    return k.reply(answer)


@rpc("projects.get")
def get(k: Any, id: Any) -> Any:
    def answer() -> Any:
        project = k.project(id)
        refresh_month_spend(k)
        return k.project_view(project)

    return k.reply(answer)


@rpc("projects.spend")
def spend(k: Any, id: Any) -> Any:
    def answer() -> Any:
        p = k.project(id)
        refresh_month_spend(k)
        return {
            "projectId": p["id"],
            "capCents": p["capCents"],
            "spendCents": p["spendCents"],
            "status": spend_status(p["spendCents"], p["capCents"]),
            "percent": percent_of_cap(p["spendCents"], p["capCents"]),
            "lines": k.state["spendLines"].get(p["id"], []),
        }

    return k.reply(answer)


@rpc("projects.create")
def create(k: Any, input: Any) -> Any:
    def answer() -> Any:
        name = _name_of(k, input)
        cap = input.get("capCents")
        if not is_number(cap) or cap <= 0:
            k.fail("invalid-input", "The monthly cap must be more than $0.")
        _check_folder(k, input.get("folder"))
        project = _new_project(k, name, input.get("setting"), int(js_round(cap)), input.get("folder"), "Project created")
        k.store.emit(["projects", "settings"])
        return k.project_view(project)

    return k.reply(answer)


@rpc("projects.sampleFolders")
def sample_folders(k: Any) -> Any:
    return k.reply(lambda: k.state["sampleFolders"])


@rpc("projects.scanFolder")
def scan_folder(k: Any, folder: Any) -> Any:
    def answer() -> Any:
        known = k.state["folderScans"].get(folder) if isinstance(folder, str) else None
        if known:
            return known
        parts = [part for part in js_string(folder).split("\\") if part]
        return {
            "folder": folder,
            "suggestedName": parts[-1] if parts else "New Project",
            "scenes": [],
            "references": [],
            "outputs": [],
            "proposedLockedSet": None,
            "unknownSourceAssets": 0,
        }

    return k.reply(answer)


_SECTION_FOLDERS = {"scenes": "Scenes", "references": "References", "outputs": "Outputs"}
_TYPES = {"max": "max", "pdf": "pdf", "dwg": "dwg", "exr": "exr", "mp4": "video"}


@rpc("projects.bringIn")
def bring_in(k: Any, input: Any) -> Any:
    def answer() -> Any:
        name = _name_of(k, input)
        folder = input.get("folder")
        scan = k.state["folderScans"].get(folder) if isinstance(folder, str) else None
        _check_folder(k, folder)
        project = _new_project(k, name, input.get("setting"), k.state["defaultCapCents"], folder, f"Brought in from {js_string(folder)}")
        if scan:

            def add(section: str, file_name: str) -> None:
                ext = file_name.split(".")[-1].lower()
                type = _TYPES.get(ext, "image")
                k.state["explorer"].append(
                    {
                        "id": k.store.next_id("other", "ex"),
                        "projectId": project["id"],
                        "section": section,
                        "name": file_name,
                        "path": f"{js_string(folder)}\\{_SECTION_FOLDERS[section]}\\{file_name}",
                        "type": type,
                        "sizeBytes": 900 * 1024 * 1024 if type == "max" else 6 * 1024 * 1024,
                        "modifiedAt": k.now(),
                        "media": None,
                    }
                )

            for f in scan["scenes"]:
                add("scenes", f)
            for f in scan["references"]:
                add("references", f)
            for f in scan["outputs"]:
                add("outputs", f)
            proposed = scan.get("proposedLockedSet")
            if proposed:
                k.state["lockedSets"][project["id"]]["proposals"].append(
                    {
                        "id": k.store.next_id("other", "lsp"),
                        "projectId": project["id"],
                        "count": proposed["count"],
                        "objectIds": [],
                        "objectNames": proposed["examples"],
                        "reason": f"These {js_string(proposed['count'])} objects look like the building.",
                        "proposedBy": "technical",
                        "proposedAt": k.now(),
                    }
                )
        k.store.emit(["projects", "settings", "explorer", "locked-set"])
        return k.project_view(project)

    return k.reply(answer)


@rpc("projects.archive")
def archive(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        project = k.project(project_id)
        if project.get("archived"):
            k.fail("invalid-state", f"{project['name']} is already archived.")
        change_ids = unsettled_changes(k, project_id)
        if change_ids:
            k.fail(
                "invalid-state",
                f"{project['name']} cannot be archived while {', '.join(change_ids)} "
                f"{'waits' if len(change_ids) == 1 else 'wait'} for a decision or for Keep or Reverse.",
                {"changeIds": change_ids},
            )
        project["archived"] = True
        project["archivedAt"] = k.now()
        # Nothing is approved in advance for an archived Project: its session's Standing Approvals are dropped.
        session = k.session(project_id)
        dropped = len(session["standingApprovals"])
        session["standingApprovals"] = []
        note = ""
        if dropped:
            note = f" {'1 Standing Approval was' if dropped == 1 else f'{dropped} Standing Approvals were'} dropped."
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "project",
                "summary": f"Archived {project['name']}. Nothing can be asked of it until it is brought back.{note}",
                "person": k.person()["name"],
            }
        )
        k.touch(project_id, "Archived")
        k.store.emit(["projects", "history", "settings", "session"], project_id)
        return k.project_view(project)

    return k.reply(answer)


@rpc("projects.restoreFromArchive")
def restore_from_archive(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        project = k.project(project_id)
        if not project.get("archived"):
            k.fail("invalid-state", f"{project['name']} is not archived.")
        project["archived"] = False
        project["archivedAt"] = None
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "project",
                "summary": f"Brought {project['name']} back from the archive.",
                "person": k.person()["name"],
            }
        )
        k.touch(project_id, "Brought back from the archive")
        k.store.emit(["projects", "history", "settings"], project_id)
        return k.project_view(project)

    return k.reply(answer)
