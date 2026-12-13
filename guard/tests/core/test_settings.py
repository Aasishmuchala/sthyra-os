"""Settings (core/settings.py): theme, defaults, caps, Role models, studio standards, and keys (rule KY).

A stored key goes to the key store and nowhere else: not into any file under the data folder, any log line, or any
RPC answer. The key used here is a made-up test value, never a real key.
"""

from __future__ import annotations

import http.client
import json
import logging
from pathlib import Path
from typing import Any, Iterator

import pytest

from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import UNDEFINED, GuardError
from sthyra_guard.keys import MemoryKeyStore, install_key_store, key_store
from sthyra_guard.keys import store as keys_store_module
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server.app import ServerContext, ServerThread, create_app
from sthyra_guard.world import create_world, load_guard, open_guard

NOW = "2026-12-09T10:00:00.000Z"
SECRET = "app-secret-for-tests"
# Made-up values that look like nothing real: the test proves they are found nowhere.
TEST_KEY = "zz-TEST-KEY-not-real-5d1e"
TEST_KEY_LINES = "zzLINE-first-not-real\nzzLINE-second-not-real"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


# ---------------------------------------------------------------- the view and the plain settings
def test_the_settings_view(world: GuardKernel) -> None:
    settings = call(world, "settings.get")
    assert set(settings) == {"keys", "defaultSetting", "defaultCapCents", "warnAtPercent", "roles", "theme", "seats", "projectCaps"}
    assert settings["warnAtPercent"] == 80
    assert [c["projectId"] for c in settings["projectCaps"]] == ["veranza", "alder", "birchfield", "cedar"]
    assert settings["projectCaps"][0] == {"projectId": "veranza", "name": "Trifecta Veranza", "capCents": 10000, "spendCents": 3840}


def test_theme_defaults_caps_and_models(world: GuardKernel) -> None:
    assert call(world, "settings.setTheme", "dark")["theme"] == "dark"
    confirmations = world.state["defaultsConfirmations"]
    assert call(world, "settings.setDefaultSetting", "nda")["defaultSetting"] == "nda"
    assert call(world, "settings.setDefaultCap", 4999.5)["defaultCapCents"] == 5000
    assert world.state["defaultsConfirmations"] == confirmations + 2
    for cents in (0, -1, "10", False):
        assert refused(world, "settings.setDefaultCap", cents).message == "The cap must be more than $0."
    caps = call(world, "settings.setProjectCap", "cedar", 2000)["projectCaps"]
    assert next(c for c in caps if c["projectId"] == "cedar")["capCents"] == 2000
    assert refused(world, "settings.setProjectCap", "nowhere", 2000).code == "not-found"
    roles = call(world, "settings.setRoleModel", "material", "opus")["roles"]
    assert next(r for r in roles if r["role"] == "material")["model"] == "opus"
    assert refused(world, "settings.setRoleModel", "nobody", "opus").message == "There is no Role nobody."


def test_studio_standards(world: GuardKernel) -> None:
    standards = call(world, "settings.standards")
    assert len(standards) == 8
    assert refused(world, "settings.addStandard", "  ", "naming").message == "A studio standard needs some text."
    assert refused(world, "settings.addStandard", "Text", "colours").message == "colours is not a group of studio standards."
    added = call(world, "settings.addStandard", " Cameras are named C and two digits. ", "naming")
    assert added == {"id": "std-1000", "text": "Cameras are named C and two digits.", "group": "naming", "enabled": True}
    assert call(world, "settings.setStandardEnabled", added["id"], False)["enabled"] is False
    assert call(world, "settings.removeStandard", added["id"]) is UNDEFINED
    assert call(world, "settings.standards") == standards
    assert refused(world, "settings.removeStandard", added["id"]).message == "There is no studio standard std-1000."


# ---------------------------------------------------------------- keys (rule KY)
def test_store_and_remove_a_key(world: GuardKernel) -> None:
    store = key_store(world)
    assert isinstance(store, MemoryKeyStore)
    settings = call(world, "settings.storeKey", "key-runway", f"  {TEST_KEY}  ")
    assert next(k for k in settings["keys"] if k["id"] == "key-runway")["present"] is True
    assert store.read_for_use("key-runway") == TEST_KEY
    # The Connector signed out for want of the key is signed in again.
    assert next(c for c in world.state["connectors"] if c["id"] == "runway")["state"] == "signed-in"
    settings = call(world, "settings.removeKey", "key-runway")
    assert next(k for k in settings["keys"] if k["id"] == "key-runway")["present"] is False
    assert store.present("key-runway") is False
    runway = next(c for c in world.state["connectors"] if c["id"] == "runway")
    assert (runway["state"], runway["stateText"]) == ("signed-out", "Not signed in. Its key was removed")
    call(world, "settings.storeKey", "key-runway", TEST_KEY)
    assert next(c for c in world.state["connectors"] if c["id"] == "runway")["stateText"] == "Signed in"


def test_a_key_needs_text_and_a_known_id(world: GuardKernel) -> None:
    for entered in ("", "   ", None, 12):
        error = refused(world, "settings.storeKey", "key-runway", entered)
        assert (error.code, error.message) == ("invalid-input", "Type the key.")
    assert refused(world, "settings.storeKey", "key-none", TEST_KEY).message == "There is no key key-none."
    assert key_store(world).present("key-runway") is False
    assert next(k for k in world.state["keys"] if k["id"] == "key-runway")["present"] is False


