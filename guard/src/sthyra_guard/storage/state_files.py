"""The whole state to disk and back: one write path and one load path, for a new world, every method and a restart.

C6's named files hold what C6 names. Everything else in the state goes to an area file of the Guard's own, named
`guard-<part>.json`, in the Project's `.sthyra/areas/` when the part belongs to one Project and in
`workstation/areas/` when it is studio-wide. An area's own data (`state["areas"][name]`) goes to
`workstation/areas/<name>.json`. A state key this module does not know goes to `workstation/areas/guard-state-<key>.json`,
so a later rule can add one without losing it on restart. Lists split over many files keep their order in
`workstation/areas/guard-order.json`.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from ..state import GUARD_STATE_KEYS, SAMPLE_STATE_KEYS, empty_state
from . import Stores
from .layout import RECOVERY_FOLDER

# Lists of per-Project items (each has `id` and `projectId`) kept in one Guard area file per Project.
PROJECT_AREA_LISTS: dict[str, str] = {
    "explorer": "guard-explorer",
    "tasks": "guard-tasks",
    "shots": "guard-shots",
    "pictures": "guard-pictures",
    "renderJobs": "guard-render-jobs",
    "proposals": "guard-proposals",
}

# Studio-wide parts kept together in one Guard area file each.
STUDIO_PARTS: dict[str, tuple[str, ...]] = {
    "guard-max": ("maxWindows", "maxRunning", "maxStatus"),
    "guard-pool": ("pool",),
    "guard-library": ("library", "holding", "samplePictures", "pictureMatches"),
    "guard-hub": ("maxPlugins",),
    "guard-sample-folders": ("sampleFolders", "folderScans"),
    "guard-links": ("taskChange", "scriptEffects", "quoteSendsPicture", "quoteAction"),
    "guard-counters": ("counters", "sequence"),
}

SETTINGS_KEYS = ("theme", "defaultSetting", "defaultCapCents", "defaultsConfirmations", "keys", "roles")
WORKSTATION_LISTS = {"seats": "seats", "connectors": "connectors", "extensions": "extensions", "standards": "standards"}

# Every list whose order survives a restart through guard-order.json.
ORDERED_LISTS = (
    "projects",
    "changes",
    "records",
    "quotes",
    "sessions",
    "messages",
    "plans",
    "rules",
    "recoveryPoints",
    *PROJECT_AREA_LISTS,
)

KNOWN_KEYS = set(SAMPLE_STATE_KEYS) | set(GUARD_STATE_KEYS)
_EXTRA_PREFIX = "guard-state-"


def _split(path: str) -> list[str]:
    return [part for part in re.split(r"[\\/]+", path) if part]


def map_display_path(display: str | None, display_root: str, real_root: Path) -> Path | None:
    """A path as a Project shows it, on disk: the part under the Project's shown folder, under its real folder."""
    if not isinstance(display, str) or not display:
        return None
    if os.path.normcase(os.path.normpath(display_root)) == os.path.normcase(os.path.normpath(str(real_root))):
        return Path(display)
    root, parts = _split(display_root), _split(display)
    if len(parts) < len(root) or [p.lower() for p in parts[: len(root)]] != [p.lower() for p in root]:
        return None
    return real_root.joinpath(*parts[len(root):])


