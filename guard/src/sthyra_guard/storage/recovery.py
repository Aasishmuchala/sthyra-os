"""Recovery Points on disk: `<scene folder>/_sthyra_recovery/`, the files and `index.json`, the last five (C6)."""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path
from typing import Any

from ..jsonio import read_json, write_json_atomic
from .layout import RECOVERY_FOLDER

KEEP = 5


def _file_name(name: object) -> str:
    """A scene file name (spaces allowed), never a path."""
    if (
        not isinstance(name, str)
        or name in ("", ".", "..")
        or any(c in name for c in "/\\\x00:")
        or name.startswith(".")
    ):
        raise ValueError(f"{name!r} cannot name a Recovery Point file")
    return name


class RecoveryStore:
    def __init__(self, scene_folder: Path) -> None:
        self.scene_folder = Path(scene_folder)

    @property
    def folder(self) -> Path:
        return self.scene_folder / RECOVERY_FOLDER

    @property
    def index_json(self) -> Path:
        return self.folder / "index.json"

    def points(self) -> list[dict[str, Any]]:
        """The index, oldest first."""
        data = read_json(self.index_json, None)
        if not isinstance(data, dict) or not isinstance(data.get("points"), list):
            return []
        return [p for p in data["points"] if isinstance(p, dict)]

    def write_index(self, points: list[dict[str, Any]]) -> None:
        write_json_atomic(self.index_json, {"points": points})

    def file_of(self, point: dict[str, Any]) -> Path:
        return self.folder / _file_name(point.get("fileName"))

    def add(self, point: dict[str, Any], source: Path | None = None) -> list[dict[str, Any]]:
        """Copies `source` in as the point's file (atomically), adds the point, and keeps the newest five.

        Answers the points that were let go; their files are removed after the index no longer names them.
        """
        target = self.file_of(point)
        self.folder.mkdir(parents=True, exist_ok=True)
        if source is not None:
            fd, temp = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=self.folder)
            os.close(fd)
            try:
                shutil.copyfile(source, temp)
                with open(temp, "rb+") as handle:
                    os.fsync(handle.fileno())
                os.replace(temp, target)
            except BaseException:
                try:
                    os.unlink(temp)
                except FileNotFoundError:
                    pass
                raise
        points = [p for p in self.points() if p.get("id") != point["id"]] + [point]
        kept, dropped = points[-KEEP:], points[:-KEEP]
        self.write_index(kept)
        kept_files = {p.get("fileName") for p in kept}
        for old in dropped:
            if old.get("fileName") in kept_files:
                continue
            try:
                self.file_of(old).unlink()
            except (FileNotFoundError, ValueError):
                pass
        return dropped
