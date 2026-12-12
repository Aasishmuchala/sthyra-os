"""Delivery, member `delivery`: the delivery pack with its Licence Note report, and client review hand-offs.
Correctness-critical: a Concept is never in a pack or a review, whatever was switched on before it became one; an item
with no Licence Note is never built over without the person's acknowledgement, given for that build only.

A port of app/src/guard/sample/areas/delivery.ts. The rules, order of operations and sentences are the sample's.

What real infrastructure changes:
- Building writes the pack into a new folder under the Project's real folder (`_delivery/<date>`, then `<date>_2`, ...):
  `delivery-pack.json` (the pack as answered), `history.jsonl` (the Project's History, oldest first) and `finals/` (a
  copy of each included final the Guard holds). A folder already on the disk is never written into. Only when every
  file is written are the build, its folder and the History entry recorded. The scene and its files are listed, not
  gathered, until 3ds Max's own archive does it.
- The names the Projects had when the Guard was loaded are its first names, as the sample's are; the area keeps them
  (`firstNames`) from its first use, so a renamed Project still owns what it used under its first name after a
  restart. Like every area, this one is made on first use, never when the Guard is loaded.
- With the carrier the area starts with no hand-offs, and a hand-off is recorded here only: History does not say it
  went through Sthyra Desk. In stand-in and test modes History keeps the sample's sentence.
"""

from __future__ import annotations

import shutil
from pathlib import Path, PurePosixPath
from typing import TYPE_CHECKING, Any

from ..core.studio import CONCEPT_REASON
from ..core.text import js_string, js_truthy
from ..jsonio import dumps, write_text_atomic
from ..registry import LOAD_ORDER, on_load, rpc
from ..storage.state_files import map_display_path

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The folder a pack is written to, under the Project folder. A new one every time (data/delivery.ts).
DELIVERY_FOLDER = "_delivery"

PACK_FILE = "delivery-pack.json"
HISTORY_FILE = "history.jsonl"
FINALS_FOLDER = "finals"

# The Projects' names when this Guard was loaded, among the Guard's per-Guard values (`k.runtime`).
FIRST_NAMES = "delivery.firstNames"


def join_names(names: list[str]) -> str:
    if len(names) <= 1:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def _area(k: GuardKernel) -> dict[str, Any]:
    def seed() -> dict[str, Any]:
        reviews: dict[str, Any] = {}
        if k.config.uses_stand_in:
            from ..standin.film_apps import world_area

            found = world_area(k, "delivery")
            if isinstance(found, dict):
                reviews = dict(found.get("reviews") or {})
        return {"excluded": {}, "written": {}, "last": {}, "reviews": reviews}

    area = k.area("delivery", seed)
    for part in ("excluded", "written", "last", "reviews", "firstNames"):
        area.setdefault(part, {})
    for project_id, name in k.runtime.get(FIRST_NAMES, {}).items():
        area["firstNames"].setdefault(project_id, name)
    return area


@on_load(LOAD_ORDER["delivery"])
def first_names_on_load(k: GuardKernel) -> None:
    # The Library records use by Project name; a renamed Project still owns what it used under its first name.
    k.runtime[FIRST_NAMES] = {project["id"]: project["name"] for project in k.state["projects"]}


def _picture_in(k: GuardKernel, project: dict[str, Any], picture_id: Any) -> dict[str, Any]:
    picture = next((p for p in k.state["pictures"] if p["id"] == picture_id and p["projectId"] == project["id"]), None)
    if picture is None:
        k.fail("not-found", f"There is no picture {js_string(picture_id)} in {project['name']}.")
    return picture


def _finals_of(k: GuardKernel, project: dict[str, Any]) -> list[dict[str, Any]]:
    off = _area(k)["excluded"].get(project["id"], [])
    out = []
    for p in k.state["pictures"]:
        if p["projectId"] != project["id"]:
            continue
        # Read the label now, not when it was switched: a Finish kept as a Concept since is out.
        concept = p["label"] == "concept"
        out.append(
            {
                "pictureId": p["id"],
                "title": p["title"],
                "camera": p.get("camera"),
                "label": p["label"],
                "included": not concept and p["id"] not in off,
                "excludedReason": CONCEPT_REASON if concept else None,
            }
        )
    return out