class StateFiles:
    def __init__(self, stores: Stores) -> None:
        self.stores = stores
        self._items: dict[tuple[str, str], set[str]] = {}
        self._recovery_folders: dict[str, set[Path]] = {}
        self._studio_areas: set[str] = set()

    # ------------------------------------------------------------------ save
    def save(self, state: dict[str, Any], month: tuple[str, str]) -> None:
        stores = self.stores
        ws = stores.workstation
        for project in state["projects"]:
            if not stores.is_registered(project["id"]):
                stores.register_project(project["id"], stores.default_folder_for(project))
        project_ids = [p["id"] for p in state["projects"]]
        stores.save_registry(project_ids)
        known = set(project_ids)

        for name, file in WORKSTATION_LISTS.items():
            ws.write(file, state.get(name, []))
        ws.write("settings", {key: state.get(key) for key in SETTINGS_KEYS})
        for file, keys in STUDIO_PARTS.items():
            ws.write_area(file, {key: state.get(key) for key in keys})
        written_areas: set[str] = set()
        for name, value in state.get("areas", {}).items():
            ws.write_area(name, value)
            written_areas.add(name)
        for key, value in state.items():
            if key not in KNOWN_KEYS and key != "scene":
                ws.write_area(f"{_EXTRA_PREFIX}{key}", {"value": value})
                written_areas.add(f"{_EXTRA_PREFIX}{key}")
        for gone in self._studio_areas - written_areas:
            path = ws.paths.area_json(gone)
            path.unlink(missing_ok=True)
            stores.writer.forget(path)
        self._studio_areas = written_areas
        ws.write_area("guard-order", {name: [i.get("id") for i in state.get(name, []) if isinstance(i, dict)] for name in ORDERED_LISTS})

        orphans: dict[str, Any] = {}
        by_project = {pid: self._project_part() for pid in project_ids}
        for name in ("changes", "records", "quotes", "sessions", "messages", "plans", "rules", "recoveryPoints", *PROJECT_AREA_LISTS):
            for item in state.get(name, []):
                pid = item.get("projectId") if isinstance(item, dict) else None
                if pid in known:
                    by_project[pid][name].append(item)
                else:
                    orphans.setdefault(name, []).append(item)
        for name in ("lockedSets", "lockedObjects", "spendLines"):
            for pid, value in state.get(name, {}).items():
                if pid not in known:
                    orphans.setdefault(name, {})[pid] = value
        ws.write_area("guard-orphans", orphans)

        for project in state["projects"]:
            self._save_project(project, by_project[project["id"]], state, month)

    @staticmethod
    def _project_part() -> dict[str, list[Any]]:
        return {name: [] for name in ("changes", "records", "quotes", "sessions", "messages", "plans", "rules", "recoveryPoints", *PROJECT_AREA_LISTS)}

    def _save_project(self, project: dict[str, Any], part: dict[str, list[Any]], state: dict[str, Any], month: tuple[str, str]) -> None:
        pid = project["id"]
        store = self.stores.project(pid)
        store.write_project(project)
        store.write_rules(part["rules"])
        store.write_locked_set(state.get("lockedObjects", {}).get(pid, {}), state.get("lockedSets", {}).get(pid))
        if pid in state.get("spendLines", {}):
            store.write_spend(month[0], month[1], state["spendLines"][pid])
        store.write_messages(part["messages"])
        store.write_plans(part["plans"])
        for name, file in PROJECT_AREA_LISTS.items():
            store.write_area(file, part[name])

        writer = self.stores.writer
        paths = store.paths
        self._save_items(pid, "changes", part["changes"], lambda c: paths.change_json(c["id"]), writer)
        self._save_items(pid, "records", part["records"], lambda r: paths.record_json(r["changeId"]), writer)
        self._save_items(pid, "quotes", part["quotes"], lambda q: paths.quote_json(q["id"]), writer)
        self._save_items(pid, "sessions", part["sessions"], lambda s: paths.session_json(s["id"]), writer)
        self._save_recovery(project, part["recoveryPoints"])

    def _save_items(self, pid: str, kind: str, items: list[dict[str, Any]], path_of: Any, writer: Any) -> None:
        written: set[str] = set()
        for item in items:
            path = path_of(item)
            writer.write_json(path, item)
            written.add(str(path))
        for gone in self._items.get((pid, kind), set()) - written:
            try:
                Path(gone).unlink()
            except FileNotFoundError:
                pass
            writer.forget(Path(gone))
        self._items[(pid, kind)] = written

    def scene_folder_of(self, project: dict[str, Any], point: dict[str, Any]) -> Path:
        """The real scene folder whose `_sthyra_recovery/` holds this Recovery Point."""
        real = self.stores.folder_of(project["id"])
        mapped = map_display_path(point.get("folder"), project.get("folder") or "", real)
        if mapped is None:
            return real / "Scenes"
        return mapped.parent if mapped.name == RECOVERY_FOLDER else mapped

    def _save_recovery(self, project: dict[str, Any], points: list[dict[str, Any]]) -> None:
        pid = project["id"]
        real = self.stores.folder_of(pid)
        groups: dict[Path, list[dict[str, Any]]] = {}
        for point in points:
            groups.setdefault(self.scene_folder_of(project, point), []).append(point)
        folders = self._recovery_folders.get(pid, set()) | set(groups)
        for folder in folders:
            index = self.stores.recovery(folder).index_json
            self.stores.writer.write_json(index, {"points": groups.get(folder, [])})
        self._recovery_folders[pid] = folders
        listed = sorted(str(f.relative_to(real)) if f.is_relative_to(real) else str(f) for f in folders)
        self.stores.project(pid).write_area("guard-recovery", {"sceneFolders": listed})

    # ------------------------------------------------------------------ load
    def load(self, month: tuple[str, str]) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]]]:
        stores = self.stores
        ws = stores.workstation
        state = empty_state()
        project_ids = stores.load_registry()

        for name, file in WORKSTATION_LISTS.items():
            state[name] = ws.read(file, [])
        settings = ws.read("settings", {}) or {}
        for name in SETTINGS_KEYS:
            if settings.get(name) is not None:
                state[name] = settings.get(name)
        for file, keys in STUDIO_PARTS.items():
            part = ws.read_area(file, {}) or {}
            for name in keys:
                if part.get(name) is not None:
                    state[name] = part.get(name)

        areas_dir = ws.paths.areas_dir
        if areas_dir.is_dir():
            for path in sorted(areas_dir.glob("*.json")):
                name = path.stem
                if name.startswith(_EXTRA_PREFIX):
                    value = ws.read_area(name, {}) or {}
                    state[name[len(_EXTRA_PREFIX):]] = value.get("value")
                    self._studio_areas.add(name)
                elif not name.startswith("guard-"):
                    state["areas"][name] = ws.read_area(name)
                    self._studio_areas.add(name)

        lists: dict[str, list[Any]] = {name: [] for name in ORDERED_LISTS if name != "projects"}
        for pid in project_ids:
            store = stores.project(pid)
            project = store.read_project()
            if project is None:
                continue
            state["projects"].append(project)
            lists["rules"] += store.read_rules()
            locked = store.read_locked_set() or {}
            state["lockedObjects"][pid] = locked.get("objects") or {}
            if locked.get("meta") is not None:
                state["lockedSets"][pid] = locked["meta"]
            if store.paths.spend_json(*month).is_file():
                state["spendLines"][pid] = store.read_spend(*month)
            lists["messages"] += store.read_messages()
            lists["plans"] += store.read_plans()
            for name, file in PROJECT_AREA_LISTS.items():
                lists[name] += store.read_area(file, []) or []
            changes = store.read_changes()
            self._items[(pid, "changes")] = {str(store.paths.change_json(c["id"])) for c in changes}
            lists["changes"] += changes
            records = store.read_records()
            self._items[(pid, "records")] = {str(store.paths.record_json(r["changeId"])) for r in records}
            lists["records"] += records
            quotes = store.read_quotes()
            self._items[(pid, "quotes")] = {str(store.paths.quote_json(q["id"])) for q in quotes}
            lists["quotes"] += quotes
            sessions = store.read_sessions()
            self._items[(pid, "sessions")] = {str(store.paths.session_json(s["id"])) for s in sessions}
            lists["sessions"] += sessions
            lists["recoveryPoints"] += self._load_recovery(pid, store)

        orphans = ws.read_area("guard-orphans", {}) or {}
        for name, value in orphans.items():
            if name in lists and isinstance(value, list):
                lists[name] += value
            elif name in ("lockedSets", "lockedObjects", "spendLines") and isinstance(value, dict):
                state[name].update(value)

        order = ws.read_area("guard-order", {}) or {}
        for name, items in lists.items():
            state[name] = _in_order(items, order.get(name, []))
        state["projects"] = _in_order(state["projects"], order.get("projects", []))

        history = {pid: stores.history.read(pid) for pid in project_ids}
        return state, history

    def _load_recovery(self, pid: str, store: Any) -> list[dict[str, Any]]:
        real = self.stores.folder_of(pid)
        listed = (store.read_area("guard-recovery", {}) or {}).get("sceneFolders", [])
        folders = {Path(f) if Path(f).is_absolute() else real / f for f in listed}
        self._recovery_folders[pid] = folders
        points: list[dict[str, Any]] = []
        for folder in sorted(folders):
            recovery = self.stores.recovery(folder)
            if recovery.index_json.is_file():
                self.stores.writer.remember(recovery.index_json, recovery.index_json.read_text(encoding="utf-8"))
            points += recovery.points()
        return points


def _in_order(items: list[Any], order: list[Any]) -> list[Any]:
    position: dict[Any, int] = {}
    for i, item_id in enumerate(order):
        position.setdefault(item_id, i)
    end = len(order)
    keyed = [(position.get(item.get("id") if isinstance(item, dict) else None, end), n, item) for n, item in enumerate(items)]
    keyed.sort(key=lambda k: (k[0], k[1]))
    return [item for _, _, item in keyed]
