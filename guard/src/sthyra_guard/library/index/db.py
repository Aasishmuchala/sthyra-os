"""The index's database: sqlite3 at <data>/library/index.sqlite, one connection per index, one writer."""

from __future__ import annotations

import sqlite3
import struct
import threading
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  storage TEXT NOT NULL,
  state TEXT NOT NULL,
  indexed_at TEXT
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  kind TEXT NOT NULL,
  extension TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime_ns INTEGER NOT NULL,
  words TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  licence_note TEXT,
  source_unknown INTEGER NOT NULL DEFAULT 1,
  thumbnail TEXT,
  signature BLOB,
  signature_model TEXT,
  UNIQUE (folder_id, rel_path)
);
CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(words, tags);
"""


def pack(signature: list[float]) -> bytes:
    return struct.pack(f"<{len(signature)}f", *signature)


def unpack(blob: bytes) -> list[float]:
    return list(struct.unpack(f"<{len(blob) // 4}f", blob))


class IndexDb:
    """Thin wrapper: a lock around one connection (the Guard calls it from request threads)."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(str(path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self.conn.commit()

    def close(self) -> None:
        with self.lock:
            self.conn.close()

    def query(self, sql: str, params: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self.lock:
            return self.conn.execute(sql, params).fetchall()

    def one(self, sql: str, params: tuple[Any, ...] = ()) -> sqlite3.Row | None:
        with self.lock:
            return self.conn.execute(sql, params).fetchone()

    def run(self, sql: str, params: tuple[Any, ...] = ()) -> sqlite3.Cursor:
        with self.lock:
            cursor = self.conn.execute(sql, params)
            self.conn.commit()
            return cursor

    # ---- items and their search rows move together ----
    def put_item(self, folder_id: str, rel_path: str, fields: dict[str, Any]) -> int:
        """Insert or update the item at (folder, path); returns its id. Search rows follow."""
        with self.lock:
            row = self.conn.execute(
                "SELECT id FROM items WHERE folder_id = ? AND rel_path = ?", (folder_id, rel_path)
            ).fetchone()
            if row is None:
                names = ", ".join(["folder_id", "rel_path", *fields])
                marks = ", ".join("?" for _ in range(len(fields) + 2))
                item_id = self.conn.execute(
                    f"INSERT INTO items ({names}) VALUES ({marks})", (folder_id, rel_path, *fields.values())
                ).lastrowid
            else:
                item_id = row["id"]
                columns = ", ".join(f"{name} = ?" for name in fields)
                self.conn.execute(f"UPDATE items SET {columns} WHERE id = ?", (*fields.values(), item_id))
            current = self.conn.execute("SELECT words, tags FROM items WHERE id = ?", (item_id,)).fetchone()
            self._index_words(item_id, current["words"], current["tags"])
            self.conn.commit()
            assert item_id is not None
            return item_id

    def _index_words(self, item_id: int, words: str, tags: str) -> None:
        self.conn.execute("DELETE FROM items_fts WHERE rowid = ?", (item_id,))
        self.conn.execute("INSERT INTO items_fts (rowid, words, tags) VALUES (?, ?, ?)", (item_id, words, tags))

    def delete_item(self, item_id: int) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM items_fts WHERE rowid = ?", (item_id,))
            self.conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
            self.conn.commit()

    def set_tags(self, item_id: int, tags: str) -> None:
        with self.lock:
            self.conn.execute("UPDATE items SET tags = ? WHERE id = ?", (tags, item_id))
            row = self.conn.execute("SELECT words FROM items WHERE id = ?", (item_id,)).fetchone()
            if row is not None:
                self._index_words(item_id, row["words"], tags)
            self.conn.commit()

    def delete_folder(self, folder_id: str) -> None:
        with self.lock:
            self.conn.execute(
                "DELETE FROM items_fts WHERE rowid IN (SELECT id FROM items WHERE folder_id = ?)", (folder_id,)
            )
            self.conn.execute("DELETE FROM items WHERE folder_id = ?", (folder_id,))
            self.conn.execute("DELETE FROM folders WHERE id = ?", (folder_id,))
            self.conn.commit()
