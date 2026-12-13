"""Set-up (areas/setup.py) and About: the six steps and what each reads, naming this Seat, what may be left for later,
finishing and starting again; the defaults counted only when set during this run, across a restart of the Guard; the
carrier's first start; and About's facts."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from sthyra_guard import __version__, registry
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.world import create_world, load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def restart(k: GuardKernel) -> GuardKernel:
    k.persist()
    return load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})


def step(status: dict[str, Any], id: str) -> dict[str, Any]:
    return next(s for s in status["steps"] if s["id"] == id)


@pytest.fixture
def first_run(config: GuardConfig) -> GuardKernel:
    """The sample world on a new Seat: set-up not done yet."""
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "setupComplete": False}, scene_sink=None)


def test_the_default_guard_has_set_up_complete(world: GuardKernel) -> None:
    status = call(world, "setup.status")
    assert status["complete"] is True
    assert [s["id"] for s in status["steps"]] == ["seat", "guard", "max", "key", "folders", "defaults"]
    assert all(s["state"] == "done" for s in status["steps"])
    assert status["seat"]["current"] is True
    assert step(status, "seat")["detail"] == "Meera on WS-01."
    assert step(status, "guard")["detail"] == f"Running, version {__version__}."
    assert step(status, "max")["detail"] == "3ds Max 2026.3 found, 6 windows open."
    assert step(status, "key")["detail"] == "The Anthropic key is stored."
    assert step(status, "defaults")["detail"] == "New Projects start as Cloud Allowed, with a $100 monthly cap."


def test_a_first_run_is_incomplete_and_finish_names_what_is_left(first_run: GuardKernel) -> None:
    status = call(first_run, "setup.status")
    assert status["complete"] is False
    states = {s["id"]: s["state"] for s in status["steps"]}
    assert (states["guard"], states["seat"], states["key"], states["defaults"]) == ("done", "to-do", "to-do", "to-do")
    assert step(status, "seat")["detail"] == "Name the person and the workstation."
    assert step(status, "key")["detail"] == "No Anthropic key is stored yet."
    error = refused(first_run, "setup.finish")
    assert error.code == "invalid-state"
    assert error.message == "Set-up is not finished. Still to do: Name this Seat, Add a key, Choose the defaults."
    assert error.details == {"steps": ["seat", "key", "defaults"]}
    assert call(first_run, "setup.status")["complete"] is False
    # The new Seat's key stays missing after a restart of the Guard: it is not marked missing again, nor found again.
    again = restart(first_run)
    assert step(call(again, "setup.status"), "key")["state"] == "to-do"
    assert call(again, "setup.status")["complete"] is False


def test_name_seat_needs_both_texts(first_run: GuardKernel) -> None:
    for given in ({"personName": "", "workstation": "WS-09"}, {"personName": "Ravi", "workstation": "   "}, {"personName": 5, "workstation": "WS"}, None):
        error = refused(first_run, "setup.nameSeat", given)
        assert (error.code, error.message) == ("invalid-input", "Type the name of the person and of the workstation."), given
    status = call(first_run, "setup.nameSeat", {"personName": "  Ravi ", "workstation": "WS-09"})
    assert step(status, "seat") == {"id": "seat", "state": "done", "detail": "Ravi on WS-09."}
    current = next(s for s in call(first_run, "settings.get")["seats"] if s["current"])
    assert (current["person"], current["workstation"]) == ({"seatId": "seat-01", "name": "Ravi"}, "WS-09")
    assert status["seat"]["person"]["name"] == "Ravi"


def test_only_max_the_key_and_folders_may_wait_then_finish_completes(first_run: GuardKernel) -> None:
    for id in ("seat", "defaults", "guard", "nowhere", None):
        error = refused(first_run, "setup.skip", id)
        assert error.message == "Only finding 3ds Max, adding a key and linking folders can be left for later.", id
    skipped = call(first_run, "setup.skip", "key")
    assert step(skipped, "key")["state"] == "skipped"
    assert call(first_run, "setup.skip", "key")["steps"] == skipped["steps"]
    call(first_run, "setup.nameSeat", {"personName": "Meera", "workstation": "WS-01"})
    call(first_run, "settings.setDefaultSetting", "cloud-allowed")
    before = call(first_run, "setup.status")
    assert all(s["state"] in ("done", "skipped") for s in before["steps"])
    assert call(first_run, "setup.finish")["complete"] is True
    assert restart(first_run).call("setup.status", [])["complete"] is True


def test_the_key_step_follows_the_key_and_a_key_does_not_confirm_the_defaults(first_run: GuardKernel) -> None:
    call(first_run, "settings.storeKey", "key-anthropic", "typed-for-the-test")
    status = call(first_run, "setup.status")
    assert (step(status, "key")["state"], step(status, "defaults")["state"]) == ("done", "to-do")
    call(first_run, "settings.removeKey", "key-anthropic")
    assert step(call(first_run, "setup.status"), "key")["state"] == "to-do"
    call(first_run, "settings.setDefaultCap", 60000)
    status = call(first_run, "setup.status")
    assert step(status, "defaults") == {"id": "defaults", "state": "done", "detail": "New Projects start as Cloud Allowed, with a $600 monthly cap."}


def test_with_max_not_running_its_step_may_wait(first_run: GuardKernel) -> None:
    call(first_run, "demo.setMaxRunning", False)
    status = call(first_run, "setup.status")
    assert step(status, "max") == {"id": "max", "state": "to-do", "detail": "3ds Max was not found on this workstation."}
    assert step(call(first_run, "setup.skip", "max"), "max")["state"] == "skipped"


def test_restart_keeps_the_seat_and_its_keys(world: GuardKernel) -> None:
    call(world, "setup.nameSeat", {"personName": "Meera K", "workstation": "WS-01"})
    keys = [(key["id"], key["present"]) for key in call(world, "settings.get")["keys"]]
    status = call(world, "setup.restart")
    assert status["complete"] is False and status["seat"]["person"]["name"] == "Meera K"
    assert [s["state"] for s in status["steps"] if s["id"] in ("seat", "defaults")] == ["to-do", "to-do"]
    assert [(key["id"], key["present"]) for key in call(world, "settings.get")["keys"]] == keys
    assert refused(world, "setup.finish").code == "invalid-state"


def test_the_defaults_count_only_when_set_during_this_run_even_across_a_restart(world: GuardKernel) -> None:
    call(world, "setup.restart")
    assert step(call(world, "setup.status"), "defaults")["state"] == "to-do"
    again = restart(world)
    assert step(call(again, "setup.status"), "defaults")["state"] == "to-do"
    call(again, "settings.setDefaultCap", 10000)
    assert step(call(again, "setup.status"), "defaults")["state"] == "done"
    call(again, "setup.restart")
    assert step(call(again, "setup.status"), "defaults")["state"] == "to-do"


def test_the_folders_step_reads_the_library(world: GuardKernel) -> None:
    with registry.overriding("library.folders", lambda k: [{"id": "lf-01"}]):
        assert step(call(world, "setup.status"), "folders") == {"id": "folders", "state": "done", "detail": "1 Library folder is linked."}
    with registry.overriding("library.folders", lambda k: []):
        assert step(call(world, "setup.status"), "folders") == {"id": "folders", "state": "to-do", "detail": "No Library folder is linked yet."}

    def failing(k: GuardKernel) -> Any:
        raise GuardError("invalid-state", "The Guard did not answer.")

    # Set-up still answers when the Library does not.
    with registry.overriding("library.folders", failing):
        assert step(call(world, "setup.status"), "folders")["state"] == "to-do"


def test_about(world: GuardKernel) -> None:
    about = call(world, "settings.about")
    assert about == {
        "appVersion": "0.4.0",
        "guardVersion": __version__,
        "bridge": "Stand-in bridge for 3ds Max, on this machine",
        "dataFolder": str(world.config.data_dir),
        "indexedItems": len(world.state["library"]),
    }


def test_with_the_carrier_a_first_start_is_a_new_seat(tmp_path: Path, contract_dir: Path) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    k = open_guard(config, clock=FixedClock.at(NOW), options={})
    status = call(k, "setup.status")
    assert status["complete"] is False
    states = {s["id"]: s["state"] for s in status["steps"]}
    assert (states["seat"], states["max"], states["key"], states["folders"], states["defaults"]) == ("to-do",) * 5
    assert call(k, "settings.about")["bridge"] == "Bridge to 3ds Max on this workstation"
    call(k, "setup.nameSeat", {"personName": "Meera", "workstation": "WS-01"})
    call(k, "settings.setDefaultSetting", "nda")
    for id in ("max", "key", "folders"):
        call(k, "setup.skip", id)
    assert call(k, "setup.finish")["complete"] is True
    k.persist()
    again = load_guard(config, clock=FixedClock.at(NOW), options={})
    assert call(again, "setup.status")["complete"] is True
