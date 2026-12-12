"""Which handler answers each `member.method`, and what each Guard does when it is loaded.

A handler is a plain function `handler(k, *args)` taking the world's GuardKernel and the method's arguments in the
order of `client.ts`; it is synchronous and runs in a worker thread under the kernel's lock. Bind one with
`@rpc("member.method")` in any module under `sthyra_guard.core` or `sthyra_guard.areas`: `load_handlers()` imports
every module there, so no shared list is edited. `areas/_stubs.py` binds a stub answering "Not built yet." to every
method of the contract; a real handler always wins over a stub, and two real handlers for one method are an error.

`@on_load(order)` runs a function once for every Guard loaded (a new world, a start, a restart): the Python form of
each `create<Area>(k)` body of the sample, which registers scripted requests and listeners when the Guard is
assembled. Use the order of `LOAD_ORDER`, which follows `createSampleGuard` in sample/index.ts, so the scripted
requests come in the sample's order.

The table of bindings is code, the same for every world; no world's data is kept here.
"""

from __future__ import annotations

import importlib
import pkgutil
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Iterable, Iterator

from .errors import not_built
from .jsonio import read_json

if TYPE_CHECKING:
    from .kernel import GuardKernel

Handler = Callable[..., Any]
LoadHook = Callable[["GuardKernel"], None]

# The order in which `createSampleGuard` assembles the core and the areas (sample/index.ts).
LOAD_ORDER: dict[str, int] = {
    "submit": 10,
    "studio": 20,
    "max": 30,
    "freeScript": 40,
    "projects": 50,
    "settings": 60,
    "setup": 70,
    "projectsArea": 80,
    "conversation": 90,
    "proposals": 100,
    "decisions": 110,
    "recovery": 120,
    "lockedSet": 130,
    "sceneHealth": 140,
    "sceneVersions": 150,
    "shots": 160,
    "pictures": 170,
    "film": 180,
    "render": 190,
    "librarySources": 200,
    "libraryItems": 210,
    "hubDetails": 220,
    "workflows": 230,
    "delivery": 240,
}

HANDLER_PACKAGES = ("sthyra_guard.core", "sthyra_guard.areas")


@dataclass(frozen=True)
class Binding:
    name: str
    fn: Handler
    stub: bool

    @property
    def module(self) -> str:
        return getattr(self.fn, "__module__", "?")


class RegistryError(RuntimeError):
    """The Guard's handlers do not match the contract; it does not start."""


_bindings: dict[str, Binding] = {}
_hooks: dict[tuple[str, str], tuple[int, LoadHook]] = {}
_loaded: set[str] = set()
_lock = threading.RLock()


def _same(a: Handler, b: Handler) -> bool:
    return (getattr(a, "__module__", None), getattr(a, "__qualname__", None)) == (
        getattr(b, "__module__", None),
        getattr(b, "__qualname__", None),
    )


def bind(name: str, fn: Handler, *, stub: bool = False) -> None:
    if not isinstance(name, str) or name.count(".") != 1:
        raise ValueError(f"{name!r} is not member.method")
    with _lock:
        current = _bindings.get(name)
        if stub:
            if current is None:
                _bindings[name] = Binding(name, fn, True)
            return
        if current is not None and not current.stub and not _same(current.fn, fn):
            raise RegistryError(f"{name} has two handlers: {current.module} and {getattr(fn, '__module__', '?')}")
        _bindings[name] = Binding(name, fn, False)


def rpc(name: str) -> Callable[[Handler], Handler]:
    """Binds the decorated function as the handler of `name`."""

    def decorate(fn: Handler) -> Handler:
        bind(name, fn)
        return fn

    return decorate


def not_built_handler(k: GuardKernel, *args: Any) -> Any:
    """What every stub answers."""
    raise not_built()


def stub(name: str) -> None:
    """Answers "Not built yet." for `name` until a real handler is bound."""
    bind(name, not_built_handler, stub=True)


def on_load(order: int) -> Callable[[LoadHook], LoadHook]:
    def decorate(fn: LoadHook) -> LoadHook:
        with _lock:
            _hooks[(fn.__module__, fn.__qualname__)] = (order, fn)
        return fn

    return decorate


def load_hooks() -> list[LoadHook]:
    with _lock:
        ordered = sorted(_hooks.items(), key=lambda item: (item[1][0], item[0]))
    return [fn for _, (_, fn) in ordered]


@contextmanager
def overriding(name: str, fn: Handler) -> Iterator[None]:
    """For tests only: `name` answers with `fn` inside the block, and with what it had before after it."""
    with _lock:
        before = _bindings.get(name)
        _bindings[name] = Binding(name, fn, False)
    try:
        yield
    finally:
        with _lock:
            if before is None:
                _bindings.pop(name, None)
            else:
                _bindings[name] = before


def binding(name: str) -> Binding | None:
    with _lock:
        return _bindings.get(name)


def bindings() -> dict[str, Binding]:
    with _lock:
        return dict(_bindings)


def load_handlers(contract_dir: Path, packages: Iterable[str] = HANDLER_PACKAGES) -> None:
    """Binds the stubs, then imports every module of the handler packages so their `@rpc` handlers win."""
    from .areas import _stubs

    _stubs.register_stubs(contract_dir)
    for package_name in packages:
        with _lock:
            if package_name in _loaded:
                continue
        try:
            package = importlib.import_module(package_name)
        except ModuleNotFoundError as error:
            if error.name == package_name:
                continue
            raise
        for info in pkgutil.walk_packages(package.__path__, package.__name__ + "."):
            importlib.import_module(info.name)
        with _lock:
            _loaded.add(package_name)


# ---------------------------------------------------------------- the contract
def client_methods(contract_dir: Path) -> list[str]:
    """Every GuardClient method of the sample Guard, with `tools.*` and `demo.*` (contract/guard-client.methods.json)."""
    return list(read_json(contract_dir / "guard-client.methods.json")["methods"])


def internal_methods(contract_dir: Path) -> list[str]:
    """What only the Electron main process may call (contract/guard-app-internal.methods.json, C7)."""
    return list(read_json(contract_dir / "guard-app-internal.methods.json")["methods"])


def _in_mode(name: str, mode: str) -> bool:
    member = name.split(".", 1)[0]
    if member == "tools":
        return mode == "test"
    if member == "demo":
        return mode in ("test", "stand-in")
    return True


def described(mode: str, contract_dir: Path) -> list[str]:
    """The methods `/rpc/_describe` lists in this mode (C2): never `tools.*` outside the test server, `demo.*` only
    with the stand-in, and never the app-internal methods, which only the Electron main process calls."""
    return sorted(name for name in client_methods(contract_dir) if _in_mode(name, mode))


def answered(mode: str, contract_dir: Path) -> set[str]:
    """Every method `/rpc` answers in this mode: the described ones and the app-internal ones."""
    return set(described(mode, contract_dir)) | set(internal_methods(contract_dir))


def check(mode: str, contract_dir: Path) -> None:
    """At start: every method of the contract has a handler, and no handler answers a method outside it."""
    required = [n for n in client_methods(contract_dir) if _in_mode(n, mode) or mode in ("test", "stand-in")]
    required += internal_methods(contract_dir)
    allowed = set(client_methods(contract_dir)) | set(internal_methods(contract_dir))
    current = bindings()
    problems = [f"{name} has no handler" for name in required if name not in current]
    problems += [f"{name} is not in the contract" for name in sorted(current) if name not in allowed]
    if problems:
        raise RegistryError("The Guard's methods do not match the contract: " + "; ".join(problems))
