"""The Library index as the Guard's Library areas see it (T20): link, unlink, folders, search, by picture, item."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Literal

from ...clock import Clock, SystemClock, now_iso
from .db import IndexDb
from .lookalike import LookAlikeModel, StandInLookAlike
from .scanner import ScanResult, scan_folder
from .search import search_by_picture, search_words

Storage = Literal["workstation", "nas", "external-drive"]


def _folder(row: Any, count: int) -> dict[str, Any]:
    return {
        "id": row["id"],
        "path": row["path"],
        "label": row["label"],
        "storage": row["storage"],
        "state": row["state"],
        "itemCount": count,
        "indexedAt": row["indexed_at"],
    }


def _item(row: dict[str, Any], folder_path: str) -> dict[str, Any]:
    note = json.loads(row["licence_note"]) if row["licence_note"] else None
    return {
        "id": row["id"],
        "folderId": row["folder_id"],
        "relativePath": row["rel_path"],
        "path": str(Path(folder_path) / row["rel_path"]),
        "kind": row["kind"],
        "extension": row["extension"],
        "size": row["size"],
        "modifiedNs": row["mtime_ns"],
        "words": row["words"],
        "tags": [t for t in row["tags"].split(" ") if t],
        "licenceNote": note,
        "sourceUnknown": bool(row["source_unknown"]),
        "thumbnail": row["thumbnail"],
    }


class IndexCatalog:
    """One index at `<library dir>/index.sqlite`. Linked folders are read, never written."""

    def __init__(self, library_dir: Path, model: LookAlikeModel | None = None, clock: Clock | None = None) -> None:
        self.library_dir = Path(library_dir)
        self.thumbnails_dir = self.library_dir / "thumbnails"
        self.model: LookAlikeModel = model or StandInLookAlike()
        self.clock: Clock = clock or SystemClock()
        self.db = IndexDb(self.library_dir / "index.sqlite")

    def close(self) -> None:
        self.db.close()

    def _now(self) -> str:
        return now_iso(self.clock)

    # ---- folders ----
    def link(self, path: str | Path, label: str | None = None, storage: Storage = "workstation") -> dict[str, Any]:
        """Link a folder (by its path, never copied) and scan it once. Linking the same path again returns it."""
        resolved = str(Path(path))
        existing = self.db.one("SELECT id FROM folders WHERE path = ?", (resolved,))
        if existing is not None:
            self.rescan(existing["id"])
            return self._folder_by_id(existing["id"])
        last = self.db.one("SELECT COALESCE(MAX(CAST(SUBSTR(id, 8) AS INTEGER)), 0) AS m FROM folders")
        number = (last["m"] if last is not None else 0) + 1
        folder_id = f"folder-{number}"
        self.db.run(
            "INSERT INTO folders (id, path, label, storage, state) VALUES (?, ?, ?, ?, 'indexing')",
            (folder_id, resolved, label or Path(resolved).name or resolved, storage),
        )
        self.rescan(folder_id)
        return self._folder_by_id(folder_id)

    def unlink(self, folder_id: str) -> bool:
        """Forget a folder and its items from the index. The folder itself is not touched."""
        if self.db.one("SELECT id FROM folders WHERE id = ?", (folder_id,)) is None:
            return False
        for row in self.db.query("SELECT thumbnail FROM items WHERE folder_id = ? AND thumbnail IS NOT NULL", (folder_id,)):
            Path(row["thumbnail"]).unlink(missing_ok=True)
        self.db.delete_folder(folder_id)
        return True

    def rescan(self, folder_id: str) -> ScanResult:
        return scan_folder(self.db, folder_id, self.thumbnails_dir, self.model, self._now)

    def rescan_all(self) -> dict[str, ScanResult]:
        return {row["id"]: self.rescan(row["id"]) for row in self.db.query("SELECT id FROM folders ORDER BY id")}

    def _folder_by_id(self, folder_id: str) -> dict[str, Any]:
        row = self.db.one("SELECT * FROM folders WHERE id = ?", (folder_id,))
        assert row is not None
        counted = self.db.one("SELECT COUNT(*) AS n FROM items WHERE folder_id = ?", (folder_id,))
        return _folder(row, counted["n"] if counted is not None else 0)

    def folders(self) -> list[dict[str, Any]]:
        counts = {r["folder_id"]: r["n"] for r in self.db.query("SELECT folder_id, COUNT(*) AS n FROM items GROUP BY folder_id")}
        return [_folder(r, counts.get(r["id"], 0)) for r in self.db.query("SELECT * FROM folders ORDER BY rowid")]

    # ---- items ----
    def _paths(self) -> dict[str, str]:
        return {r["id"]: r["path"] for r in self.db.query("SELECT id, path FROM folders")}

    def search(self, text: str, kind: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        paths = self._paths()
        return [_item(row, paths[row["folder_id"]]) for row in search_words(self.db, text, kind, limit)]

    def recent(self, limit: int = 200) -> list[dict[str, Any]]:
        """The most recently changed items, newest first."""
        paths = self._paths()
        rows = self.db.query("SELECT * FROM items ORDER BY mtime_ns DESC, id LIMIT ?", (limit,))
        return [_item(dict(row), paths[row["folder_id"]]) for row in rows]

    def by_picture(self, picture: str | Path, k: int = 10, kind: str | None = None) -> list[dict[str, Any]]:
        """The items most like a picture, best first, each with `similarity` 0..1."""
        paths = self._paths()
        found = search_by_picture(self.db, self.model, Path(picture), k, kind)
        return [{**_item(row, paths[row["folder_id"]]), "similarity": similarity} for row, similarity in found]

    def item(self, item_id: int) -> dict[str, Any] | None:
        row = self.db.one("SELECT * FROM items WHERE id = ?", (item_id,))
        if row is None:
            return None
        return _item(dict(row), self._paths()[row["folder_id"]])

    def set_licence_note(self, item_id: int, note: dict[str, Any] | None) -> None:
        """Keep a Licence Note with an item. Without one the item shows as "source unknown"."""
        self.db.run(
            "UPDATE items SET licence_note = ?, source_unknown = ? WHERE id = ?",
            (json.dumps(note) if note is not None else None, 0 if note is not None else 1, item_id),
        )

    def set_tags(self, item_id: int, tags: list[str]) -> None:
        self.db.set_tags(item_id, " ".join(t.lower() for t in tags))
