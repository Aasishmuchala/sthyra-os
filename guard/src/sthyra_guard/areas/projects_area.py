"""Projects (the projects area), on member `projects`: rename, the setting both ways, the cap, linked folders,
duplicate, and Desk. Archive and bring back are core rules (core/projects.py). Desk is read only: nothing here writes
to it.

A port of app/src/guard/sample/areas/projects.ts. The rules, order of operations and sentences are the sample's.

What real infrastructure changes:
- Desk is read through `Desk` (adapters/desk.py): on the stand-in, the world's Desk; with the carrier, no Project is
  linked until reading Desk is written. The area keeps Desk as last read and answers it while Desk cannot be read.
  Desk is read with the Guard's lock let go; the Project is looked up again after it (P2).
- With the carrier a linked folder's state is read from the disk (the folder is there, or its drive is not), and a
  folder to link must be a full path; in stand-in and test modes the sample's rule stands (the unplugged drive is E:).
- With the carrier a copy cannot share its original's folder (its `.sthyra/` would be the original's): duplicate makes
  the copy's own folder beside the original's, holding only `.sthyra/`, and links it in the place of the original's.
  No file is copied. In stand-in and test modes the copy keeps the original's folder text, as the sample does.
- An archived Project refuses rename, setting, cap, link and unlink with `project-archived` (the plan's archive rule:
  every write except bring back, duplicate, end session, detach and cancel a render). The sample allowed them.
- While the Guard's decline of a Quote is not built, an update that must decline Quotes answers "Not built yet."
  rather than leave waiting a Quote the Project's new setting forbids.
- Linked folders and Desk as last read stay in the area's own file (the state files' one write path), not in
  project.json, which holds the Project as the screens read it.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..adapters.desk import DeskUnreachable, desk_for, desk_read
from ..core.text import SETTING_LABELS, js_string, js_to_fixed, js_trim
from ..errors import NOT_BUILT, GuardError
from ..jsonio import is_number
from ..registry import LOAD_ORDER, on_load, rpc

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The external drive that is unplugged on the stand-in workstation (data/projectsExtra.ts).
OFFLINE_DRIVE = "E:"

PROJECT_FOLDER_LABEL = "Project folder"

# What a folder name on Windows cannot hold.
_NOT_IN_FOLDER_NAMES = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def _carrier(k: GuardKernel) -> bool:
    return k.config.mode == "carrier"


def _area(k: GuardKernel) -> dict[str, Any]:
    def seed() -> dict[str, Any]:
        if k.config.uses_stand_in:
            from ..standin.film_apps import world_area

            found = world_area(k, "projects")
            if isinstance(found, dict):
                return {"folders": dict(found.get("folders") or {}), "desk": dict(found.get("desk") or {})}
        return {"folders": {}, "desk": {}}

    area = k.area("projects", seed)
    area.setdefault("folders", {})
    area.setdefault("desk", {})
    return area


def storage_of(path: str) -> str:
    """Where a path lives, read from its drive."""
    if path.startswith("\\\\") or re.match(r"^P:", path, re.IGNORECASE):
        return "nas"
    if re.match(r"^[E-H]:", path, re.IGNORECASE):
        return "external-drive"
    return "workstation"


def _reachable(path: str) -> bool:
    """With the carrier: the folder is there now."""
    try:
        # [win] linked folders: a NAS folder that does not answer can hold this check for long on Windows; give it a time limit.
        return Path(path).is_dir()
    except (OSError, ValueError):
        return False


def folder_of(k: GuardKernel, path: str, label: str | None = None) -> dict[str, Any]:
    """A linked folder as the Project shows it."""
    if _carrier(k):
        online = _reachable(path)
        parts = [part for part in re.split(r"[\\/]+", path) if part]
    else:
        online = not path.upper().startswith(OFFLINE_DRIVE)
        parts = [part for part in path.split("\\") if part]
    return {
        "path": path,
        "label": label if label is not None else (parts[-1] if parts else path),
        "storage": storage_of(path),
        "state": "online" if online else "drive-offline",
    }


def _folders_of(k: GuardKernel, project: dict[str, Any]) -> list[dict[str, Any]]:
    folders = _area(k)["folders"]
    if project["id"] not in folders:
        folders[project["id"]] = [folder_of(k, js_string(project.get("folder")), PROJECT_FOLDER_LABEL)]
    return folders[project["id"]]


def _sync_folder_state(k: GuardKernel, project: dict[str, Any]) -> None:
    """The Project card says offline when any of its linked folders is on a drive that is not there."""
    offline = any(f.get("state") == "drive-offline" for f in _folders_of(k, project))
    project["folderState"] = "offline" if offline else "online"


def _refresh_folders(k: GuardKernel, project: dict[str, Any]) -> list[dict[str, Any]]:
    """With the carrier, each linked folder's state as the disk has it now; then the card follows."""
    folders = _folders_of(k, project)
    if _carrier(k):
        for f in folders:
            f["state"] = "online" if _reachable(js_string(f.get("path"))) else "drive-offline"
    _sync_folder_state(k, project)
    return folders


