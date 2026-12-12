"""Rule 3 of app/src/test/conventions.test.ts for Python: no banned word, emoji or secret-shaped text in a string
literal or a comment under guard/src, max/sthyra_max and extensions. The patterns are contract/banned-words.json.

A line may opt out of one word with `# conventions: allow <word> <reason>`.
"""

from __future__ import annotations

import io
import json
import re
import tokenize
from pathlib import Path
from typing import Any, Callable, Iterator

import pytest

REPO = Path(__file__).resolve().parents[2]
SCANNED = [REPO / "guard" / "src", REPO / "max" / "sthyra_max", REPO / "extensions"]
OPT_OUT = re.compile(r"#\s*conventions:\s*allow\s+(\S+)\s+\S")
TEXT_TOKENS = {tokenize.STRING, tokenize.COMMENT} | ({tokenize.FSTRING_MIDDLE} if hasattr(tokenize, "FSTRING_MIDDLE") else set())


def _patterns() -> list[dict[str, Any]]:
    return json.loads((REPO / "contract" / "banned-words.json").read_text(encoding="utf-8"))["patterns"]


def compile_pattern(pattern: dict[str, Any]) -> re.Pattern[str]:
    """A JavaScript pattern as Python reads it: `i` is IGNORECASE; without `u`, \\b and \\w are ASCII as in JavaScript;
    the emoji pattern (\\p{Extended_Pictographic}, which Python's re lacks) by its code-point ranges."""
    ranges = pattern.get("codePointRanges")
    if ranges:
        return re.compile("[" + "".join(f"\\U{a:08x}-\\U{b:08x}" for a, b in ranges) + "]")
    flags = 0
    if "i" in pattern["flags"]:
        flags |= re.IGNORECASE
    if "u" not in pattern["flags"]:
        flags |= re.ASCII
    return re.compile(pattern["source"], flags)


CHECKS: list[tuple[re.Pattern[str], str]] = [(compile_pattern(p), p["label"]) for p in _patterns()]


def text_pieces(source: str) -> Iterator[tuple[int, str]]:
    """(line number, text) of every comment and string literal, line by line."""
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        if token.type in TEXT_TOKENS:
            for offset, line in enumerate(token.string.split("\n")):
                yield token.start[0] + offset, line


def findings(source: str, where: str = "<source>") -> list[str]:
    allowed: dict[int, str] = {}
    for number, line in enumerate(source.splitlines(), start=1):
        match = OPT_OUT.search(line)
        if match:
            allowed[number] = match.group(1).lower()
    out = []
    for number, text in text_pieces(source):
        for pattern, label in CHECKS:
            for match in pattern.finditer(text):
                word = allowed.get(number)
                if word is not None and word in match.group(0).lower():
                    continue
                out.append(f"{where}:{number}: {label}: {text.strip()}")
                break
    return out


def _files() -> list[Path]:
    return sorted(p for root in SCANNED if root.is_dir() for p in root.rglob("*.py") if "__pycache__" not in p.parts)


def test_the_patterns_are_rule_3s() -> None:
    ts = (REPO / "app" / "src" / "test" / "conventions.test.ts").read_text(encoding="utf-8")
    patterns = _patterns()
    assert len(patterns) >= 24
    for p in patterns:
        assert f"[/{p['source']}/{p['flags']}, " in ts, p["label"]
    assert sum(1 for p in patterns if p.get("codePointRanges")) == 1


@pytest.mark.parametrize(
    ("source", "flagged"),
    [
        ("# Each user sees this\n", True),
        ("x = 'a backup of the scene'\n", True),
        ('"""The snapshot is kept."""\n', True),
        ("x = f'{n} subscriptions'\n", True),
        ("# The agent decides\n", True),
        ("# a plugin\n", True),
        ("# a Max plugin\n", False),
        ("user = 1  # the person\n", False),
        ("x = 'USERPROFILE'\n", False),
        ("x = 'user-facing'\n", False),
        ("# both of them\n", False),
        ("x = 'maxfarm'\n", False),
        ("# conventions: allow user the Windows variable is named so\nx = 'user'\n", True),
        ("x = 'user'  # conventions: allow user the Windows variable is named so\n", False),
        ("x = 'user'  # conventions: allow user\n", True),
        ("x = 'sk-abcdefghijklmnop'\n", True),
        ("x = 'done ✅'\n", True),
        ("x = 'a → b'\n", False),
    ],
)
def test_the_checker(source: str, flagged: bool) -> None:
    assert bool(findings(source)) is flagged, findings(source)


def test_python_strings_and_comments_keep_the_vocabulary() -> None:
    files = _files()
    assert any(p.is_relative_to(REPO / "guard" / "src") for p in files)
    hits: list[str] = []
    for path in files:
        hits += findings(path.read_text(encoding="utf-8"), str(path.relative_to(REPO)))
    assert hits == []
