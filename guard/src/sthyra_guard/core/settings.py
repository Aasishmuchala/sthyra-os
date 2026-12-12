"""Settings: theme, defaults, caps, Role models, keys (rule KY) and studio standards (rule ST).

A port of app/src/guard/sample/core/settings.ts (`settings.about` is set-up's). A key goes one way: the entered text is
checked, handed to this Guard's key store (keys/), and dropped. The state keeps only that a key is present, so no
read, History line, file or log can return it.

Departures from settings.ts, each because real infrastructure replaces sample state:
- `storeKey` hands the key (without the spaces around it) to the key store and `removeKey` takes it out; the sample
  kept no key at all.
- In carrier mode the key store is the record: when the Guard is loaded, each key's `present` is read from it, and a
  Connector whose key is missing is signed out, so storing the key signs it in again (rule KY).
"""

from __future__ import annotations

from typing import Any

from ..errors import UNDEFINED
from ..jsonio import is_number
from ..keys import key_store
from ..registry import LOAD_ORDER, on_load, rpc
from .text import js_round, js_string, js_trim

# Which Connector each key is for (data/settings.ts). The Anthropic key is for the conversation, not a Connector.
KEY_CONNECTORS: dict[str, str | None] = {
    "key-anthropic": None,
    "key-higgsfield": "higgsfield",
    "key-runway": "runway",
    "key-sketchfab": "sketchfab",
}

STANDARD_GROUPS = ("naming", "layers", "units", "gamma", "locations")


def settings_view(k: Any) -> dict[str, Any]:
    """`Settings` as the screens read it."""
    state = k.state
    projects = sorted(state["projects"], key=lambda p: p["lastActivityAt"], reverse=True)
    return {
        "keys": state["keys"],
        "defaultSetting": state["defaultSetting"],
        "defaultCapCents": state["defaultCapCents"],
        "warnAtPercent": 80,
        "roles": state["roles"],
        "theme": state["theme"],
        "seats": state["seats"],
        "projectCaps": [
            {"projectId": p["id"], "name": p["name"], "capCents": p["capCents"], "spendCents": p["spendCents"]} for p in projects
        ],
    }


def _view(k: Any) -> dict[str, Any]:
    from .projects import refresh_month_spend

    refresh_month_spend(k)
    return settings_view(k)


def _key_or_throw(k: Any, key_id: str) -> dict[str, Any]:
    key = next((x for x in k.state["keys"] if x["id"] == key_id), None)
    if key is None:
        k.fail("not-found", f"There is no key {js_string(key_id)}.")
    return key


def _standard_or_throw(k: Any, id: str) -> dict[str, Any]:
    standard = next((s for s in k.state["standards"] if s["id"] == id), None)
    if standard is None:
        k.fail("not-found", f"There is no studio standard {js_string(id)}.")
    return standard


def _connector_for(k: Any, key_id: str) -> dict[str, Any] | None:
    connector_id = KEY_CONNECTORS.get(key_id) if isinstance(key_id, str) else None
    if not connector_id:
        return None
    return next((c for c in k.state["connectors"] if c["id"] == connector_id), None)


def _positive_cents(k: Any, cents: Any) -> int:
    if not is_number(cents) or cents <= 0:
        k.fail("invalid-input", "The cap must be more than $0.")
    return int(js_round(cents))


@rpc("settings.get")
def get(k: Any) -> Any:
    return k.reply(lambda: _view(k))


@rpc("settings.setTheme")
def set_theme(k: Any, theme: Any) -> Any:
    def answer() -> Any:
        k.state["theme"] = theme
        k.store.emit(["settings"])
        return _view(k)

    return k.reply(answer)


@rpc("settings.setDefaultSetting")
def set_default_setting(k: Any, setting: Any) -> Any:
    def answer() -> Any:
        k.state["defaultSetting"] = setting
        k.state["defaultsConfirmations"] += 1
        k.store.emit(["settings", "setup"])
        return _view(k)

    return k.reply(answer)


@rpc("settings.setDefaultCap")
def set_default_cap(k: Any, cents: Any) -> Any:
    def answer() -> Any:
        k.state["defaultCapCents"] = _positive_cents(k, cents)
        k.state["defaultsConfirmations"] += 1
        k.store.emit(["settings", "setup"])
        return _view(k)

    return k.reply(answer)