@on_load(LOAD_ORDER["projectsArea"])
def folder_state_on_load(k: GuardKernel) -> None:
    # The cards read `folderState` straight from the Project, so it follows the links from the start.
    for project in k.state["projects"]:
        _refresh_folders(k, project)


def _quotes_blocked_on_nda(k: GuardKernel, project_id: str) -> list[str]:
    """Quotes that would send something out through a Connector an NDA Project may not use."""
    out: list[str] = []
    for q in k.state["quotes"]:
        if q.get("projectId") != project_id or q.get("state") != "awaiting":
            continue
        connector = next((c for c in k.state["connectors"] if c["id"] == q.get("connectorId")), None)
        # Declined when the Connector is unavailable on NDA or the step sends a picture out: either way it could never run.
        if connector is None or not connector.get("availableOnNda") or k.quote_sends_picture_out(q["id"]):
            out.append(q["id"])
    return out


def _whole_cents(value: Any) -> bool:
    return is_number(value) and float(value).is_integer()


@rpc("projects.update")
def update(k: GuardKernel, project_id: Any, input: Any) -> Any:
    given = input if isinstance(input, dict) else {}

    def answer() -> list[str]:
        project = k.require_not_archived(project_id)
        raw_name = given.get("name")
        name = None if raw_name is None else (js_trim(raw_name) if isinstance(raw_name, str) else "")
        if name is not None and not name:
            k.fail("invalid-input", "A Project needs a name.")
        cap = given.get("capCents")
        if cap is not None and (not _whole_cents(cap) or cap <= 0):
            k.fail("invalid-input", "The monthly cap must be a whole number of cents above $0.")
        setting = given.get("setting")
        if setting is not None and setting not in ("nda", "cloud-allowed"):
            k.fail("invalid-input", "A Project is either Cloud Allowed or NDA.")
        setting_changes = setting is not None and setting != project["setting"]
        # What may leave the studio is an outward-facing decision: only the boolean true confirms it.
        if setting_changes and given.get("confirmSettingChange") is not True:
            k.fail("confirmation-needed", f"Changing {project['name']} to {SETTING_LABELS[setting]} needs your confirmation.")

        person = k.person()["name"]
        declined: list[str] = []
        if name is not None and name != project["name"]:
            before = project["name"]
            project["name"] = name
            k.store.append_history({"projectId": project_id, "kind": "project", "summary": f"Renamed {before} to {name}.", "person": person})
        if cap is not None and cap != project["capCents"]:
            project["capCents"] = int(cap)
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "project",
                    "summary": f"Set the monthly cap of {project['name']} to ${js_to_fixed(cap / 100, 2)}.",
                    "person": person,
                }
            )
        if setting_changes:
            project["setting"] = setting
            if setting == "nda":
                declined = _quotes_blocked_on_nda(k, project_id)
                if not declined:
                    quotes = "No Quote was waiting."
                else:
                    quotes = f"{len(declined)} waiting {'Quote is' if len(declined) == 1 else 'Quotes are'} declined."
                k.store.append_history(
                    {
                        "projectId": project_id,
                        "kind": "project",
                        "summary": f"{project['name']} is now NDA. Pictures stop leaving the studio. {quotes}",
                        "person": person,
                    }
                )
            else:
                k.store.append_history(
                    {
                        "projectId": project_id,
                        "kind": "project",
                        "summary": f"{project['name']} is now Cloud Allowed. Scene data, drawings and renders may be sent to outside AI services.",
                        "person": person,
                    }
                )
            k.touch(project_id, f"Setting changed to {SETTING_LABELS[setting]}")
        k.store.emit(["projects", "history", "settings", "conversation", "hub"], project_id)
        return declined

    to_decline = k.reply(answer)
    # Through the Guard's own decline, so anything waiting on those Quotes (a Workflow run) hears of it.
    for quote_id in to_decline:
        try:
            k.guard().decisions.declineQuote(quote_id)
        except GuardError as error:
            if error.message == NOT_BUILT:
                raise
            # Already decided by a person in the meantime: nothing to decline.
    return k.guard().projects.get(project_id)


@rpc("projects.folders")
def folders(k: GuardKernel, project_id: Any) -> Any:
    return k.reply(lambda: _refresh_folders(k, k.project(project_id)))


@rpc("projects.linkFolder")
def link_folder(k: GuardKernel, project_id: Any, path: Any) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        clean = js_trim(path) if isinstance(path, str) else ""
        if not clean:
            k.fail("invalid-input", "Choose a folder to link.")
        if _carrier(k) and ("\x00" in clean or not Path(clean).is_absolute()):
            k.fail("invalid-input", "Choose the folder to link: a full path on this workstation or the studio's drives.")
        linked = _folders_of(k, project)
        if any(f["path"].lower() == clean.lower() for f in linked):
            k.fail("invalid-state", f"{clean} is already linked to {project['name']}.")
        linked.append(folder_of(k, clean))
        _sync_folder_state(k, project)
        k.store.append_history(
            {"projectId": project_id, "kind": "project", "summary": f"Linked {clean} to {project['name']}. Nothing was copied.", "person": k.person()["name"]}
        )
        k.store.emit(["projects", "history"], project_id)
        return linked

    return k.reply(answer)


