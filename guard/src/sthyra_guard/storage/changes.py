"""Changes and their Change Records on disk: `changes/<changeId>/change.json`, `record.json`, `files/` (C6)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..jsonio import read_json, write_json_atomic
from .layout import ProjectPaths


class ChangesStore:
    def __init__(self, project_folder: Path) -> None:
        self.paths = ProjectPaths(project_folder)

    def write_change(self, change: dict[str, Any]) -> Path:
        path = self.paths.change_json(change["id"])
        write_json_atomic(path, change)
        return path

    def read_change(self, change_id: str) -> dict[str, Any] | None:
        return read_json(self.paths.change_json(change_id), None)

    def change_ids(self) -> list[str]:
        folder = self.paths.changes_dir
        if not folder.is_dir():
            return []
        return sorted(p.name for p in folder.iterdir() if (p / "change.json").is_file())

    def changes(self) -> list[dict[str, Any]]:
        out = []
        for change_id in self.change_ids():
            change = self.read_change(change_id)
            if change is not None:
                out.append(change)
        return out

    def write_record(self, record: dict[str, Any]) -> Path:
        """A Change Record goes beside its Change."""
        path = self.paths.record_json(record["changeId"])
        write_json_atomic(path, record)
        return path

    def read_record(self, change_id: str) -> dict[str, Any] | None:
        return read_json(self.paths.record_json(change_id), None)

    def record_ids(self) -> list[str]:
        folder = self.paths.changes_dir
        if not folder.is_dir():
            return []
        return sorted(p.name for p in folder.iterdir() if (p / "record.json").is_file())

    def records(self) -> list[dict[str, Any]]:
        out = []
        for change_id in self.record_ids():
            record = self.read_record(change_id)
            if record is not None:
                out.append(record)
        return out

    def files_dir(self, change_id: str) -> Path:
        """Where a Change Record keeps what it needs to reverse (old material, and so on). Made on first use."""
        folder = self.paths.change_files(change_id)
        folder.mkdir(parents=True, exist_ok=True)
        return folder
