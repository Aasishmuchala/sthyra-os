"""The polling scan: walk a linked folder and bring the index in line. Read-only on the linked folder (ADR-0006).

No file-system events: network shares do not deliver them reliably, so the Guard scans on a timer and on request.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .db import IndexDb, pack
from .kinds import RASTER_KINDS, extension_of, kind_of
from .lookalike import LookAlikeModel
from .thumbs import make_thumbnail

_WORD = re.compile(r"[A-Za-z0-9]+")
_CAMEL = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")


@dataclass
class ScanResult:
    added: int = 0
    updated: int = 0
    removed: int = 0
    unchanged: int = 0
    offline: bool = False


def words_of(rel_path: str) -> str:
    """Searchable words of a relative path: its folder names and file name, split at punctuation and camel case."""
    out: list[str] = []
    parts = re.split(r"[\\/]", rel_path)
    parts[-1] = parts[-1].rsplit(".", 1)[0]
    for part in parts:
        stem = part
        for piece in _WORD.findall(_CAMEL.sub(" ", stem)):
            lowered = piece.lower()
            if lowered not in out:
                out.append(lowered)
    return " ".join(out)


def walk(root: Path):
    """(relative path with '/', absolute path, size, mtime_ns) of every file of a kind the Library indexes."""
    for here, dirs, files in os.walk(root):
        dirs.sort()
        for name in sorted(files):
            if kind_of(name) is None:
                continue
            absolute = Path(here) / name
            try:
                stat = absolute.stat()
            except OSError:
                continue
            yield absolute.relative_to(root).as_posix(), absolute, stat.st_size, stat.st_mtime_ns


def scan_folder(
    db: IndexDb,
    folder_id: str,
    thumbnails_dir: Path,
    model: LookAlikeModel,
    now_iso: Callable[[], str],
) -> ScanResult:
    """One pass over a folder: add, update and remove by path, size and modified time."""
    folder = db.one("SELECT * FROM folders WHERE id = ?", (folder_id,))
    if folder is None:
        raise KeyError(folder_id)
    root = Path(folder["path"])
    result = ScanResult()
    if not root.is_dir():
        # The drive is unplugged or the share is gone: say so, and keep every item (nothing is forgotten).
        db.run("UPDATE folders SET state = 'drive-offline' WHERE id = ?", (folder_id,))
        result.offline = True
        return result

    known = {
        row["rel_path"]: row
        for row in db.query("SELECT id, rel_path, size, mtime_ns, signature_model, thumbnail FROM items WHERE folder_id = ?", (folder_id,))
    }
    seen: set[str] = set()
    for rel_path, absolute, size, mtime_ns in walk(root):
        seen.add(rel_path)
        row = known.get(rel_path)
        if row is not None and row["size"] == size and row["mtime_ns"] == mtime_ns:
            if row["signature_model"] == model.name or kind_of(rel_path) not in RASTER_KINDS:
                result.unchanged += 1
                continue
        kind = kind_of(rel_path)
        assert kind is not None
        fields: dict[str, object] = {
            "kind": kind,
            "extension": extension_of(rel_path),
            "size": size,
            "mtime_ns": mtime_ns,
            "words": words_of(rel_path),
            "thumbnail": None,
            "signature": None,
            "signature_model": None,
        }
        if row is None:
            result.added += 1
        else:
            result.updated += 1
        item_id = db.put_item(folder_id, rel_path, fields)
        if kind in RASTER_KINDS:
            later: dict[str, object] = {}
            thumb = thumbnails_dir / f"{item_id}.jpg"
            if make_thumbnail(absolute, thumb):
                later["thumbnail"] = str(thumb)
            try:
                later["signature"] = pack(model.embed(absolute))
                later["signature_model"] = model.name
            except Exception:
                # A picture Pillow cannot read stays in the index by its words, with no signature.
                pass
            if later:
                db.put_item(folder_id, rel_path, later)

    for rel_path, row in known.items():
        if rel_path not in seen:
            if row["thumbnail"]:
                Path(row["thumbnail"]).unlink(missing_ok=True)
            db.delete_item(row["id"])
            result.removed += 1

    db.run("UPDATE folders SET state = 'indexed', indexed_at = ? WHERE id = ?", (now_iso(), folder_id))
    return result
