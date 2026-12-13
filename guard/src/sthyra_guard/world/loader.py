"""The sample world (C5) onto disk (C6), and the one way a Guard is loaded: from disk.

`create_world` reads contract/sample-world.json, moves every ISO timestamp by (the world's now - exportedAt), writes
the Projects and the studio files under the world's data folder, hands the scene to the scene sink, then loads the
Guard from disk with `load_guard`, the same path a restart takes.

The scene is not the Guard's to keep: it goes to `scene_sink`, which writes it wherever the Max link reads it. Which
objects are locked is the Guard's, so their names and fingerprints go to each Project's locked-set.json.

`sthyra_guard.world.scene_wiring`, when it exists, provides the stand-in's part:
- `scene_sink(scene: WorldScene) -> None`, called once when a world is written;
- `max_link_for(config, kernel) -> MaxLink | None`, called every time a Guard is loaded in stand-in or test mode.

In carrier mode the Max link is the caller's (`serve` hands `load_guard` the carrier's link), set before the load
hooks run so the areas that follow 3ds Max's events subscribe to it.
"""

from __future__ import annotations

import gzip
import importlib
import threading
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType
from typing import Any, Callable

from .. import registry
from ..clock import Clock, iso_from_ms, is_iso, month_of, ms_from_iso
from ..config import GuardConfig
from ..errors import GuardError
from ..jsonio import is_number, loads
from ..kernel import GuardKernel
from ..storage import Stores, safe_name
from ..storage.state_files import StateFiles

THEMES = ("light", "dark")


@dataclass
class WorldScene:
    """What a new world hands to the scene sink."""

    config: GuardConfig
    scene: list[dict[str, Any]]
    max_windows: list[dict[str, Any]]
    free_scripts: list[dict[str, Any]]
    projects: list[dict[str, Any]]
    folders: dict[str, Path] = field(default_factory=dict)


SceneSink = Callable[[WorldScene], None]

_read_lock = threading.Lock()
_read_cache: dict[tuple[str, int, int], bytes] = {}


def _world_file(contract_dir: Path) -> Path:
    plain = contract_dir / "sample-world.json"
    return plain if plain.is_file() else contract_dir / "sample-world.json.gz"


def read_world(contract_dir: Path) -> dict[str, Any]:
    """A fresh parse of the sample world (plain or gzip). The file's bytes are read once per version of it."""
    path = _world_file(contract_dir)
    stat = path.stat()
    version = (str(path), stat.st_mtime_ns, stat.st_size)
    with _read_lock:
        data = _read_cache.get(version)
        if data is None:
            raw = path.read_bytes()
            data = gzip.decompress(raw) if path.suffix == ".gz" else raw
            _read_cache.clear()
            _read_cache[version] = data
    return loads(data)


def shift_timestamps(value: Any, offset_ms: int) -> Any:
    """Every ISO timestamp string inside `value`, moved by `offset_ms`. Containers are changed in place."""
    if offset_ms == 0:
        return value
    if isinstance(value, str):
        return iso_from_ms(ms_from_iso(value) + offset_ms) if _looks_iso(value) else value
    stack: list[Any] = [value]
    while stack:
        node = stack.pop()
        if isinstance(node, dict):
            for name, item in node.items():
                if isinstance(item, str):
                    if _looks_iso(item):
                        node[name] = iso_from_ms(ms_from_iso(item) + offset_ms)
                elif isinstance(item, (dict, list)):
                    stack.append(item)
        elif isinstance(node, list):
            for i, item in enumerate(node):
                if isinstance(item, str):
                    if _looks_iso(item):
                        node[i] = iso_from_ms(ms_from_iso(item) + offset_ms)
                elif isinstance(item, (dict, list)):
                    stack.append(item)
    return value


def _looks_iso(text: str) -> bool:
    return len(text) == 24 and text[-1] == "Z" and text[10] == "T" and is_iso(text)