def test_no_key_entry_carries_a_value(world: GuardKernel) -> None:
    call(world, "settings.storeKey", "key-runway", TEST_KEY)
    for key in call(world, "settings.get")["keys"]:
        assert not {"value", "secret", "token"} & set(key)
    assert TEST_KEY not in json.dumps(world.state)


def _post(port: int, name: str, args: list[Any]) -> tuple[int, str]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    connection.request("POST", f"/rpc/{name}", body=json.dumps({"args": args}), headers={"Authorization": f"Bearer {SECRET}"})
    response = connection.getresponse()
    text = response.read().decode("utf-8")
    connection.close()
    return response.status, text


@pytest.fixture
def served(tmp_path: Path, contract_dir: Path) -> Iterator[tuple[ServerThread, GuardKernel]]:
    config = GuardConfig(data_dir=tmp_path / "data", mode="stand-in", contract_dir=contract_dir)
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW}, scene_sink=None)
    ctx = ServerContext(mode="stand-in", contract_dir=contract_dir, config=config, kernel=kernel, app_secret=SECRET)
    server = ServerThread(create_app(ctx)).start()
    yield server, kernel
    server.stop()


def test_a_stored_key_is_in_no_file_no_log_line_and_no_answer(served: tuple[ServerThread, GuardKernel], caplog: pytest.LogCaptureFixture) -> None:
    server, kernel = served
    caplog.set_level(logging.DEBUG)
    answers: list[str] = []
    for key_id, entered in (("key-runway", TEST_KEY), ("key-sketchfab", TEST_KEY_LINES), ("key-anthropic", TEST_KEY)):
        status, text = _post(server.port, "settings.storeKey", [key_id, entered])
        assert status == 200
        answers.append(text)
    # A refusal does not repeat what was typed either.
    status, text = _post(server.port, "settings.storeKey", ["key-none", TEST_KEY])
    assert status == 404
    answers.append(text)
    for name, args in (
        ("settings.get", []),
        ("hub.connectors", []),
        ("projects.list", []),
        ("history.list", ["veranza"]),
        ("conversation.get", ["veranza"]),
        ("history.list", ["alder"]),
    ):
        status, text = _post(server.port, name, args)
        assert status == 200, name
        answers.append(text)
    assert key_store(kernel).read_for_use("key-anthropic") == TEST_KEY

    for text in answers:
        for secret in (TEST_KEY, "zzLINE"):
            assert secret not in text
    # The server's log saw the calls (method, duration and outcome only).
    assert any("settings.storeKey" in record.getMessage() for record in caplog.records)
    for record in caplog.records:
        line = record.getMessage() + repr(record.args)
        assert TEST_KEY not in line and "zzLINE" not in line
    data_dir = kernel.config.data_dir
    for path in data_dir.rglob("*"):
        if path.is_file():
            raw = path.read_bytes()
            assert TEST_KEY.encode() not in raw and b"zzLINE" not in raw, path
    assert TEST_KEY not in repr(key_store(kernel))


def test_a_restart_in_stand_in_mode_keeps_the_worlds_marks(world: GuardKernel) -> None:
    call(world, "settings.storeKey", "key-runway", TEST_KEY)
    world.persist()
    again = load_guard(world.config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert next(k for k in again.state["keys"] if k["id"] == "key-runway")["present"] is True
    # A key store in memory forgets the key itself when the Guard stops.
    assert key_store(again).present("key-runway") is False


# ---------------------------------------------------------------- carrier mode: the key store is the record
def test_with_the_carrier_presence_comes_from_the_key_store(tmp_path: Path, contract_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    config = GuardConfig(data_dir=tmp_path / "data", mode="carrier", contract_dir=contract_dir)
    first = open_guard(config, clock=FixedClock.at(NOW), options={})
    assert isinstance(key_store(first), MemoryKeyStore)
    assert all(k["present"] is False for k in call(first, "settings.get")["keys"])
    higgsfield = next(c for c in first.state["connectors"] if c["id"] == "higgsfield")
    assert higgsfield["state"] == "signed-out"
    assert refused(first, "hub.signIn", "higgsfield").code == "sign-in-unavailable"
    call(first, "settings.storeKey", "key-higgsfield", TEST_KEY)
    assert next(c for c in first.state["connectors"] if c["id"] == "higgsfield")["state"] == "signed-in"
    first.persist()

    # The next start reads presence from its key store: a store that still holds the key keeps it present.
    held = MemoryKeyStore()
    held.store("key-higgsfield", TEST_KEY)

    def loaded_with(store: MemoryKeyStore) -> GuardKernel:
        with monkeypatch.context() as patch:
            patch.setattr(keys_store_module, "default_key_store", lambda config: store)
            return load_guard(config, clock=FixedClock.at(NOW), options={})

    again = loaded_with(held)
    assert next(k for k in again.state["keys"] if k["id"] == "key-higgsfield")["present"] is True
    gone = loaded_with(MemoryKeyStore())
    assert next(k for k in gone.state["keys"] if k["id"] == "key-higgsfield")["present"] is False
    assert next(c for c in gone.state["connectors"] if c["id"] == "higgsfield")["state"] == "signed-out"
    for path in config.data_dir.rglob("*"):
        if path.is_file():
            assert TEST_KEY.encode() not in path.read_bytes(), path


def test_install_key_store(world: GuardKernel) -> None:
    store = MemoryKeyStore()
    install_key_store(world, store)
    call(world, "settings.storeKey", "key-runway", TEST_KEY)
    assert store.read_for_use("key-runway") == TEST_KEY
