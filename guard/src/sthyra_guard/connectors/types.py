"""What the two Open Connectors hand to the Library: search results and downloaded files.

`SourceResult` is the shape of `SourceResult` in `app/src/guard/types.ts`. A result's `id` is the Source's own name
for the asset (its slug or asset id); the Library area gives it the Guard's id when it files the result.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

Kind = Literal["material", "asset"]


class ConnectorError(Exception):
    """A Connector could not do what was asked. The message is written for a person."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class SourceResult:
    id: str
    source_id: str
    name: str
    kind: Kind
    media: dict[str, str] | None
    licence: str
    detail: str
    size_bytes: int
    in_library: bool = False

    def to_dict(self) -> dict[str, Any]:
        """The wire shape of `SourceResult`."""
        return {
            "id": self.id,
            "sourceId": self.source_id,
            "name": self.name,
            "kind": self.kind,
            "media": self.media,
            "licence": self.licence,
            "detail": self.detail,
            "sizeBytes": self.size_bytes,
            "inLibrary": self.in_library,
        }


@dataclass(frozen=True)
class DownloadedFiles:
    files: list[Path]
    licence: str
    source_url: str
    author: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "files": [str(p) for p in self.files],
            "licence": self.licence,
            "sourceUrl": self.source_url,
        }
        if self.author is not None:
            out["author"] = self.author
        return out


def words_of(words: str | list[str] | tuple[str, ...]) -> list[str]:
    """Search words, lower case, split on spaces and commas. Only words leave the Guard (ADR-0009, NDA)."""
    text = " ".join(words) if not isinstance(words, str) else words
    return [w for w in text.lower().replace(",", " ").split() if w]
