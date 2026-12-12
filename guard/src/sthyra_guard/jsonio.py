"""JSON in and out, strictly (rule 10), and the two ways the Guard writes a file.

Every write is atomic (a temp file beside the target, fsync, rename), except History lines, which are appended and
fsynced one at a time (C6).
"""

from __future__ import annotations

import json
import math
import os
import tempfile
from pathlib import Path
from typing import Any, Iterator

from .errors import UNDEFINED


class StrictJsonError(ValueError):
    """The text is not JSON the Guard accepts."""


def _refuse_constant(name: str) -> Any:
    raise StrictJsonError(f"{name} is not a JSON number")


def loads(text: str | bytes) -> Any:
    """Parses JSON, refusing `NaN`, `Infinity` and `-Infinity`."""
    try:
        return json.loads(text, parse_constant=_refuse_constant)
    except StrictJsonError:
        raise
    except (ValueError, TypeError) as error:
        raise StrictJsonError(str(error)) from None


def dumps(value: Any, *, indent: int | None = None) -> str:
    """Compact JSON (or indented), non-ASCII kept as is, never `NaN`."""
    if indent is None:
        return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return json.dumps(value, ensure_ascii=False, allow_nan=False, indent=indent)


def clone(value: Any) -> Any:
    """`clone` of store.ts: a deep copy through JSON. UNDEFINED stays UNDEFINED."""
    if value is UNDEFINED:
        return value
    return json.loads(json.dumps(value, allow_nan=False))


def is_number(value: object) -> bool:
    """A JSON number: an int or a finite float, never a bool (rule 10)."""
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    return isinstance(value, float) and math.isfinite(value)


def js_string(value: object) -> str:
    """`String(value)` as JavaScript writes it inside a template literal."""
    if value is None:
        return "null"
    if value is UNDEFINED:
        return "undefined"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, float):
        if value.is_integer() and abs(value) < 1e21:
            return str(int(value))
        return repr(value)
    if isinstance(value, list):
        return ",".join("" if v is None else js_string(v) for v in value)
    if isinstance(value, dict):
        return "[object Object]"
    return str(value)


def read_json(path: Path, default: Any = UNDEFINED) -> Any:
    """The parsed file; `default` when it does not exist (FileNotFoundError when no default is given)."""
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        if default is UNDEFINED:
            raise
        return default
    return loads(text)


def _fsync_dir(folder: Path) -> None:
    try:
        fd = os.open(folder, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def write_text_atomic(path: Path, text: str) -> None:
    """Writes the whole file or nothing: a temp file in the same folder, fsync, then rename over the target."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, path)
    except BaseException:
        try:
            os.unlink(temp)
        except FileNotFoundError:
            pass
        raise
    _fsync_dir(path.parent)


def write_json_atomic(path: Path, value: Any, *, indent: int | None = 2) -> str:
    """Writes `value` as JSON atomically and answers the text written."""
    text = dumps(value, indent=indent) + "\n"
    write_text_atomic(path, text)
    return text


def append_line(path: Path, value: Any) -> None:
    """Appends one JSON line and fsyncs it. A torn last line from a crash is closed off first, never edited."""
    path.parent.mkdir(parents=True, exist_ok=True)
    line = dumps(value)
    if "\n" in line:
        raise ValueError("a JSON line cannot hold a newline")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)
    try:
        size = os.fstat(fd).st_size
        prefix = b""
        if size > 0:
            with open(path, "rb") as reader:
                reader.seek(size - 1)
                if reader.read(1) != b"\n":
                    prefix = b"\n"
        os.write(fd, prefix + line.encode("utf-8") + b"\n")
        os.fsync(fd)
    finally:
        os.close(fd)


def read_lines(path: Path) -> Iterator[Any]:
    """Each JSON line of a file, in order. A line that does not parse (a torn write) is skipped."""
    try:
        handle = open(path, encoding="utf-8")
    except FileNotFoundError:
        return
    with handle:
        for raw in handle:
            raw = raw.strip()
            if not raw:
                continue
            try:
                yield loads(raw)
            except StrictJsonError:
                continue
