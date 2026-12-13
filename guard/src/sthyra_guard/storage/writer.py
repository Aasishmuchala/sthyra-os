"""Writes a file only when its text changed since the Guard last wrote or read it. Every write stays atomic."""

from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Any

from ..jsonio import dumps, write_text_atomic


class CachedWriter:
    def __init__(self) -> None:
        self._texts: dict[Path, str] = {}
        self._lock = threading.Lock()

    def remember(self, path: Path, text: str) -> None:
        """What is on disk now, as just read."""
        with self._lock:
            self._texts[path] = text

    def write_text(self, path: Path, text: str) -> bool:
        with self._lock:
            if self._texts.get(path) == text and path.exists():
                return False
            write_text_atomic(path, text)
            self._texts[path] = text
            return True

    def write_json(self, path: Path, value: Any) -> bool:
        return self.write_text(path, dumps(value, indent=2) + "\n")

    def write_lines(self, path: Path, values: list[Any]) -> bool:
        """A JSON-lines file: appends when the old text is the start of the new one, else rewrites it atomically."""
        text = "".join(dumps(v) + "\n" for v in values)
        with self._lock:
            old = self._texts.get(path)
            if old == text and path.exists():
                return False
            if old is not None and old and text.startswith(old) and path.exists() and path.stat().st_size == len(old.encode("utf-8")):
                fd = os.open(path, os.O_WRONLY | os.O_APPEND)
                try:
                    os.write(fd, text[len(old):].encode("utf-8"))
                    os.fsync(fd)
                finally:
                    os.close(fd)
            else:
                write_text_atomic(path, text)
            self._texts[path] = text
            return True

    def forget(self, path: Path) -> None:
        with self._lock:
            self._texts.pop(path, None)
