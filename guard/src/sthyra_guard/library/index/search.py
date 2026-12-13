"""Search the index: words through FTS5 with prefixes; by picture through the look-alike model."""

from __future__ import annotations

import heapq
import re
from pathlib import Path
from typing import Any

from .db import IndexDb, unpack
from .lookalike import LookAlikeModel, cosine

_TOKEN = re.compile(r"[A-Za-z0-9]+")


def match_expression(text: str) -> str | None:
    """Every word of `text` as a prefix, all of them required. None when there is no word to look for."""
    tokens = [t.lower() for t in _TOKEN.findall(text)]
    return " ".join(f'"{t}"*' for t in tokens) if tokens else None


def search_words(db: IndexDb, text: str, kind: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    expression = match_expression(text)
    if expression is None:
        return []
    sql = (
        "SELECT items.* FROM items_fts JOIN items ON items.id = items_fts.rowid "
        "WHERE items_fts MATCH ?" + (" AND items.kind = ?" if kind else "") + " ORDER BY rank, items.id LIMIT ?"
    )
    params: tuple[Any, ...] = (expression, kind, limit) if kind else (expression, limit)
    return [dict(row) for row in db.query(sql, params)]


def search_by_picture(
    db: IndexDb, model: LookAlikeModel, picture: Path, k: int = 10, kind: str | None = None
) -> list[tuple[dict[str, Any], float]]:
    """The `k` items most like the picture: (item row, similarity 0..1), best first. Ties go to the earlier item."""
    query = model.embed(picture)
    sql = "SELECT * FROM items WHERE signature IS NOT NULL AND signature_model = ?" + (" AND kind = ?" if kind else "")
    params: tuple[Any, ...] = (model.name, kind) if kind else (model.name,)
    scored = ((cosine(query, unpack(row["signature"])), dict(row)) for row in db.query(sql, params))
    best = heapq.nsmallest(k, scored, key=lambda pair: (-pair[0], pair[1]["id"]))
    return [(row, similarity) for similarity, row in best]