def _licence_report_of(k: GuardKernel, project: dict[str, Any]) -> list[dict[str, Any]]:
    first = _area(k)["firstNames"].get(project["id"], project["name"])
    out = []
    for item in k.state["library"]:
        used = item.get("usedIn") or []
        if project["name"] not in used and first not in used:
            continue
        note = item.get("licenceNote")
        if not note:
            flag = "source-unknown"
        elif js_truthy(item.get("generated")):
            flag = "generated-asset"
        else:
            flag = "ok"
        note = note or {}
        out.append(
            {
                "itemId": item["id"],
                "name": item["name"],
                "kind": item["kind"],
                "source": note.get("source") or "",
                "licence": note.get("licence") or "",
                "account": note.get("account"),
                "date": note.get("date") or "",
                "flag": flag,
            }
        )
    return out


def _scene_files_of(k: GuardKernel, project: dict[str, Any], dependencies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    scenes = [e for e in k.state["explorer"] if e["projectId"] == project["id"] and e.get("section") == "scenes"]
    attached = project.get("attachedScene")
    if attached:
        scenes = [e for e in scenes if e["name"] == attached["fileName"]]
    rows: dict[str, dict[str, Any]] = {}
    for scene in scenes:
        rows[scene["name"]] = {"fileName": scene["name"], "sizeBytes": scene.get("sizeBytes"), "state": "gathered"}
    for d in dependencies:
        size = d.get("sizeBytes")
        state = d.get("state")
        # A row already there keeps its place, as a Map does.
        rows[d["fileName"]] = {"fileName": d["fileName"], "sizeBytes": 0 if size is None else size, "state": "gathered" if state == "found" else state}
    return list(rows.values())


def _pack_of(
    k: GuardKernel,
    project: dict[str, Any],
    dependencies: list[dict[str, Any]],
    history_entries: int | None = None,
    last: dict[str, Any] | None = None,
) -> dict[str, Any]:
    last = last if last is not None else _area(k)["last"].get(project["id"])
    return {
        "projectId": project["id"],
        "finals": _finals_of(k, project),
        "licenceReport": _licence_report_of(k, project),
        "sceneFiles": _scene_files_of(k, project, dependencies),
        "historyEntries": history_entries if history_entries is not None else len(k.store.read_history(project["id"])),
        "builtAt": last["builtAt"] if last else None,
        "folder": last["folder"] if last else None,
    }


def _dependencies_of(k: GuardKernel, project_id: Any) -> list[dict[str, Any]]:
    """The files the scene depends on, as Scene, Files shows them."""
    k.reply(lambda: k.project(project_id))
    return k.guard().scene.dependencies(project_id)


def _real_folder(k: GuardKernel, project: dict[str, Any], folder: str) -> Path:
    """Where a pack folder, as the Project shows it, is on the disk."""
    # A Project made since the state was last saved is not in the registry yet: its folder is where the save puts it.
    registered = k.stores.is_registered(project["id"])
    real_root = k.stores.folder_of(project["id"]) if registered else k.stores.default_folder_for(project)
    mapped = map_display_path(folder, js_string(project.get("folder")), real_root)
    if mapped is not None:
        return mapped
    return real_root / DELIVERY_FOLDER / folder.replace("\\", "/").rsplit("/", 1)[-1]


def _new_folder(k: GuardKernel, project: dict[str, Any]) -> str:
    """A folder no pack was written to and that is not on the disk yet."""
    written = _area(k)["written"].get(project["id"], [])
    date = k.now()[:10]
    if k.config.mode == "carrier":
        base = str(Path(js_string(project.get("folder"))) / DELIVERY_FOLDER / date)
    else:
        base = f"{js_string(project.get('folder'))}\\{DELIVERY_FOLDER}\\{date}"
    folder = base
    n = 2
    while folder in written or _real_folder(k, project, folder).exists():
        folder = f"{base}_{n}"
        n += 1
    return folder


def _media_file(k: GuardKernel, picture: dict[str, Any]) -> Path | None:
    """The picture's file among the Guard's own media, if the Guard holds it."""
    media = picture.get("media")
    src = media.get("src") if isinstance(media, dict) else None
    if not isinstance(src, str) or not src or "\\" in src or "\x00" in src or src.startswith("/"):
        return None
    parts = PurePosixPath(src).parts
    if any(part in ("", ".", "..") or part.startswith(".") for part in parts):
        return None
    root = (k.config.data_dir / "media").resolve()
    target = root.joinpath(*parts).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        return None
    return target


def _write_pack(k: GuardKernel, project: dict[str, Any], folder: str, pack: dict[str, Any]) -> None:
    """Writes the pack into its new folder, or raises a GuardError. A folder already on the disk is never used."""
    real = _real_folder(k, project, folder)
    try:
        real.mkdir(parents=True, exist_ok=False)
        copied: dict[str, str | None] = {}
        for final in pack["finals"]:
            if not final["included"]:
                continue
            picture = next((p for p in k.state["pictures"] if p["id"] == final["pictureId"]), None)
            source = _media_file(k, picture) if picture is not None else None
            if source is None:
                copied[final["pictureId"]] = None
                continue
            target = real / FINALS_FOLDER / f"{final['pictureId']}-{source.name}"
            target.parent.mkdir(exist_ok=True)
            shutil.copy2(source, target)
            copied[final["pictureId"]] = f"{FINALS_FOLDER}/{target.name}"
        history = k.store.read_history(project["id"])
        write_text_atomic(real / HISTORY_FILE, "".join(dumps(entry) + "\n" for entry in history))
        # [box] delivery: gather the scene and the files it depends on into the pack with 3ds Max's own archive (paths remapped); until then they are listed.
        write_text_atomic(real / PACK_FILE, dumps({"pack": pack, "finalFiles": copied, "sceneFilesGathered": False}, indent=2) + "\n")
    except OSError:
        k.fail("invalid-state", f"Sthyra OS could not write the delivery pack in {folder}. Nothing was recorded as built.")


@rpc("delivery.pack")
def pack(k: GuardKernel, project_id: Any) -> Any:
    dependencies = _dependencies_of(k, project_id)
    return k.reply(lambda: _pack_of(k, k.project(project_id), dependencies))


@rpc("delivery.setIncluded")
def set_included(k: GuardKernel, project_id: Any, picture_id: Any, included: Any) -> Any:
    dependencies = _dependencies_of(k, project_id)

    def answer() -> Any:
        project = k.require_not_archived(project_id)
        picture = _picture_in(k, project, picture_id)
        if js_truthy(included) and picture["label"] == "concept":
            k.fail("concept-not-deliverable", CONCEPT_REASON)
        off = _area(k)["excluded"].setdefault(project_id, [])
        if js_truthy(included) and picture_id in off:
            off.remove(picture_id)
        if not js_truthy(included) and picture_id not in off:
            off.append(picture_id)
        k.store.emit(["delivery"], project_id)
        return _pack_of(k, project, dependencies)

    return k.reply(answer)


@rpc("delivery.build")
def build(k: GuardKernel, project_id: Any, options: Any = None) -> Any:
    dependencies = _dependencies_of(k, project_id)

    def answer() -> Any:
        project = k.require_not_archived(project_id)
        report = _licence_report_of(k, project)
        unknown = [r["name"] for r in report if r["flag"] == "source-unknown"]
        # The acknowledgement holds for this build only, and only the boolean true gives it.
        acknowledged = isinstance(options, dict) and options.get("acknowledgeUnknownSources") is True
        if unknown and not acknowledged:
            k.fail(
                "unknown-sources-in-pack",
                f"{len(unknown)} {'item has' if len(unknown) == 1 else 'items have'} no Licence Note: {join_names(unknown)}. "
                "Confirm that you know before building the pack.",
                {"names": unknown},
            )
        # Building never archives and never brings an archived Project back.
        exported = len(k.store.read_history(project_id))
        folder = _new_folder(k, project)
        last = {"builtAt": k.now(), "folder": folder}
        built = _pack_of(k, project, dependencies, exported, last)
        _write_pack(k, project, folder, built)
        area = _area(k)
        area["written"].setdefault(project_id, []).append(folder)
        area["last"][project_id] = last
        finals = [f for f in built["finals"] if f["included"]]
        problems = len([f for f in built["sceneFiles"] if f["state"] != "gathered"])
        unknown_part = f", {len(unknown)} with no Licence Note, acknowledged" if unknown else ""
        parts = [
            f"Built the delivery pack in {folder}.",
            "No finals." if not finals else f"Finals: {join_names([f['title'] for f in finals])}.",
            f"Licence Note report: {len(report)} Library {'item' if len(report) == 1 else 'items'}{unknown_part}.",
            f"Scene files: {len(built['sceneFiles'])}{f', {problems} not gathered' if problems > 0 else ''}.",
            f"{exported} History entries exported. Nothing was overwritten.",
        ]
        k.store.append_history({"projectId": project_id, "kind": "delivery", "summary": " ".join(parts), "person": k.person()["name"]})
        k.touch(project_id, "Delivery pack built")
        k.store.emit(["delivery", "history"], project_id)
        return built

    return k.reply(answer)


@rpc("delivery.reviews")
def reviews(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return sorted(_area(k)["reviews"].get(project_id, []), key=lambda r: r["sentAt"], reverse=True)

    return k.reply(answer)


@rpc("delivery.sendForReview")
def send_for_review(k: GuardKernel, project_id: Any, picture_ids: Any) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        ids: list[Any] = []
        for i in picture_ids if isinstance(picture_ids, list) else []:
            if i not in ids:
                ids.append(i)
        if not ids:
            k.fail("invalid-input", "Choose at least one picture to send for review.")
        pictures = [_picture_in(k, project, i) for i in ids]
        concepts = [p for p in pictures if p["label"] == "concept"]
        if concepts:
            k.fail("concept-not-deliverable", f"{CONCEPT_REASON} Take {join_names([p['title'] for p in concepts])} out of the review.")
        now = k.now()
        person = k.person()["name"]
        for p in pictures:
            p["sentToClientAt"] = now
        handoff = {
            "id": k.store.next_id("other", "rv"),
            "sentAt": now,
            "sentBy": person,
            "pictureTitles": [p["title"] for p in pictures],
            "state": "sent",
            "comments": 0,
        }
        _area(k)["reviews"].setdefault(project_id, []).insert(0, handoff)
        count = "one picture" if len(pictures) == 1 else f"{len(pictures)} pictures"
        if k.config.uses_stand_in:
            summary = (
                f"Sent {count} to the client for review through Sthyra Desk: {join_names(handoff['pictureTitles'])}. "
                "Sample data: nothing left the studio."
            )
        else:
            # [key] Desk: hand the pictures to Sthyra Desk for the client's review, with its address and key; until then the hand-off is recorded here only.
            summary = f"Marked {count} as sent to the client for review: {join_names(handoff['pictureTitles'])}. Nothing left the studio."
        k.store.append_history({"projectId": project_id, "kind": "delivery", "summary": summary, "person": person})
        k.touch(project_id, "Sent for client review")
        k.store.emit(["delivery", "pictures", "history"], project_id)
        return handoff

    return k.reply(answer)


__all__ = ["DELIVERY_FOLDER", "FINALS_FOLDER", "HISTORY_FILE", "PACK_FILE", "join_names"]