def world_options(body: Any) -> dict[str, Any]:
    """The SampleGuardOptions of `POST /_test/worlds` (C2), checked. `latencyMs` is accepted and ignored."""
    if body is None:
        body = {}
    if not isinstance(body, dict):
        raise GuardError("invalid-input", "The world's options must be an object.")
    options: dict[str, Any] = {}
    now = body.get("now")
    if now is not None:
        if isinstance(now, str) and is_iso(now):
            options["now"] = now
        elif is_number(now):
            options["now"] = iso_from_ms(int(now))
        else:
            raise GuardError("invalid-input", "The world's now must be an ISO time.")
    step = body.get("applyStepMs")
    if step is not None:
        if not is_number(step) or step < 0:
            raise GuardError("invalid-input", "applyStepMs must be a number of milliseconds.")
        options["applyStepMs"] = step
    fail_areas = body.get("failAreas")
    if fail_areas is not None:
        if not isinstance(fail_areas, list) or not all(isinstance(a, str) for a in fail_areas):
            raise GuardError("invalid-input", "failAreas must be a list of member names.")
        options["failAreas"] = list(fail_areas)
    setup = body.get("setupComplete")
    if setup is not None:
        if not isinstance(setup, bool):
            raise GuardError("invalid-input", "setupComplete must be true or false.")
        options["setupComplete"] = setup
    theme = body.get("initialTheme")
    if theme is not None:
        if theme not in THEMES:
            raise GuardError("invalid-input", "initialTheme must be light or dark.")
        options["initialTheme"] = theme
    return options


def _optional_module(name: str) -> ModuleType | None:
    try:
        return importlib.import_module(name)
    except ModuleNotFoundError as error:
        if error.name == name:
            return None
        raise


def default_scene_sink() -> SceneSink | None:
    wiring = _optional_module("sthyra_guard.world.scene_wiring")
    return getattr(wiring, "scene_sink", None) if wiring else None


def _locked_objects(scene: list[dict[str, Any]]) -> dict[str, dict[str, dict[str, Any]]]:
    out: dict[str, dict[str, dict[str, Any]]] = {}
    for o in scene:
        if o.get("locked"):
            out.setdefault(o["projectId"], {})[o["id"]] = {"name": o.get("name"), "fingerprint": o.get("fingerprint")}
    return out


def write_world(
    config: GuardConfig,
    world: dict[str, Any],
    *,
    now_ms: int,
    options: dict[str, Any] | None = None,
    scene_sink: SceneSink | None = None,
) -> None:
    """Writes a world (already read) under `config.data_dir` in the layout of C6."""
    options = options or {}
    shift_timestamps(world, now_ms - ms_from_iso(world["exportedAt"]))
    state: dict[str, Any] = world["state"]
    scene: list[dict[str, Any]] = state.pop("scene", [])

    stores = Stores(config)
    folders: dict[str, Path] = {}
    for project in state["projects"]:
        folder = config.stand_in_dir / "projects" / safe_name(project["id"])
        folder.mkdir(parents=True, exist_ok=True)
        stores.register_project(project["id"], folder)
        folders[project["id"]] = folder

    locked = _locked_objects(scene)
    state["lockedObjects"] = {p["id"]: locked.get(p["id"], {}) for p in state["projects"]}
    state.setdefault("quoteSendsPicture", {})
    state.setdefault("quoteAction", {})
    if options.get("initialTheme") is not None:
        state["theme"] = options["initialTheme"]
    if options.get("setupComplete") is False:
        # The sample makes set-up's data when the Guard is assembled, from this option: let it be made again.
        state.get("areas", {}).pop("setup", None)

    StateFiles(stores).save(state, month_of(iso_from_ms(now_ms)))

    seat_of_person = {s["person"]["name"]: s["id"] for s in state["seats"]}
    current = next((s for s in state["seats"] if s.get("current")), state["seats"][0] if state["seats"] else None)
    for entry in world.get("history", []):
        seat = seat_of_person.get(entry.get("person") or "", current["id"] if current else "seat-01")
        stores.history.append(entry, seat)

    if scene_sink is not None:
        scene_sink(
            WorldScene(
                config=config,
                scene=scene,
                max_windows=state["maxWindows"],
                free_scripts=world.get("freeScripts", []),
                projects=state["projects"],
                folders=folders,
            )
        )


