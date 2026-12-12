"""History on disk: append-only, one file per Seat per month (C6).

`append` is the only write. No method edits, rewrites or removes a line; a torn last line is closed off and skipped.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any, Callable

from ..clock import month_of
from ..jsonio import append_line, read_lines
from .layout import ProjectPaths


class HistoryStore:
    def __init__(self, folder_of: Callable[[str], Path]) -> None:
        """`folder_of(project_id)` answers the Project's real folder."""
        self._folder_of = folder_of
        self._lock = threading.Lock()

    def _paths(self, project_id: str) -> ProjectPaths:
        return ProjectPaths(self._folder_of(project_id))

    def file_for(self, entry: dict[str, Any], seat_id: str) -> Path:
        year, month = month_of(entry["at"])
        return self._paths(entry["projectId"]).history_file(seat_id, year, month)

    def append(self, entry: dict[str, Any], seat_id: str) -> Path:
        """Appends one HistoryEntry to `<seatId>-<YYYY>-<MM>.jsonl` of its Project and fsyncs it."""
        path = self.file_for(entry, seat_id)
        with self._lock:
            append_line(path, entry)
        return path

    def files(self, project_id: str) -> list[Path]:
        folder = self._paths(project_id).history_dir
        if not folder.is_dir():
            return []
        return sorted(p for p in folder.iterdir() if p.suffix == ".jsonl" and p.is_file())

    def read(self, project_id: str) -> list[dict[str, Any]]:
        """Every entry of the Project from every Seat's files, oldest first by `seq`."""
        entries: list[dict[str, Any]] = []
        for path in self.files(project_id):
            for entry in read_lines(path):
                if isinstance(entry, dict) and entry.get("projectId") == project_id:
                    entries.append(entry)
        entries.sort(key=lambda e: (e.get("seq", 0), e.get("at", ""), e.get("id", "")))
        return entries
