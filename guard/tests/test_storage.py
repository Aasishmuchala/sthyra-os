"""The stores of C6: atomic writes, strict JSON, Changes, Recovery Points, Projects, the workstation, area stores."""

from __future__ import annotations

import math
import os
from pathlib import Path

import pytest

from sthyra_guard.clock import FixedClock, iso_from_ms, ms_from_iso
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import UNDEFINED, GUARD_ERROR_CODES, GuardError
from sthyra_guard.ids import next_id, pad_id
from sthyra_guard.jsonio import StrictJsonError, append_line, clone, is_number, js_string, loads, read_json, write_json_atomic
from sthyra_guard.storage import ChangesStore, ProjectStore, RecoveryStore, Stores, WorkstationStore, safe_name
from sthyra_guard.storage.writer import CachedWriter


# ---------------------------------------------------------------- jsonio, clock, ids, errors
def test_strict_json_refuses_nan_and_infinity() -> None:
    for text in ("NaN", "[Infinity]", '{"a": -Infinity}'):
        with pytest.raises(StrictJsonError):
            loads(text)
    assert loads('{"a": 1.5, "b": [true, null]}') == {"a": 1.5, "b": [True, None]}


def test_a_bool_is_not_a_number() -> None:
    assert is_number(3) and is_number(2.5)
    assert not is_number(True) and not is_number(False)
    assert not is_number(math.nan) and not is_number(math.inf) and not is_number("3")


def test_clone_keeps_undefined_and_copies_deeply() -> None:
    value = {"a": [1, {"b": 2}]}
    copy = clone(value)
    copy["a"][1]["b"] = 3
    assert value["a"][1]["b"] == 2
    assert clone(UNDEFINED) is UNDEFINED


def test_js_string_writes_values_as_template_literals_do() -> None:
    assert js_string(None) == "null"
    assert js_string(UNDEFINED) == "undefined"
    assert js_string(True) == "true"
    assert js_string(5.0) == "5"
    assert js_string(0.5) == "0.5"
    assert js_string("chg-0001") == "chg-0001"


def test_iso_is_written_as_to_iso_string() -> None:
    ms = ms_from_iso("2026-12-09T10:00:00.000Z")
    assert iso_from_ms(ms) == "2026-12-09T10:00:00.000Z"
    assert iso_from_ms(ms + 1) == "2026-12-09T10:00:00.001Z"
    assert iso_from_ms(ms - 86_400_000 * 9) == "2026-11-30T10:00:00.000Z"
    assert ms_from_iso("2026-12-09T10:00:00Z") == ms
    assert FixedClock.at("2026-12-09T10:00:00.000Z").describe() == {"fixedAt": "2026-12-09T10:00:00.000Z", "offsetMs": 0}


def test_ids_use_the_sample_format_and_consume_the_counter() -> None:
    counters = {"change": 148, "quote": 1, "message": 1, "history": 1, "other": 1000, "sequence": 0}
    assert next_id(counters, "change", "chg") == "chg-0148"
    assert next_id(counters, "change", "chg") == "chg-0149"
    assert counters["change"] == 150
    assert pad_id("obj", 7) == "obj-0007"
    assert pad_id("obj", 12345) == "obj-12345"
    with pytest.raises(ValueError):
        next_id(counters, "nothing", "x")


def test_guard_error_codes_are_the_types_ts_list() -> None:
    types_ts = Path(__file__).resolve().parents[2] / "app" / "src" / "guard" / "types.ts"
    text = types_ts.read_text(encoding="utf-8")
    block = text[text.index("export type GuardErrorCode") : text.index("export class GuardError")]
    codes = tuple(part.strip().strip("'") for part in block.split("|")[1:])
    codes = tuple(c.rstrip(";").strip().strip("'") for c in codes)
    assert codes == GUARD_ERROR_CODES
    with pytest.raises(ValueError):
        GuardError("no-such-code", "x")
    error = GuardError("locked-set", "Locked.", {"objectNames": ["A"]})
    assert error.to_wire() == {"code": "locked-set", "message": "Locked.", "details": {"objectNames": ["A"]}}


# ---------------------------------------------------------------- atomic writes
def test_atomic_write_leaves_no_temp_file_and_replaces_whole(tmp_path: Path) -> None:
    path = tmp_path / "a" / "file.json"
    write_json_atomic(path, {"n": 1})
    write_json_atomic(path, {"n": 2})
    assert read_json(path) == {"n": 2}
    assert [p.name for p in path.parent.iterdir()] == ["file.json"]


def test_a_failed_atomic_write_keeps_the_old_file(tmp_path: Path) -> None:
    path = tmp_path / "file.json"
    write_json_atomic(path, {"n": 1})
    with pytest.raises(ValueError):
        write_json_atomic(path, {"n": math.nan})
    assert read_json(path) == {"n": 1}
    assert [p.name for p in tmp_path.iterdir()] == ["file.json"]


def test_cached_writer_writes_only_what_changed(tmp_path: Path) -> None:
    writer = CachedWriter()
    path = tmp_path / "x.json"
    assert writer.write_json(path, {"a": 1}) is True
    mtime = path.stat().st_mtime_ns
    assert writer.write_json(path, {"a": 1}) is False
    assert path.stat().st_mtime_ns == mtime
    assert writer.write_json(path, {"a": 2}) is True


def test_json_lines_append_when_only_added_to(tmp_path: Path) -> None:
    writer = CachedWriter()
    path = tmp_path / "messages.jsonl"
    writer.write_lines(path, [{"id": 1}])
    inode = path.stat().st_ino
    writer.write_lines(path, [{"id": 1}, {"id": 2}])
    assert path.stat().st_ino == inode, "an addition is appended, not rewritten"
    assert path.read_text() == '{"id":1}\n{"id":2}\n'
    writer.write_lines(path, [{"id": 2}])
    assert path.read_text() == '{"id":2}\n'


