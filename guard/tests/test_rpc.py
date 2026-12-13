"""C2's answers: `undefined` against `null`, GuardError to status and body, anything else to 500, state written back."""

from __future__ import annotations

import json
import threading
import time
from typing import Any

from sthyra_guard import registry
from sthyra_guard.areas._stubs import NOT_BUILT, not_built_handler
from sthyra_guard.errors import UNDEFINED, GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server.rpc import COULD_NOT_FINISH, dispatch


def _call(world: GuardKernel, name: str, args: list[Any]) -> tuple[int, dict[str, Any]]:
    status, text = dispatch(world, name, args)
    return status, json.loads(text)


def test_a_value_is_answered(world: GuardKernel) -> None:
    with registry.overriding("projects.get", lambda k, pid: k.reply(lambda: k.project(pid))):
        status, body = _call(world, "projects.get", ["veranza"])
    assert status == 200 and body["ok"] is True and body["value"]["name"] == "Trifecta Veranza"


def test_nothing_is_not_null(world: GuardKernel) -> None:
    with registry.overriding("rules.dismiss", lambda k, rule_id: UNDEFINED):
        status, body = _call(world, "rules.dismiss", ["rule-1"])
    assert (status, body) == (200, {"ok": True})
    with registry.overriding("changes.record", lambda k, change_id: None):
        status, body = _call(world, "changes.record", ["chg-0147"])
    assert (status, body) == (200, {"ok": True, "value": None})


def test_a_guard_error_is_400_with_its_code_and_details(world: GuardKernel) -> None:
    def refuse(k: GuardKernel, change_id: str) -> Any:
        raise GuardError("locked-set", "Slab is in the Locked Set.", {"objectNames": ["Slab"]})

    with registry.overriding("decisions.approve", refuse):
        status, body = _call(world, "decisions.approve", ["chg-0147"])
    assert status == 400
    assert body == {"ok": False, "error": {"code": "locked-set", "message": "Slab is in the Locked Set.", "details": {"objectNames": ["Slab"]}}}


def test_not_found_is_404(world: GuardKernel) -> None:
    with registry.overriding("changes.get", lambda k, change_id: k.change(change_id)):
        status, body = _call(world, "changes.get", ["chg-9999"])
    assert status == 404
    assert body == {"ok": False, "error": {"code": "not-found", "message": "There is no Change chg-9999."}}


def test_any_other_error_is_500_with_the_guard_sentence(world: GuardKernel) -> None:
    def broken(k: GuardKernel, project_id: str) -> Any:
        raise KeyError("secret value")

    with registry.overriding("projects.get", broken):
        status, body = _call(world, "projects.get", ["veranza"])
    assert status == 500
    assert body == {"ok": False, "error": {"code": "invalid-state", "message": COULD_NOT_FINISH}}
    assert "secret" not in json.dumps(body)


def test_a_value_that_is_not_json_is_500(world: GuardKernel) -> None:
    with registry.overriding("projects.get", lambda k, pid: {"n": float("nan")}):
        status, body = _call(world, "projects.get", ["veranza"])
    assert status == 500 and body["error"]["code"] == "invalid-state"


def test_the_wrong_number_of_values_is_refused(world: GuardKernel) -> None:
    with registry.overriding("projects.get", lambda k, pid: k.project(pid)):
        status, body = _call(world, "projects.get", [])
        assert status == 400 and body["error"]["code"] == "invalid-input"
        status, body = _call(world, "projects.get", ["veranza", "extra"])
        assert status == 400 and body["error"]["code"] == "invalid-input"


def test_null_for_an_optional_value_is_absent(world: GuardKernel) -> None:
    seen: list[Any] = []

    def attach(k: GuardKernel, project_id: str, file_name: str, options: dict[str, Any] | None = None) -> Any:
        seen.append(options)
        return UNDEFINED

    with registry.overriding("max.attach", attach):
        _call(world, "max.attach", ["veranza", "Scene.max"])
        _call(world, "max.attach", ["veranza", "Scene.max", None])
    assert seen == [None, None]


def test_a_stub_answers_with_its_sentence(world: GuardKernel) -> None:
    with registry.overriding("projects.list", not_built_handler):
        status, body = _call(world, "projects.list", [])
    assert (status, body) == (400, {"ok": False, "error": {"code": "invalid-state", "message": NOT_BUILT}})


def test_an_unknown_method_is_404(world: GuardKernel) -> None:
    status, body = _call(world, "projects.dropTable", [])
    assert (status, body) == (404, {"ok": False, "error": {"code": "not-found", "message": "The Guard has no such method."}})


def test_the_state_is_written_back_after_every_method(world: GuardKernel) -> None:
    def set_theme(k: GuardKernel, theme: str) -> Any:
        k.state["theme"] = theme
        raise GuardError("invalid-input", "Written anyway.")

    with registry.overriding("settings.setTheme", set_theme):
        _call(world, "settings.setTheme", ["dark"])
    settings = json.loads((world.config.workstation_dir / "settings.json").read_text())
    assert settings["theme"] == "dark"


def test_handlers_run_one_at_a_time_per_world(world: GuardKernel) -> None:
    inside = 0
    most = 0
    lock = threading.Lock()

    def slow(k: GuardKernel, project_id: str) -> Any:
        nonlocal inside, most
        with lock:
            inside += 1
            most = max(most, inside)
        time.sleep(0.02)
        with lock:
            inside -= 1
        return UNDEFINED

    with registry.overriding("projects.get", slow):
        threads = [threading.Thread(target=dispatch, args=(world, "projects.get", ["veranza"])) for _ in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(5)
    assert most == 1


def test_a_long_wait_lets_another_method_run(world: GuardKernel) -> None:
    order: list[str] = []
    waiting = threading.Event()

    def long(k: GuardKernel, project_id: str) -> Any:
        with k.unlocked():
            waiting.set()
            time.sleep(0.1)
        order.append("long done")
        return UNDEFINED

    def quick(k: GuardKernel, project_id: str) -> Any:
        order.append("quick")
        return UNDEFINED

    with registry.overriding("projects.get", long), registry.overriding("projects.spend", quick):
        thread = threading.Thread(target=dispatch, args=(world, "projects.get", ["veranza"]))
        thread.start()
        waiting.wait(2)
        dispatch(world, "projects.spend", ["veranza"])
        thread.join(5)
    assert order == ["quick", "long done"]
