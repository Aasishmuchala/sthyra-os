"""Fixtures for the Extension tests: the Max-side package on the path, the sample's manifest, a writer for test-only
Extensions, and the Max-side host pointed at chosen folders."""

from __future__ import annotations

import json
import sys
import textwrap
from pathlib import Path
from typing import Any, Callable, Iterator

import pytest

from sthyra_guard.config import REPO_DIR, default_max_dir

# The Max-side package, as the Guard reaches it in stand-in mode (C3).
if str(default_max_dir()) not in sys.path:
    sys.path.append(str(default_max_dir()))

SAMPLE_DIR = REPO_DIR / "extensions" / "sthyra-sample"
STANDIN_DIR = REPO_DIR / "max" / "sthyra_max" / "standin" / "extensions"


@pytest.fixture
def sample_dir() -> Path:
    return SAMPLE_DIR


@pytest.fixture
def standin_dir() -> Path:
    return STANDIN_DIR


@pytest.fixture
def sample_manifest() -> dict[str, Any]:
    """A fresh copy of the sample Extension's extension.json."""
    return json.loads((SAMPLE_DIR / "extension.json").read_text(encoding="utf-8"))


@pytest.fixture
def make_extension(tmp_path: Path) -> Callable[[dict[str, Any], str], Path]:
    """Writes a test-only Extension folder (extension.json and its module) under one root, and answers the folder."""
    root = tmp_path / "test-extensions"

    def write(manifest: dict[str, Any], source: str) -> Path:
        folder = root / manifest["id"]
        module = folder / manifest["python"]["folder"] / f"{manifest['python']['module']}.py"
        module.parent.mkdir(parents=True, exist_ok=True)
        (folder / "extension.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        module.write_text(textwrap.dedent(source), encoding="utf-8")
        return folder

    return write


@pytest.fixture
def host_folders() -> Iterator[Callable[[list[Path]], None]]:
    """Points the Max-side Extension host at the given folders for one test, then back to its default."""
    from sthyra_max import extension_host

    yield lambda folders: extension_host.configure(list(folders))
    extension_host.configure(None)
