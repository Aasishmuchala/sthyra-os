"""One Project's own files under `<project folder>/.sthyra/` (C6), apart from History, Changes and Recovery Points."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..jsonio import loads, read_lines
from .changes import ChangesStore
from .layout import ProjectPaths
from .writer import CachedWriter


class ProjectStore:
    def __init__(self, folder: Path, writer: CachedWriter | None = None) -> None:
        self.folder = Path(folder)
        self.paths = ProjectPaths(self.folder)
        self.writer = writer or CachedWriter()
        self.changes = ChangesStore(self.folder)

    def _read(self, path: Path, default: Any) -> Any:
        try:
            text = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return default
        self.writer.remember(path, text)
        return loads(text)

    def exists(self) -> bool:
        return self.paths.project_json.is_file()

    # project.json: the Project (name, setting, cap, archived, Attached Scene, and the rest of its card)
    def read_project(self) -> dict[str, Any] | None:
        return self._read(self.paths.project_json, None)

    def write_project(self, project: dict[str, Any]) -> bool:
        return self.writer.write_json(self.paths.project_json, project)

    # rules.json: Standing Rules
    def read_rules(self) -> list[dict[str, Any]]:
        return self._read(self.paths.rules_json, [])

    def write_rules(self, rules: list[dict[str, Any]]) -> bool:
        return self.writer.write_json(self.paths.rules_json, rules)

    # locked-set.json: { objects: {id: {name, fingerprint}}, meta: LockedSetMeta }
    def read_locked_set(self) -> dict[str, Any] | None:
        return self._read(self.paths.locked_set_json, None)

    def write_locked_set(self, objects: dict[str, Any], meta: dict[str, Any] | None) -> bool:
        return self.writer.write_json(self.paths.locked_set_json, {"objects": objects, "meta": meta})

    # changes/<changeId>/change.json and record.json
    def read_changes(self) -> list[dict[str, Any]]:
        found = (self._read(self.paths.change_json(i), None) for i in self.changes.change_ids())
        return [c for c in found if isinstance(c, dict)]

    def read_records(self) -> list[dict[str, Any]]:
        found = (self._read(self.paths.record_json(i), None) for i in self.changes.record_ids())
        return [r for r in found if isinstance(r, dict)]

    # quotes/<quoteId>.json
    def read_quotes(self) -> list[dict[str, Any]]:
        return self._read_folder(self.paths.quotes_dir)

    def write_quote(self, quote: dict[str, Any]) -> bool:
        return self.writer.write_json(self.paths.quote_json(quote["id"]), quote)

    # sessions/<sessionId>.json
    def read_sessions(self) -> list[dict[str, Any]]:
        return self._read_folder(self.paths.sessions_dir)

    def write_session(self, session: dict[str, Any]) -> bool:
        return self.writer.write_json(self.paths.session_json(session["id"]), session)

    # conversation/messages.jsonl and conversation/plans.json
    def read_messages(self) -> list[dict[str, Any]]:
        path = self.paths.messages_jsonl
        messages = [m for m in read_lines(path) if isinstance(m, dict)]
        if path.exists():
            self.writer.remember(path, path.read_text(encoding="utf-8"))
        return messages

    def write_messages(self, messages: list[dict[str, Any]]) -> bool:
        return self.writer.write_lines(self.paths.messages_jsonl, messages)

    def read_plans(self) -> list[dict[str, Any]]:
        return self._read(self.paths.plans_json, [])

    def write_plans(self, plans: list[dict[str, Any]]) -> bool:
        return self.writer.write_json(self.paths.plans_json, plans)

    # spend/<YYYY>-<MM>.json: the month's spend lines
    def read_spend(self, year: str, month: str) -> list[dict[str, Any]]:
        data = self._read(self.paths.spend_json(year, month), {"lines": []})
        return data.get("lines", []) if isinstance(data, dict) else []

    def write_spend(self, year: str, month: str, lines: list[dict[str, Any]]) -> bool:
        return self.writer.write_json(self.paths.spend_json(year, month), {"lines": lines})

    # versions/<versionId>.json
    def read_version(self, version_id: str) -> dict[str, Any] | None:
        return self._read(self.paths.version_json(version_id), None)

    def write_version(self, version_id: str, value: dict[str, Any]) -> bool:
        return self.writer.write_json(self.paths.version_json(version_id), value)

    # areas/<area>.json: an area's per-Project data
    def read_area(self, area: str, default: Any = None) -> Any:
        return self._read(self.paths.area_json(area), default)

    def write_area(self, area: str, value: Any) -> bool:
        return self.writer.write_json(self.paths.area_json(area), value)

    def _read_folder(self, folder: Path) -> list[dict[str, Any]]:
        if not folder.is_dir():
            return []
        out = []
        for path in sorted(folder.glob("*.json")):
            value = self._read(path, None)
            if isinstance(value, dict):
                out.append(value)
        return out
