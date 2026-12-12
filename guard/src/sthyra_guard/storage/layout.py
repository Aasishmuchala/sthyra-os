"""C6 made into paths: the files under a Project folder's `.sthyra/` and under the workstation folder."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

_SAFE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


def safe_name(name: str) -> str:
    """An id or area name that can be one path segment: no separators, no `..`, nothing hidden."""
    if not isinstance(name, str) or not _SAFE.match(name) or ".." in name:
        raise ValueError(f"{name!r} cannot name a file")
    return name


@dataclass(frozen=True)
class ProjectPaths:
    """`<project folder>/.sthyra/` (C6)."""

    folder: Path

    @property
    def root(self) -> Path:
        return self.folder / ".sthyra"

    @property
    def project_json(self) -> Path:
        return self.root / "project.json"

    @property
    def rules_json(self) -> Path:
        return self.root / "rules.json"

    @property
    def locked_set_json(self) -> Path:
        return self.root / "locked-set.json"

    @property
    def history_dir(self) -> Path:
        return self.root / "history"

    def history_file(self, seat_id: str, year: str, month: str) -> Path:
        return self.history_dir / f"{safe_name(seat_id)}-{year}-{month}.jsonl"

    @property
    def changes_dir(self) -> Path:
        return self.root / "changes"

    def change_dir(self, change_id: str) -> Path:
        return self.changes_dir / safe_name(change_id)

    def change_json(self, change_id: str) -> Path:
        return self.change_dir(change_id) / "change.json"

    def record_json(self, change_id: str) -> Path:
        return self.change_dir(change_id) / "record.json"

    def change_files(self, change_id: str) -> Path:
        return self.change_dir(change_id) / "files"

    @property
    def quotes_dir(self) -> Path:
        return self.root / "quotes"

    def quote_json(self, quote_id: str) -> Path:
        return self.quotes_dir / f"{safe_name(quote_id)}.json"

    @property
    def sessions_dir(self) -> Path:
        return self.root / "sessions"

    def session_json(self, session_id: str) -> Path:
        return self.sessions_dir / f"{safe_name(session_id)}.json"

    @property
    def conversation_dir(self) -> Path:
        return self.root / "conversation"

    @property
    def messages_jsonl(self) -> Path:
        return self.conversation_dir / "messages.jsonl"

    @property
    def plans_json(self) -> Path:
        return self.conversation_dir / "plans.json"

    @property
    def spend_dir(self) -> Path:
        return self.root / "spend"

    def spend_json(self, year: str, month: str) -> Path:
        return self.spend_dir / f"{year}-{month}.json"

    @property
    def versions_dir(self) -> Path:
        return self.root / "versions"

    def version_json(self, version_id: str) -> Path:
        return self.versions_dir / f"{safe_name(version_id)}.json"

    @property
    def areas_dir(self) -> Path:
        return self.root / "areas"

    def area_json(self, area: str) -> Path:
        return self.areas_dir / f"{safe_name(area)}.json"


@dataclass(frozen=True)
class WorkstationPaths:
    """`<data folder>/workstation/` (C6)."""

    folder: Path

    @property
    def settings_json(self) -> Path:
        return self.folder / "settings.json"

    @property
    def seats_json(self) -> Path:
        return self.folder / "seats.json"

    @property
    def projects_json(self) -> Path:
        """The registry: Project id to its folder, in the order the Guard lists them."""
        return self.folder / "projects.json"

    @property
    def workflows_json(self) -> Path:
        return self.folder / "workflows.json"

    @property
    def connectors_json(self) -> Path:
        return self.folder / "connectors.json"

    @property
    def sources_json(self) -> Path:
        return self.folder / "sources.json"

    @property
    def extensions_json(self) -> Path:
        return self.folder / "extensions.json"

    @property
    def standards_json(self) -> Path:
        return self.folder / "standards.json"

    @property
    def areas_dir(self) -> Path:
        return self.folder / "areas"

    def area_json(self, area: str) -> Path:
        return self.areas_dir / f"{safe_name(area)}.json"


RECOVERY_FOLDER = "_sthyra_recovery"