@rpc("settings.setProjectCap")
def set_project_cap(k: Any, project_id: Any, cents: Any) -> Any:
    def answer() -> Any:
        project = k.project(project_id)
        project["capCents"] = _positive_cents(k, cents)
        k.store.emit(["settings", "projects"], project_id)
        return _view(k)

    return k.reply(answer)


@rpc("settings.setRoleModel")
def set_role_model(k: Any, role: Any, model: Any) -> Any:
    def answer() -> Any:
        setting = next((r for r in k.state["roles"] if r["role"] == role), None)
        if setting is None:
            k.fail("not-found", f"There is no Role {js_string(role)}.")
        setting["model"] = model
        k.store.emit(["settings"])
        return _view(k)

    return k.reply(answer)


@rpc("settings.storeKey")
def store_key(k: Any, key_id: Any, entered: Any) -> Any:
    def answer() -> Any:
        key = _key_or_throw(k, key_id)
        if not isinstance(entered, str) or js_trim(entered) == "":
            k.fail("invalid-input", "Type the key.")
        # The entered text goes to the key store and nowhere else: only that a key is present is kept.
        key_store(k).store(key["id"], js_trim(entered))
        key["present"] = True
        # A Connector that was signed out for want of this key is signed in again (removing it signs it out).
        connector = _connector_for(k, key["id"])
        if connector is not None and connector["state"] == "signed-out":
            connector["state"] = "signed-in"
            connector["stateText"] = "Signed in"
        elif connector is not None and "key was removed" in connector["stateText"]:
            # The key is back: the Connector no longer says it was removed.
            connector["stateText"] = "Signed in" if connector["state"] == "signed-in" else "Not signed in"
        k.store.emit(["settings", "hub", "library", "setup"])
        return _view(k)

    return k.reply(answer)


@rpc("settings.removeKey")
def remove_key(k: Any, key_id: Any) -> Any:
    def answer() -> Any:
        key = _key_or_throw(k, key_id)
        key_store(k).remove(key["id"])
        key["present"] = False
        connector = _connector_for(k, key["id"])
        if connector is not None:
            connector["state"] = "signed-out"
            connector["stateText"] = "Not signed in. Its key was removed"
        k.store.emit(["settings", "hub", "library", "setup"])
        return _view(k)

    return k.reply(answer)


@rpc("settings.standards")
def standards(k: Any) -> Any:
    return k.reply(lambda: k.state["standards"])


@rpc("settings.addStandard")
def add_standard(k: Any, text: Any, group: Any) -> Any:
    def answer() -> Any:
        clean = js_trim(text) if isinstance(text, str) else ""
        if not clean:
            k.fail("invalid-input", "A studio standard needs some text.")
        if group not in STANDARD_GROUPS:
            k.fail("invalid-input", f"{js_string(group)} is not a group of studio standards.")
        standard = {"id": k.store.next_id("other", "std"), "text": clean, "group": group, "enabled": True}
        k.state["standards"].append(standard)
        k.store.emit(["settings", "scene"])
        return standard

    return k.reply(answer)


@rpc("settings.setStandardEnabled")
def set_standard_enabled(k: Any, id: Any, enabled: Any) -> Any:
    def answer() -> Any:
        standard = _standard_or_throw(k, id)
        standard["enabled"] = enabled
        k.store.emit(["settings", "scene"])
        return standard

    return k.reply(answer)


@rpc("settings.removeStandard")
def remove_standard(k: Any, id: Any) -> Any:
    def answer() -> Any:
        _standard_or_throw(k, id)
        k.state["standards"] = [s for s in k.state["standards"] if s["id"] != id]
        k.store.emit(["settings", "scene"])
        return UNDEFINED

    return k.reply(answer)


@on_load(LOAD_ORDER["settings"])
def keys_from_the_key_store(k: Any) -> None:
    """Carrier mode: which keys are present is what the key store holds, read when the Guard is loaded. In stand-in
    and test modes the world's keys are shown as they are (nothing real is behind them)."""
    if k.config.mode != "carrier":
        return
    store = key_store(k)
    for key in k.state["keys"]:
        key["present"] = store.present(key["id"])
        connector = _connector_for(k, key["id"])
        if not key["present"] and connector is not None and connector.get("state") == "signed-in":
            connector["state"] = "signed-out"
            connector["stateText"] = "Not signed in"
