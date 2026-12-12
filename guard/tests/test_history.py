"""History is append-only, kept per Seat per month, and read back oldest first by seq."""

from __future__ import annotations

import inspect
from pathlib import Path

from sthyra_guard.clock import FixedClock
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.state import Store
from sthyra_guard.storage.history import HistoryStore


def _entry(n: int, project: str = "p", at: str = "2026-12-09T10:00:00.000Z", **extra: object) -> dict:
    return {
        "id": f"h-{n:04d}",
        "seq": n,
        "projectId": project,
        "at": at,
        "kind": "request",
        "summary": f"Entry {n}",
        "person": "Meera",
        "role": None,
        "level": None,
        "changeId": None,
        "costCents": 0,
        **extra,
    }


def test_files_are_per_seat_per_month(tmp_path: Path) -> None:
    store = HistoryStore(lambda pid: tmp_path / pid)
    store.append(_entry(1, at="2026-11-30T23:59:59.999Z"), "seat-01")
    store.append(_entry(2, at="2026-12-01T00:00:00.000Z"), "seat-01")
    store.append(_entry(3, at="2026-12-02T09:00:00.000Z"), "seat-02")
    names = [p.name for p in store.files("p")]
    assert names == ["seat-01-2026-11.jsonl", "seat-01-2026-12.jsonl", "seat-02-2026-12.jsonl"]
    assert all(p.parent == tmp_path / "p" / ".sthyra" / "history" for p in store.files("p"))


def test_the_file_only_grows(tmp_path: Path) -> None:
    store = HistoryStore(lambda pid: tmp_path / pid)
    path = store.append(_entry(1), "seat-01")
    seen = path.read_bytes()
    for n in range(2, 12):
        store.append(_entry(n), "seat-01")
        now = path.read_bytes()
        assert len(now) > len(seen) and now.startswith(seen), "every earlier byte stays as it was"
        seen = now
    assert len(seen.splitlines()) == 11


def test_read_merges_every_seat_oldest_first_by_seq(tmp_path: Path) -> None:
    store = HistoryStore(lambda pid: tmp_path / pid)
    store.append(_entry(3), "seat-02")
    store.append(_entry(1, at="2026-11-02T10:00:00.000Z"), "seat-01")
    store.append(_entry(2), "seat-01")
    store.append(_entry(9, project="other"), "seat-01")
    assert [e["seq"] for e in store.read("p")] == [1, 2, 3]
    assert [e["seq"] for e in store.read("other")] == [9]


def test_a_torn_line_is_skipped_and_never_edited(tmp_path: Path) -> None:
    store = HistoryStore(lambda pid: tmp_path / pid)
    path = store.append(_entry(1), "seat-01")
    with open(path, "ab") as handle:
        handle.write(b'{"id": "h-0002", "se')
    store.append(_entry(3), "seat-01")
    assert [e["seq"] for e in store.read("p")] == [1, 3]
    assert b'{"id": "h-0002", "se\n' in path.read_bytes()


def test_the_store_offers_append_and_read_only() -> None:
    public = {name for name, _ in inspect.getmembers(HistoryStore, inspect.isfunction) if not name.startswith("_")}
    assert public == {"append", "read", "files", "file_for"}
    store_public = {name for name, _ in inspect.getmembers(Store, inspect.isfunction) if not name.startswith("_")}
    assert {n for n in store_public if "history" in n} == {"append_history", "read_history"}


def test_append_history_numbers_entries_and_writes_them_to_disk(world: GuardKernel) -> None:
    before = world.store.read_history("veranza")
    entry = world.store.append_history({"projectId": "veranza", "kind": "rule", "summary": "Confirmed a rule.", "person": "Meera"})
    assert entry["id"] == f"h-{world.state['counters']['history'] - 1:04d}"
    assert entry["seq"] == max(e["seq"] for e in before) + 1
    assert entry == {
        "id": entry["id"],
        "seq": entry["seq"],
        "projectId": "veranza",
        "at": "2026-12-09T10:00:00.000Z",
        "kind": "rule",
        "summary": "Confirmed a rule.",
        "person": "Meera",
        "role": None,
        "level": None,
        "changeId": None,
        "costCents": 0,
    }
    on_disk = world.stores.history.read("veranza")
    assert on_disk[-1] == entry
    current_seat = next(s for s in world.state["seats"] if s["current"])["id"]
    assert world.stores.history.file_for(entry, current_seat).name == f"{current_seat}-2026-12.jsonl"


def test_read_history_answers_copies(world: GuardKernel) -> None:
    entries = world.store.read_history("veranza")
    entries[0]["summary"] = "changed"
    assert world.store.read_history("veranza")[0]["summary"] != "changed"


def test_history_of_another_month_goes_to_that_months_file(world: GuardKernel) -> None:
    world.store.append_history({"projectId": "alder", "kind": "spend", "summary": "x", "at": "2027-01-03T08:00:00.000Z"})
    names = [p.name for p in world.stores.history.files("alder")]
    assert any(name.endswith("-2027-01.jsonl") for name in names)
    assert isinstance(world._clock, FixedClock)
