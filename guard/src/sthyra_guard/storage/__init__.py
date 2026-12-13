"""Where the Guard keeps things on disk (C6). Every write is atomic except History lines (append and fsync)."""

from __future__ import annotations

import hashlib
import threading
from pathlib import Path
from typing import Any, Literal

from ..config import GuardConfig
from .changes import ChangesStore
from .history import HistoryStore
from .layout import RECOVERY_FOLDER, ProjectPaths, WorkstationPaths, safe_name
from .projects import ProjectStore
from .recovery import RecoveryStore
from .workstation import WorkstationStore
from .writer import CachedWriter

__all__ = [
    "RECOVERY_FOLDER",
    "AreaStore",
    "ChangesStore",
    "HistoryStore",
    "ProjectPaths",
    "ProjectStore",
    "RecoveryStore",
    "StudioAreaStore",
    "Stores",
    "WorkstationPaths",
    "WorkstationStore",
    "safe_name",
]


class AreaStore:
    """An area's per-Project data: `<project folder>/.sthyra/areas/<area>.json`."""

    def __init__(self, stores: Stores, name: str) -> None:
        self._stores = stores
        self.name = safe_name(name)

    def read(self, project_id: str, default: Any = None) -> Any:
        return self._stores.project(project_id).read_area(self.name, default)

    def write(self, project_id: str, value: Any) -> bool:
        return self._stores.project(project_id).write_area(self.name, value)


class StudioAreaStore:
    """An area's studio-wide data: `<data folder>/workstation/areas/<area>.json`."""

    def __init__(self, stores: Stores, name: str) -> None:
        self._stores = stores
        self.name = safe_name(name)

    def read(self, default: Any = None) -> Any:
        return self._stores.workstation.read_area(self.name, default)

    def write(self, value: Any) -> bool:
        return self._stores.workstation.write_area(self.name, value)


class Stores:
    """Every store of one Guard, sharing one writer, with the Project registry (id to real folder)."""

    def __init__(self, config: GuardConfig) -> None:
        self.config = config
        self.writer = CachedWriter()
        self.workstation = WorkstationStore(config.workstation_dir, self.writer)
        self.history = HistoryStore(self.folder_of)
        self._registry: dict[str, Path] = {}
        self._lock = threading.Lock()

    # ---- the Project registry (workstation/projects.json) ----
    def load_registry(self) -> list[str]:
        rows = self.workstation.read_registry()
        with self._lock:
            self._registry = {row["id"]: Path(row["folder"]) for row in rows}
        return [row["id"] for row in rows]

    def registered(self) -> list[str]:
        with self._lock:
            return list(self._registry)

    def register_project(self, project_id: str, folder: Path) -> None:
        with self._lock:
            self._registry[project_id] = Path(folder)

    def unregister_project(self, project_id: str) -> None:
        with self._lock:
            self._registry.pop(project_id, None)

    def save_registry(self, order: list[str] | None = None) -> bool:
        with self._lock:
            ids = [pid for pid in (order or []) if pid in self._registry]
            ids += [pid for pid in self._registry if pid not in ids]
            rows = [{"id": pid, "folder": str(self._registry[pid])} for pid in ids]
        return self.workstation.write_registry(rows)

    def is_registered(self, project_id: str) -> bool:
        with self._lock:
            return project_id in self._registry

    def folder_of(self, project_id: str) -> Path:
        """The Project's real folder. A Project the registry does not know files under `workstation/unfiled/`."""
        with self._lock:
            folder = self._registry.get(project_id)
        if folder is not None:
            return folder
        digest = hashlib.sha256(str(project_id).encode("utf-8")).hexdigest()[:16]
        return self.config.workstation_dir / "unfiled" / digest

    def default_folder_for(self, project: dict[str, Any]) -> Path:
        """Where a new Project's folder is: in the stand-in world on the Mac, else the folder the Project names."""
        if self.config.uses_stand_in:
            return self.config.stand_in_dir / "projects" / safe_name(project["id"])
        return Path(project["folder"])

    # ---- the stores ----
    def project(self, project_id: str) -> ProjectStore:
        return ProjectStore(self.folder_of(project_id), self.writer)

    def changes(self, project_id: str) -> ChangesStore:
        return ChangesStore(self.folder_of(project_id))

    def recovery(self, scene_folder: Path) -> RecoveryStore:
        return RecoveryStore(scene_folder)

    def area_store(self, name: str, scope: Literal["project", "studio"] = "project") -> AreaStore | StudioAreaStore:
        if scope == "project":
            return AreaStore(self, name)
        if scope == "studio":
            return StudioAreaStore(self, name)
        raise ValueError(f"{scope!r} is not an area scope")
