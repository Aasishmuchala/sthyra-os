"""Handlers against the contract: a stub for every method, a real handler wins, nothing outside the contract."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from sthyra_guard import registry
from sthyra_guard.areas._stubs import not_built_handler
from sthyra_guard.registry import RegistryError


@pytest.fixture(autouse=True)
def _loaded(contract_dir: Path) -> None:
    registry.load_handlers(contract_dir)


def test_every_contract_method_has_a_handler(contract_dir: Path) -> None:
    names = registry.client_methods(contract_dir) + registry.internal_methods(contract_dir)
    bound = registry.bindings()
    assert len(registry.client_methods(contract_dir)) > 150
    assert all(name in bound for name in names)
    for mode in ("test", "stand-in", "carrier"):
        registry.check(mode, contract_dir)


def test_the_internal_methods_are_c7s() -> None:
    path = Path(__file__).resolve().parents[2] / "contract" / "guard-app-internal.methods.json"
    assert json.loads(path.read_text())["methods"] == [
        "ai.closeTurn",
        "ai.openTurn",
        "conversation.appendMessage",
        "conversation.sdkSession",
        "conversation.setSdkSession",
    ]


def test_a_real_handler_wins_over_a_stub_and_stubs_never_replace_it() -> None:
    def real(k: object, project_id: str) -> str:
        return "real"

    with registry.overriding("projects.get", real):
        registry.stub("projects.get")
        assert registry.binding("projects.get").fn is real  # type: ignore[union-attr]


def test_two_real_handlers_for_one_method_are_an_error() -> None:
    def first(k: object) -> None: ...

    def second(k: object) -> None: ...

    try:
        registry.stub("testonly.method")
        registry.bind("testonly.method", first)
        registry.bind("testonly.method", first)
        with pytest.raises(RegistryError):
            registry.bind("testonly.method", second)
    finally:
        with registry._lock:
            registry._bindings.pop("testonly.method", None)


def test_a_handler_outside_the_contract_stops_the_start(contract_dir: Path) -> None:
    with registry.overriding("projects.dropTable", lambda k: None):
        with pytest.raises(RegistryError, match="projects.dropTable is not in the contract"):
            registry.check("stand-in", contract_dir)


def test_a_missing_handler_stops_the_start(contract_dir: Path) -> None:
    saved = registry.binding("projects.list")
    with registry._lock:
        del registry._bindings["projects.list"]
    try:
        with pytest.raises(RegistryError, match="projects.list has no handler"):
            registry.check("carrier", contract_dir)
    finally:
        with registry._lock:
            registry._bindings["projects.list"] = saved  # type: ignore[assignment]


def test_a_method_left_on_its_stub_stops_the_start(contract_dir: Path) -> None:
    saved = registry.binding("projects.list")
    with registry._lock:
        registry._bindings["projects.list"] = registry.Binding("projects.list", not_built_handler, True)
    try:
        for mode in ("test", "stand-in", "carrier"):
            with pytest.raises(RegistryError, match="projects.list has no handler"):
                registry.check(mode, contract_dir)
    finally:
        with registry._lock:
            registry._bindings["projects.list"] = saved  # type: ignore[assignment]


def test_no_method_of_the_contract_is_left_on_its_stub() -> None:
    assert [name for name, b in registry.bindings().items() if b.stub] == []


def test_described_methods_per_mode(contract_dir: Path) -> None:
    test = registry.described("test", contract_dir)
    stand_in = registry.described("stand-in", contract_dir)
    carrier = registry.described("carrier", contract_dir)
    assert "tools.submit" in test and "demo.setMaxRunning" in test
    assert not any(n.startswith("tools.") for n in stand_in) and "demo.setMaxRunning" in stand_in
    assert not any(n.startswith(("tools.", "demo.")) for n in carrier)
    assert not any(n.startswith("ai.") or n == "conversation.appendMessage" for n in test)
    assert "ai.openTurn" in registry.answered("carrier", contract_dir)
    assert test == sorted(test)


def test_load_hooks_run_in_order() -> None:
    calls: list[str] = []

    @registry.on_load(registry.LOAD_ORDER["delivery"])
    def late(k: object) -> None:
        calls.append("delivery")

    @registry.on_load(registry.LOAD_ORDER["studio"])
    def early(k: object) -> None:
        calls.append("studio")

    try:
        for hook in registry.load_hooks():
            if hook in (late, early):
                hook(None)  # type: ignore[arg-type]
        assert calls == ["studio", "delivery"]
    finally:
        with registry._lock:
            registry._hooks.pop((late.__module__, late.__qualname__), None)
            registry._hooks.pop((early.__module__, early.__qualname__), None)


def test_names_must_be_member_dot_method() -> None:
    with pytest.raises(ValueError):
        registry.bind("projects", lambda k: None)
