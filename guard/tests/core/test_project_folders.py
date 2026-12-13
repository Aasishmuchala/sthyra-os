"""With the carrier a Project's records live in its own folder: no new Project may take a folder another one uses."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import open_guard

NOW = "2026-12-09T10:00:00.000Z"


@pytest.fixture
def carrier(tmp_path: Path, contract_dir: Path) -> GuardKernel:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    return open_guard(config, clock=FixedClock.at(NOW), options={})


def _call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def _refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        _call(k, name, *args)
    return caught.value


def test_a_second_project_cannot_take_a_folder_another_uses(carrier: GuardKernel, tmp_path: Path) -> None:
    folder = tmp_path / "studio" / "Elm Yard"
    first = _call(carrier, "projects.create", {"name": "Elm Yard", "setting": "nda", "capCents": 100, "folder": str(folder)})
    carrier.persist()
    record = (folder / ".sthyra" / "project.json").read_bytes()

    same = str(folder / "." / "")
    for method, given in (
        ("projects.create", {"name": "Other", "setting": "nda", "capCents": 100, "folder": same}),
        ("projects.bringIn", {"name": "Other", "setting": "nda", "folder": same}),
    ):
        error = _refused(carrier, method, given)
        assert error.code == "invalid-state"
        assert "already" in error.message

    carrier.persist()
    assert (folder / ".sthyra" / "project.json").read_bytes() == record
    assert json.loads(record)["id"] == first["id"]
    assert [p["name"] for p in _call(carrier, "projects.list")] == ["Elm Yard"]


def test_a_folder_holding_another_guards_records_is_refused(carrier: GuardKernel, tmp_path: Path) -> None:
    folder = tmp_path / "studio" / "Copied Project"
    (folder / ".sthyra").mkdir(parents=True)
    (folder / ".sthyra" / "project.json").write_text('{"id": "prj-elsewhere"}', encoding="utf-8")

    error = _refused(carrier, "projects.bringIn", {"name": "Copied Project", "setting": "nda", "folder": str(folder)})
    assert error.code == "invalid-state"
    assert (folder / ".sthyra" / "project.json").read_text(encoding="utf-8") == '{"id": "prj-elsewhere"}'


def test_a_folder_of_its_own_still_works(carrier: GuardKernel, tmp_path: Path) -> None:
    a = _call(carrier, "projects.create", {"name": "A", "setting": "nda", "capCents": 100, "folder": str(tmp_path / "A")})
    b = _call(carrier, "projects.bringIn", {"name": "B", "setting": "nda", "folder": str(tmp_path / "B")})
    assert a["id"] != b["id"]