def load_guard(
    config: GuardConfig,
    *,
    clock: Clock,
    options: dict[str, Any] | None = None,
    world_created: bool = False,
    max_link: Any = None,
) -> GuardKernel:
    """Loads a Guard from its data folder: the one load path for a new world, a first start and a restart. `max_link`
    is the carrier's link in carrier mode; stand-in and test modes wire the stand-in themselves."""
    config.put_max_on_path()
    registry.load_handlers(config.contract_dir)
    stores = Stores(config)
    files = StateFiles(stores)
    state, history = files.load(month_of(iso_from_ms(clock.now_ms())))
    kernel = GuardKernel(
        config=config,
        stores=stores,
        state_files=files,
        state=state,
        history=history,
        clock=clock,
        options=options,
    )
    kernel.world_created = world_created
    if max_link is not None and not config.uses_stand_in:
        kernel.max_link = max_link
    if config.uses_stand_in:
        wiring = _optional_module("sthyra_guard.world.scene_wiring")
        make_link = getattr(wiring, "max_link_for", None) if wiring else None
        if make_link is not None:
            kernel.max_link = make_link(config, kernel)
    with kernel.lock:
        for hook in registry.load_hooks():
            hook(kernel)
        kernel.persist()
    return kernel


_DEFAULT = object()


def create_world(
    config: GuardConfig,
    *,
    clock: Clock,
    options: dict[str, Any] | None = None,
    scene_sink: SceneSink | None | object = _DEFAULT,
) -> GuardKernel:
    """Writes the sample world at the clock's now and loads a Guard on it."""
    sink = default_scene_sink() if scene_sink is _DEFAULT else scene_sink
    world = read_world(config.contract_dir)
    write_world(config, world, now_ms=clock.now_ms(), options=options, scene_sink=sink)  # type: ignore[arg-type]
    return load_guard(config, clock=clock, options=options, world_created=True)


def studio_state(world: dict[str, Any], now_ms: int) -> dict[str, Any]:
    """A first start with the carrier: the Guard's own tables from the world (Roles, Connectors, Extensions, keys,
    standards) and nothing of the sample's Projects. Set-up names the Seat."""
    from ..state import empty_state

    source = world["state"]
    state = empty_state()
    for part in ("roles", "connectors", "extensions", "standards", "defaultSetting", "defaultCapCents"):
        state[part] = source[part]
    state["keys"] = [{**k, "present": False, "lastUsedAt": None} for k in source["keys"]]
    for extension in state["extensions"]:
        extension["recentRuns"] = []
    for connector in state["connectors"]:
        connector["spendCents"] = 0
    now = iso_from_ms(now_ms)
    state["seats"] = [
        {"id": "seat-01", "person": {"seatId": "seat-01", "name": "This Seat"}, "workstation": "This workstation", "current": True, "lastActiveAt": now}
    ]
    state["counters"] = dict(source["counters"])
    return state


def open_guard(config: GuardConfig, *, clock: Clock, options: dict[str, Any] | None = None, max_link: Any = None) -> GuardKernel:
    """`serve`: loads the Guard from its data folder; on a first start writes the stand-in world (stand-in mode) or
    the studio tables (carrier mode) first. `max_link`: the carrier's link, in carrier mode."""
    stores = Stores(config)
    if stores.workstation.exists():
        return load_guard(config, clock=clock, options=options, max_link=max_link)
    if config.uses_stand_in:
        return create_world(config, clock=clock, options=options)
    world = read_world(config.contract_dir)
    state = studio_state(world, clock.now_ms())
    StateFiles(stores).save(state, month_of(iso_from_ms(clock.now_ms())))
    return load_guard(config, clock=clock, options=options, world_created=True, max_link=max_link)