@rpc("projects.unlinkFolder")
def unlink_folder(k: GuardKernel, project_id: Any, path: Any) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        linked = _folders_of(k, project)
        wanted = js_trim(path).lower() if isinstance(path, str) else None
        index = next((i for i, f in enumerate(linked) if f["path"].lower() == wanted), -1)
        if index < 0:
            k.fail("not-found", f"{js_string(path)} is not linked to {project['name']}.")
        if linked[index]["path"].lower() == js_string(project.get("folder")).lower():
            k.fail("invalid-state", f"{linked[index]['path']} is the Project's own folder. It stays linked.")
        removed = linked.pop(index)
        _sync_folder_state(k, project)
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "project",
                "summary": f"Unlinked {removed['path']} from {project['name']}. No file was removed.",
                "person": k.person()["name"],
            }
        )
        k.store.emit(["projects", "history"], project_id)
        return linked

    return k.reply(answer)


def _folder_name(name: str) -> str:
    """A Project name as one folder name on Windows."""
    clean = _NOT_IN_FOLDER_NAMES.sub(" ", name)
    clean = re.sub(r"\s+", " ", clean).strip().rstrip(". ")
    return clean or "Project copy"


def _copy_folder(k: GuardKernel, source: dict[str, Any], name: str) -> str:
    """With the carrier: a folder beside the original's, named after the copy, that no Project uses and that is not
    there yet, so the copy's `.sthyra/` is written into a folder of its own and nothing else is ever in it."""
    original = js_string(source.get("folder"))
    parent = Path(original).parent
    base = _folder_name(name)
    taken = {str(k.stores.folder_of(pid)).lower() for pid in k.stores.registered()}
    taken |= {js_string(p.get("folder")).lower() for p in k.state["projects"]}
    candidate = parent / base
    n = 2
    while candidate.exists() or str(candidate).lower() in taken:
        candidate = parent / f"{base} {n}"
        n += 1
    return str(candidate)


@rpc("projects.duplicate")
def duplicate(k: GuardKernel, project_id: Any, name: Any) -> Any:
    def check() -> dict[str, Any]:
        project = k.project(project_id)
        if not isinstance(name, str) or not js_trim(name):
            k.fail("invalid-input", "The copy needs a name.")
        return project

    source = k.reply(check)
    copy_name = js_trim(name)
    folder = _copy_folder(k, source, copy_name) if _carrier(k) else source["folder"]
    created = k.guard().projects.create({"name": copy_name, "setting": source["setting"], "capCents": source["capCents"], "folder": folder})

    def finish() -> None:
        copy = k.project(created["id"])
        # Settings, the confirmed Standing Rules and the folder links. No scene, no spend, no Changes, no file.
        rules = [
            {**r, "id": k.store.next_id("other", "rule"), "projectId": copy["id"]}
            for r in k.state["rules"]
            if r["projectId"] == project_id and r["state"] == "confirmed"
        ]
        k.state["rules"].extend(rules)
        links = [dict(f) for f in _folders_of(k, k.project(project_id))]
        if _carrier(k):
            # The copy's own folder takes the place of the original's.
            own = folder_of(k, folder, PROJECT_FOLDER_LABEL)
            original = js_string(source.get("folder")).lower()
            links = [own if f["path"].lower() == original else f for f in links]
            if own not in links:
                links.insert(0, own)
        _area(k)["folders"][copy["id"]] = links
        _sync_folder_state(k, copy)
        # Desk is not copied: a new Project is linked to Desk from Desk.
        k.store.append_history({"projectId": copy["id"], "kind": "project", "summary": f"Duplicated from {source['name']}.", "person": k.person()["name"]})
        k.touch(copy["id"], f"Duplicated from {source['name']}")
        k.store.emit(["projects", "rules", "history"], copy["id"])

    k.reply(finish)
    return k.guard().projects.get(created["id"])


@rpc("projects.desk")
def desk(k: GuardKernel, project_id: Any) -> Any:
    project = k.reply(lambda: k.project(project_id))
    reached = True
    read: dict[str, Any] | None = None
    # Desk is outside the Guard: it is read with the lock let go, and nothing is decided on it.
    with k.unlocked():
        try:
            read = desk_read(desk_for(k).read(project))
        except DeskUnreachable:
            reached = False

    def answer() -> dict[str, Any]:
        k.project(project_id)
        last = _area(k)["desk"]
        if reached:
            if read is None:
                last.pop(project_id, None)
            else:
                last[project_id] = read
        known = last.get(project_id)
        if not known:
            return {"linked": False, "deskProjectName": None, "readAt": k.now(), "deadlines": [], "tasks": []}
        return {"linked": True, **known}

    return k.reply(answer)


__all__ = ["OFFLINE_DRIVE", "folder_of", "storage_of"]
