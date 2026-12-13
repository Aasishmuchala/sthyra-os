"""The workstation's own files under `<data folder>/workstation/` (C6)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..jsonio import loads
from .layout import WorkstationPaths
from .writer import CachedWriter


class WorkstationStore:
    def __init__(self, folder: Path, writer: CachedWriter | None = None) -> None:
        self.paths = WorkstationPaths(Path(folder))
        self.writer = writer or CachedWriter()

    def _read(self, path: Path, default: Any) -> Any:
        try:
            text = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return default
        self.writer.remember(path, text)
        return loads(text)

    def exists(self) -> bool:
        """A Guard has run here before: the Project registry is on disk."""
        return self.paths.projects_json.is_file()

    def read(self, name: str, default: Any = None) -> Any:
        """One of settings, seats, projects, workflows, connectors, sources, extensions, standards."""
        return self._read(self._path(name), default)

    def write(self, name: str, value: Any) -> bool:
        return self.writer.write_json(self._path(name), value)

    def read_area(self, area: str, default: Any = None) -> Any:
        return self._read(self.paths.area_json(area), default)

    def write_area(self, area: str, value: Any) -> bool:
        return self.writer.write_json(self.paths.area_json(area), value)

    # projects.json: { projects: [{ id, folder }] }, the order the Guard lists them in
    def read_registry(self) -> list[dict[str, str]]:
        data = self.read("projects", {"projects": []})
        rows = data.get("projects", []) if isinstance(data, dict) else []
        return [r for r in rows if isinstance(r, dict) and isinstance(r.get("id"), str) and isinstance(r.get("folder"), str)]

    def write_registry(self, rows: list[dict[str, str]]) -> bool:
        return self.write("projects", {"projects": rows})

    _NAMES = {
        "settings": "settings_json",
        "seats": "seats_json",
        "projects": "projects_json",
        "workflows": "workflows_json",
        "connectors": "connectors_json",
        "sources": "sources_json",
        "extensions": "extensions_json",
        "standards": "standards_json",
    }

    def _path(self, name: str) -> Path:
        attribute = self._NAMES.get(name)
        if attribute is None:
            raise ValueError(f"{name!r} is not a workstation file")
        return getattr(self.paths, attribute)