# ---------------------------------------------------------------- the stores
def test_changes_store_keeps_change_record_and_files_side_by_side(tmp_path: Path) -> None:
    store = ChangesStore(tmp_path)
    store.write_change({"id": "chg-0150", "projectId": "p", "state": "awaiting-approval"})
    store.write_record({"id": "cr-0150", "changeId": "chg-0150", "items": []})
    files = store.files_dir("chg-0150")
    base = tmp_path / ".sthyra" / "changes" / "chg-0150"
    assert (base / "change.json").is_file() and (base / "record.json").is_file() and files == base / "files"
    assert store.read_change("chg-0150")["state"] == "awaiting-approval"
    assert store.read_record("chg-0150")["id"] == "cr-0150"
    assert store.change_ids() == ["chg-0150"] and store.record_ids() == ["chg-0150"]
    assert store.read_change("chg-9999") is None


def test_recovery_store_keeps_the_last_five(tmp_path: Path) -> None:
    scene_folder = tmp_path / "Scenes"
    source = tmp_path / "scene.max"
    source.write_bytes(b"scene")
    store = RecoveryStore(scene_folder)
    for n in range(1, 8):
        store.add({"id": f"rp-{n}", "fileName": f"Scene_recovery_{n:02d}.max"}, source)
    assert [p["id"] for p in store.points()] == ["rp-3", "rp-4", "rp-5", "rp-6", "rp-7"]
    files = sorted(p.name for p in store.folder.iterdir() if p.suffix == ".max")
    assert files == [f"Scene_recovery_{n:02d}.max" for n in range(3, 8)]
    assert (scene_folder / "_sthyra_recovery" / "index.json").is_file()
    with pytest.raises(ValueError):
        store.file_of({"fileName": "../escape.max"})


def test_project_store_files_are_the_c6_names(tmp_path: Path) -> None:
    store = ProjectStore(tmp_path)
    store.write_project({"id": "p", "name": "P"})
    store.write_rules([{"id": "rule-1"}])
    store.write_locked_set({"o1": {"name": "A", "fingerprint": "f"}}, {"namedBy": "Meera"})
    store.write_quote({"id": "q-0001"})
    store.write_session({"id": "session-0001"})
    store.write_messages([{"id": "msg-1"}])
    store.write_plans([{"id": "plan-1"}])
    store.write_spend("2026", "12", [{"label": "Claude", "cents": 5}])
    store.write_version("ver-1", {"fingerprints": {}})
    store.write_area("sceneHealth", {"checks": []})
    root = tmp_path / ".sthyra"
    for rel in (
        "project.json",
        "rules.json",
        "locked-set.json",
        "quotes/q-0001.json",
        "sessions/session-0001.json",
        "conversation/messages.jsonl",
        "conversation/plans.json",
        "spend/2026-12.json",
        "versions/ver-1.json",
        "areas/sceneHealth.json",
    ):
        assert (root / rel).is_file(), rel
    again = ProjectStore(tmp_path)
    assert again.read_locked_set() == {"objects": {"o1": {"name": "A", "fingerprint": "f"}}, "meta": {"namedBy": "Meera"}}
    assert again.read_spend("2026", "12") == [{"label": "Claude", "cents": 5}]
    assert again.read_messages() == [{"id": "msg-1"}]
    assert again.read_quotes() == [{"id": "q-0001"}]


def test_workstation_store_files_are_the_c6_names(tmp_path: Path) -> None:
    store = WorkstationStore(tmp_path / "workstation")
    for name in ("settings", "seats", "workflows", "connectors", "sources", "extensions", "standards"):
        store.write(name, {"name": name})
        assert (tmp_path / "workstation" / f"{name}.json").is_file()
    store.write_registry([{"id": "p", "folder": "/x"}])
    assert store.read_registry() == [{"id": "p", "folder": "/x"}]
    store.write_area("library", {"items": 1})
    assert (tmp_path / "workstation" / "areas" / "library.json").is_file()
    with pytest.raises(ValueError):
        store.write("passwords", {})


def test_area_store_project_and_studio_scopes(tmp_path: Path) -> None:
    stores = Stores(GuardConfig(data_dir=tmp_path / "data", mode="test"))
    stores.register_project("p", tmp_path / "p")
    project_area = stores.area_store("sceneHealth", scope="project")
    project_area.write("p", {"checks": [1]})
    assert (tmp_path / "p" / ".sthyra" / "areas" / "sceneHealth.json").is_file()
    assert project_area.read("p") == {"checks": [1]}
    studio_area = stores.area_store("workflows", scope="studio")
    studio_area.write({"workflows": []})
    assert (tmp_path / "data" / "workstation" / "areas" / "workflows.json").is_file()
    assert studio_area.read() == {"workflows": []}
    with pytest.raises(ValueError):
        stores.area_store("x", scope="elsewhere")  # type: ignore[arg-type]


def test_names_that_are_not_one_path_segment_are_refused() -> None:
    for name in ("../x", "a/b", ".hidden", "", "a\\b", "x..y"):
        with pytest.raises(ValueError):
            safe_name(name)
    assert safe_name("chg-0150") == "chg-0150"


def test_append_line_closes_a_torn_last_line(tmp_path: Path) -> None:
    path = tmp_path / "h.jsonl"
    path.write_text('{"a":1}\n{"torn"')
    append_line(path, {"b": 2})
    assert path.read_text() == '{"a":1}\n{"torn"\n{"b":2}\n'
    os.chmod(path, 0o644)
