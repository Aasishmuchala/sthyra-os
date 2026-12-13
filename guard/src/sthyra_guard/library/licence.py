"""Licence Notes: rule HF, the credit a Source asks for, and the note written beside a filed file.

A Licence Note says where a Library asset came from, its licence, the account used and the date (GLOSSARY). Rule HF:
nothing reaches the Library without one whose source, licence and date are written. When a file is filed, its note
goes beside it as `<file>.licence.json` (so the note travels with the file on a shared drive) and into the index.
A Library file with no note shows as "source unknown".
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Mapping

from ..jsonio import write_json_atomic
from ..core.text import js_trim

# Rule HF: what a Licence Note must have written before its file may be filed, in the sample's order.
REQUIRED_FIELDS: tuple[str, ...] = ("source", "licence", "date")
NOTE_SUFFIX = ".licence.json"
NOTE_VERSION = 1

# Poly Haven's API asks for this credit wherever its live results show (T13's hand-back): in the Source's results and
# in the Licence Note of every file fetched through its API. The sample world's results are not the live API.
POLY_HAVEN_CREDIT = "Powered by Poly Haven"
CREDITS: dict[str, str] = {"polyhaven": POLY_HAVEN_CREDIT}

# What an Open Source's "CC0" reads as on a Licence Note.
CC0_TEXT = "CC0, free for any use"


def missing_fields(note: Mapping[str, Any] | None) -> list[str]:
    """The fields rule HF still needs written: all three when there is no note."""
    if not note:
        return list(REQUIRED_FIELDS)
    return [name for name in REQUIRED_FIELDS if not (isinstance(note.get(name), str) and js_trim(note[name]))]


def credit_for(source_id: str | None) -> str | None:
    return CREDITS.get(source_id or "")


def licence_text(source_id: str | None, licence: str) -> str:
    """A live download's licence as its Licence Note reads it, with the credit its Source asks for."""
    text = CC0_TEXT if licence.strip().upper() == "CC0" else licence
    credit = credit_for(source_id)
    return f"{text}. {credit}." if credit else text


def with_credit(source_id: str | None, detail: str) -> str:
    """A live result's line, with the credit its Source asks for."""
    credit = credit_for(source_id)
    if not credit:
        return detail
    return f"{detail} {credit}." if detail else f"{credit}."


def note_path(filed: Path) -> Path:
    """Where a filed file's Licence Note sits: beside it, as `<file>.licence.json`."""
    return filed.with_name(filed.name + NOTE_SUFFIX)


NOTE_BYTES_READ = 64 * 1024


def note_beside(path: Path) -> dict[str, Any] | None:
    """The Licence Note written beside a filed file, when it is there and complete; else None ("source unknown")."""
    from ..jsonio import loads

    beside = note_path(path)
    try:
        if not beside.is_file() or beside.is_symlink() or beside.stat().st_size > NOTE_BYTES_READ:
            return None
        raw = loads(beside.read_bytes())
    except (OSError, ValueError):
        return None
    if not isinstance(raw, dict) or missing_fields(raw):
        return None
    account = raw.get("account")
    return {
        "source": raw["source"],
        "licence": raw["licence"],
        "account": account if isinstance(account, str) else None,
        "date": raw["date"],
    }


def write_beside(filed: Path, note: Mapping[str, Any], extra: Mapping[str, Any] | None = None) -> Path:
    """Writes the Licence Note beside a filed file (atomically) and answers its path."""
    body: dict[str, Any] = {
        "v": NOTE_VERSION,
        "file": filed.name,
        "source": note.get("source"),
        "licence": note.get("licence"),
        "account": note.get("account"),
        "date": note.get("date"),
    }
    for name, value in (extra or {}).items():
        if value is not None and name not in body:
            body[name] = value
    path = note_path(filed)
    write_json_atomic(path, body)
    return path


_UNSAFE = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')
_RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}


def folder_name(source_name: str) -> str:
    """A Source's name as one folder name on any drive: `Incoming/<Source name>/`."""
    name = _UNSAFE.sub("_", js_trim(source_name)).strip(" .")
    if not name:
        return "Unknown Source"
    if name.split(".")[0].lower() in _RESERVED:
        name = f"_{name}"
    return name[:120]


__all__ = [
    "CC0_TEXT",
    "NOTE_SUFFIX",
    "note_beside",
    "POLY_HAVEN_CREDIT",
    "REQUIRED_FIELDS",
    "credit_for",
    "folder_name",
    "licence_text",
    "missing_fields",
    "note_path",
    "with_credit",
    "write_beside",
]
