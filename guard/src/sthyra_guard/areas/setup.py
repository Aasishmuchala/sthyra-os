"""Set-up, member `setup`, and `settings.about`.

Each run of set-up keeps two things the person does in it: naming this Seat and confirming the defaults. The other
steps read the facts: the Guard runs, a 3ds Max window is found, the conversation key is present, a Library folder is
linked. Only the 3ds Max, key and folders steps may be skipped.

A port of app/src/guard/sample/areas/setup.ts. The rules, order of operations and sentences are the sample's.

What real infrastructure changes:
- What the sample kept in its closure (the count of default confirmations when this run of set-up began) is kept in
  the area (`confirmationsAtStart`), so a restart of the Guard does not end a run of set-up. Like every area, this one
  is made on first use, never when the Guard is loaded; a run that begins then counts from the Guard's load.
- The Max step reads the 3ds Max windows through the Max link (`k.instances_view()`), brought up to date first.
- With the carrier the area starts incomplete: a first start is a new Seat. The key step follows the key store there
  (core/settings.py), so no key is marked missing here.
- About gives this Guard's own version, its real data folder and which bridge it reaches 3ds Max through.
- While the Library's `folders` is not built, the folders step counts the folders the Library area holds.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .. import __version__
from ..core.text import format_count, js_round, js_trim
from ..errors import NOT_BUILT, GuardError
from ..registry import LOAD_ORDER, on_load, rpc

if TYPE_CHECKING:
    from ..kernel import GuardKernel

SETUP_STEPS = ("seat", "guard", "max", "key", "folders", "defaults")

# Only these steps may be left for later.
SKIPPABLE_STEPS = ("max", "key", "folders")

# The key the conversation needs. The `key` step follows it.
CONVERSATION_KEY = "key-anthropic"

SETUP_STEP_LABELS = {
    "seat": "Name this Seat",
    "guard": "Start the Guard",
    "max": "Find 3ds Max",
    "key": "Add a key",
    "folders": "Link folders",
    "defaults": "Choose the defaults",
}

APP_VERSION = "0.4.0"

# The count of default confirmations when this Guard was loaded, among the Guard's per-Guard values (`k.runtime`).
CONFIRMATIONS_AT_LOAD = "setup.confirmationsAtLoad"

BRIDGES = {
    "stand-in": "Stand-in bridge for 3ds Max, on this machine",
    "test": "Stand-in bridge for 3ds Max, on this machine",
    "carrier": "Bridge to 3ds Max on this workstation",
}


def _starts_complete(k: GuardKernel) -> bool:
    return k.options.get("setupComplete") is not False and k.config.mode != "carrier"


def _area(k: GuardKernel) -> dict[str, Any]:
    def seed() -> dict[str, Any]:
        complete = _starts_complete(k)
        return {
            "complete": complete,
            "seatNamed": complete,
            "defaultsConfirmed": complete,
            "skipped": [],
            "confirmationsAtStart": -1 if complete else k.runtime.get(CONFIRMATIONS_AT_LOAD, k.state["defaultsConfirmations"]),
        }

    return k.area("setup", seed)


def _confirmations_at_start(k: GuardKernel) -> int:
    # An area without the count was made by a Guard that started complete (the sample world's).
    return _area(k).get("confirmationsAtStart", -1)


@on_load(LOAD_ORDER["setup"])
def setup_on_load(k: GuardKernel) -> None:
    if "setup" in k.state["areas"]:
        return
    k.runtime[CONFIRMATIONS_AT_LOAD] = k.state["defaultsConfirmations"]
    # A first run is a new Seat: no conversation key has been stored on it yet.
    if k.world_created and not _starts_complete(k) and k.config.mode != "carrier":
        key = next((entry for entry in k.state["keys"] if entry["id"] == CONVERSATION_KEY), None)
        if key is not None:
            key["present"] = False


def _defaults_confirmed(k: GuardKernel) -> bool:
    area = _area(k)
    return bool(area["defaultsConfirmed"]) or k.state["defaultsConfirmations"] > _confirmations_at_start(k)


def _current_seat(k: GuardKernel) -> dict[str, Any] | None:
    seats = k.state["seats"]
    return next((s for s in seats if s.get("current")), seats[0] if seats else None)


def _library_folders(k: GuardKernel) -> int:
    try:
        return len(k.guard().library.folders())
    except GuardError as error:
        if error.message == NOT_BUILT:
            held = (k.state["areas"].get("librarySources") or {}).get("folders")
            return len(held) if isinstance(held, list) else 0
        return 0
    except Exception:
        # Set-up still answers when the Library does not.
        return 0


def _dollars(cents: float) -> str:
    return f"${format_count(int(js_round(cents / 100)))}"


def _step_of(k: GuardKernel, id: str, folders: int) -> dict[str, Any]:
    area = _area(k)
    skipped = id in area["skipped"]

    def settle(met: bool) -> str:
        return "done" if met else ("skipped" if skipped else "to-do")

    if id == "seat":
        seat = _current_seat(k)
        named = bool(area["seatNamed"]) and seat is not None
        return {
            "id": id,
            "state": "done" if area["seatNamed"] else "to-do",
            "detail": f"{seat['person']['name']} on {seat['workstation']}." if named else "Name the person and the workstation.",
        }
    if id == "guard":
        return {"id": id, "state": "done", "detail": f"Running, version {__version__}."}
    if id == "max":
        windows = k.instances_view()
        found = len(windows) > 0
        return {
            "id": id,
            "state": settle(found),
            "detail": (
                f"{windows[0]['maxVersion']} found, {len(windows)} {'window' if len(windows) == 1 else 'windows'} open."
                if found
                else "3ds Max was not found on this workstation."
            ),
        }
    if id == "key":
        key = next((entry for entry in k.state["keys"] if entry["id"] == CONVERSATION_KEY), None)
        present = bool(key and key.get("present"))
        return {
            "id": id,
            "state": settle(present),
            "detail": f"The {key['name']} key is stored." if present and key else f"No {key['name'] if key else 'conversation'} key is stored yet.",
        }
    if id == "folders":
        return {
            "id": id,
            "state": settle(folders > 0),
            "detail": (
                f"{folders} Library {'folder is' if folders == 1 else 'folders are'} linked." if folders > 0 else "No Library folder is linked yet."
            ),
        }
    setting = "NDA" if k.state["defaultSetting"] == "nda" else "Cloud Allowed"
    return {
        "id": id,
        "state": "done" if _defaults_confirmed(k) else "to-do",
        "detail": f"New Projects start as {setting}, with a {_dollars(k.state['defaultCapCents'])} monthly cap.",
    }


def _view(k: GuardKernel, folders: int) -> dict[str, Any]:
    return {"complete": bool(_area(k)["complete"]), "steps": [_step_of(k, id, folders) for id in SETUP_STEPS], "seat": _current_seat(k)}


def _answer(k: GuardKernel, fn: Any) -> Any:
    """Reads the linked folders first (another area), then answers through the kernel."""
    folders = _library_folders(k)
    return k.reply(lambda: fn(folders))


@rpc("setup.status")
def status(k: GuardKernel) -> Any:
    return _answer(k, lambda folders: _view(k, folders))


@rpc("setup.nameSeat")
def name_seat(k: GuardKernel, input: Any) -> Any:
    given = input if isinstance(input, dict) else {}

    def run(folders: int) -> Any:
        person_name, workstation = given.get("personName"), given.get("workstation")
        name = js_trim(person_name) if isinstance(person_name, str) else ""
        station = js_trim(workstation) if isinstance(workstation, str) else ""
        if not name or not station:
            k.fail("invalid-input", "Type the name of the person and of the workstation.")
        seat = _current_seat(k)
        if seat is None:
            k.fail("invalid-state", "This workstation has no Seat to name.")
        # A new Person object: records that already hold the old one keep what they recorded.
        seat["person"] = {"seatId": seat["person"]["seatId"], "name": name}
        seat["workstation"] = station
        _area(k)["seatNamed"] = True
        k.store.emit(["settings", "setup"])
        return _view(k, folders)

    return _answer(k, run)


@rpc("setup.skip")
def skip(k: GuardKernel, step_id: Any) -> Any:
    def run(folders: int) -> Any:
        if step_id not in SKIPPABLE_STEPS:
            k.fail("invalid-input", "Only finding 3ds Max, adding a key and linking folders can be left for later.")
        area = _area(k)
        if step_id not in area["skipped"]:
            area["skipped"].append(step_id)
        k.store.emit(["setup"])
        return _view(k, folders)

    return _answer(k, run)


@rpc("setup.finish")
def finish(k: GuardKernel) -> Any:
    def run(folders: int) -> Any:
        left = [step for step in _view(k, folders)["steps"] if step["state"] == "to-do"]
        if left:
            k.fail(
                "invalid-state",
                f"Set-up is not finished. Still to do: {', '.join(SETUP_STEP_LABELS[s['id']] for s in left)}.",
                {"steps": [s["id"] for s in left]},
            )
        _area(k)["complete"] = True
        k.store.emit(["setup"])
        return _view(k, folders)

    return _answer(k, run)


@rpc("setup.restart")
def restart(k: GuardKernel) -> Any:
    def run(folders: int) -> Any:
        # Nothing is lost: keys, folders, the Seat's name and the defaults stay as they are.
        area = _area(k)
        area["complete"] = False
        area["seatNamed"] = False
        area["defaultsConfirmed"] = False
        area["confirmationsAtStart"] = k.state["defaultsConfirmations"]
        area["skipped"] = []
        k.store.emit(["setup"])
        return _view(k, folders)

    return _answer(k, run)


@rpc("settings.about")
def about(k: GuardKernel) -> Any:
    return k.reply(
        lambda: {
            "appVersion": APP_VERSION,
            "guardVersion": __version__,
            "bridge": BRIDGES[k.config.mode],
            "dataFolder": str(k.config.data_dir),
            "indexedItems": len(k.state["library"]),
        }
    )


__all__ = ["CONVERSATION_KEY", "SETUP_STEPS", "SETUP_STEP_LABELS", "SKIPPABLE_STEPS"]
