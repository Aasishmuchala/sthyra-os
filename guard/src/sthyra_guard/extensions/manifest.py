"""The Extension contract (architecture 6): `extension.json`, checked by hand with plain messages.

```
{ "id": "sample",                      lowercase letters, digits and hyphens; the part before the dot of an action
  "name": "Sthyra Sample", "version": "1.0.0", "summary": "What it does, for the Hub.",
  "needs": { "max": "2026", "renderer": "V-Ray 7" | null, "maxPlugins": [{ "name": "Forest Pack", "version": "9.0" | null }] },
  "sendsOut": [{ "service": "Higgsfield", "connector": "higgsfield" | absent, "data": "What leaves, and when" }],
  "commands": [{ "id": "prefix-names", "level": "look" | "add" | "change",
                 "description": "For the Hub.", "name"?: "prefix-names",
                 "inputs": [{ "name": "ids", "type": "object-ids", "required": true }],
                 "returns": "What it answers.",
                 "declares": { "changeKinds": ["set-property"], "properties": ["Name"] },
                 "connector"?: "higgsfield", "priceCents"?: 35, "longRunning"?: false }],
  "python": { "module": "sthyra_sample", "folder": "python" } }
```

A Look or Add command declares nothing. A Change command declares at least one kind of Change (never a Free Script);
its first kind is the one the Guard classifies it by. A kind that writes named properties (set-property,
render-settings) names them. A command that uses a Connector names it, and the Extension says in `sendsOut` what
goes out through it. Any field the contract does not have is refused: a manifest the Guard cannot fully read is not
loaded.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from ..jsonio import StrictJsonError, loads

Level = Literal["look", "add", "change"]
LEVELS: tuple[Level, ...] = ("look", "add", "change")
# Every kind of Change but a Free Script, which is never an Extension Command.
CHANGE_KINDS = ("assign-material", "set-property", "transform", "reshape", "set-aside", "relink-paths", "render-settings")
# The kinds whose written property is the one named, so the command must name the properties it writes.
NAMED_PROPERTY_KINDS = ("set-property", "render-settings")
INPUT_TYPES = ("text", "number", "integer", "boolean", "object-id", "object-ids", "file")

_ID = re.compile(r"^[a-z][a-z0-9-]{0,39}$")
_INPUT = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,39}$")
_MODULE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
_VERSION = re.compile(r"^\d{1,6}(\.\d{1,6}){0,3}([-+][0-9A-Za-z.-]{1,40})?$")
LONGEST_TEXT = 2_000


class ManifestError(ValueError):
    """An extension.json the Guard does not load, and why, in plain words."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


@dataclass(frozen=True)
class InputSpec:
    name: str
    type: str
    required: bool


@dataclass(frozen=True)
class Declares:
    change_kinds: tuple[str, ...]
    properties: tuple[str, ...]


@dataclass(frozen=True)
class CommandSpec:
    id: str
    name: str
    level: Level
    description: str
    inputs: tuple[InputSpec, ...]
    returns: str
    declares: Declares
    connector: str | None
    price_cents: int | None
    long_running: bool

    @property
    def change_kind(self) -> str | None:
        """The kind the Guard classifies a Change command by: its first declared kind."""
        return self.declares.change_kinds[0] if self.level == "change" and self.declares.change_kinds else None


@dataclass(frozen=True)
class MaxPluginNeed:
    name: str
    version: str | None


@dataclass(frozen=True)
class Needs:
    max: str | None
    renderer: str | None
    max_plugins: tuple[MaxPluginNeed, ...]

    def as_text(self) -> list[str]:
        """The Hub's list: renderer, 3ds Max, then each Max Plugin with the version it needs."""
        out = [self.renderer] if self.renderer else []
        if self.max:
            out.append(f"3ds Max {self.max}")
        out.extend(f"{p.name} {p.version}" if p.version else p.name for p in self.max_plugins)
        return out


@dataclass(frozen=True)
class SendsOut:
    service: str
    data: str
    connector: str | None


@dataclass(frozen=True)
class PythonEntry:
    module: str
    folder: str


@dataclass(frozen=True)
class Manifest:
    id: str
    name: str
    version: str
    summary: str
    needs: Needs
    sends_out: tuple[SendsOut, ...]
    commands: tuple[CommandSpec, ...]
    python: PythonEntry

    def command(self, command_id: str) -> CommandSpec | None:
        return next((c for c in self.commands if c.id == command_id), None)


# ----- small checks, each naming where the problem is -----


def _fields(value: Any, where: str, required: tuple[str, ...], optional: tuple[str, ...] = ()) -> dict[str, Any]:
    if type(value) is not dict:
        raise ManifestError(f"{where} must be an object with named fields.")
    for key in value:
        if key not in required and key not in optional:
            raise ManifestError(f"{where} has a field the contract does not have: {key}.")
    for key in required:
        if key not in value:
            raise ManifestError(f"{where} needs {key}.")
    return value


def _text(value: Any, where: str, *, empty: bool = False) -> str:
    if not isinstance(value, str) or (not empty and not value.strip()):
        raise ManifestError(f"{where} must be some text.")
    if len(value) > LONGEST_TEXT:
        raise ManifestError(f"{where} is longer than {LONGEST_TEXT} characters.")
    return value


def _optional_text(value: Any, where: str) -> str | None:
    return None if value is None else _text(value, where)


def _ident(value: Any, where: str) -> str:
    if not isinstance(value, str) or not _ID.match(value):
        raise ManifestError(f"{where} must be lowercase letters, digits and hyphens, starting with a letter.")
    return value


def _list(value: Any, where: str, *, at_most: int = 200) -> list[Any]:
    if type(value) is not list:
        raise ManifestError(f"{where} must be a list.")
    if len(value) > at_most:
        raise ManifestError(f"{where} may hold at most {at_most} entries.")
    return value


def _bool(value: Any, where: str) -> bool:
    if not isinstance(value, bool):
        raise ManifestError(f"{where} must be true or false.")
    return value


def _unique(names: list[str], where: str) -> None:
    seen: set[str] = set()
    for name in names:
        if name in seen:
            raise ManifestError(f"{where} names {name} twice.")
        seen.add(name)


# ----- the parts -----


def _needs(value: Any) -> Needs:
    raw = _fields(value, "needs", (), ("max", "renderer", "maxPlugins"))
    max_plugins = []
    for i, item in enumerate(_list(raw.get("maxPlugins", []), "needs.maxPlugins")):
        where = f"needs.maxPlugins[{i}]"
        entry = _fields(item, where, ("name",), ("version",))
        max_plugins.append(MaxPluginNeed(_text(entry["name"], f"{where}.name"), _optional_text(entry.get("version"), f"{where}.version")))
    _unique([p.name for p in max_plugins], "needs.maxPlugins")
    return Needs(_optional_text(raw.get("max"), "needs.max"), _optional_text(raw.get("renderer"), "needs.renderer"), tuple(max_plugins))


def _sends_out(value: Any) -> tuple[SendsOut, ...]:
    out = []
    for i, item in enumerate(_list(value, "sendsOut")):
        where = f"sendsOut[{i}]"
        entry = _fields(item, where, ("service", "data"), ("connector",))
        connector = None if entry.get("connector") is None else _ident(entry["connector"], f"{where}.connector")
        out.append(SendsOut(_text(entry["service"], f"{where}.service"), _text(entry["data"], f"{where}.data"), connector))
    _unique([s.service for s in out], "sendsOut")
    return tuple(out)


def _inputs(value: Any, where: str) -> tuple[InputSpec, ...]:
    out = []
    for i, item in enumerate(_list(value, where, at_most=40)):
        at = f"{where}[{i}]"
        entry = _fields(item, at, ("name", "type", "required"))
        if not isinstance(entry["name"], str) or not _INPUT.match(entry["name"]):
            raise ManifestError(f"{at}.name must be letters, digits and underscores, starting with a letter.")
        if entry["type"] not in INPUT_TYPES:
            raise ManifestError(f"{at}.type must be one of: {', '.join(INPUT_TYPES)}.")
        out.append(InputSpec(entry["name"], entry["type"], _bool(entry["required"], f"{at}.required")))
    _unique([s.name for s in out], where)
    return tuple(out)


def _declares(value: Any, level: str, where: str) -> Declares:
    raw = _fields(value, where, ("changeKinds", "properties"))
    kinds = _list(raw["changeKinds"], f"{where}.changeKinds", at_most=len(CHANGE_KINDS))
    for i, kind in enumerate(kinds):
        if kind not in CHANGE_KINDS:
            raise ManifestError(f"{where}.changeKinds[{i}] must be one of: {', '.join(CHANGE_KINDS)}.")
    properties = [_text(p, f"{where}.properties[{i}]") for i, p in enumerate(_list(raw["properties"], f"{where}.properties"))]
    _unique(list(kinds), f"{where}.changeKinds")
    _unique(properties, f"{where}.properties")
    if level != "change" and (kinds or properties):
        article = "an Add" if level == "add" else "a Look"
        raise ManifestError(f"{where}: {article} command changes nothing that was there, so it declares nothing.")
    if level == "change" and not kinds:
        raise ManifestError(f"{where}.changeKinds: a Change command declares at least one kind of Change.")
    if any(k in NAMED_PROPERTY_KINDS for k in kinds) and not properties:
        raise ManifestError(f"{where}.properties: a command that sets named properties names them.")
    return Declares(tuple(kinds), tuple(properties))


def _command(value: Any, i: int) -> CommandSpec:
    where = f"commands[{i}]"
    raw = _fields(value, where, ("id", "level", "description", "inputs", "returns", "declares"),
                  ("name", "connector", "priceCents", "longRunning"))
    if raw["level"] not in LEVELS:
        raise ManifestError(f"{where}.level must be look, add or change.")
    level: Level = raw["level"]
    price = raw.get("priceCents")
    if price is not None and (isinstance(price, bool) or not isinstance(price, int) or price <= 0):
        raise ManifestError(f"{where}.priceCents must be a whole number of cents above zero.")
    if price is not None and raw.get("connector") is None:
        raise ManifestError(f"{where}: a paid command names the Connector it pays through.")
    return CommandSpec(
        id=_ident(raw["id"], f"{where}.id"),
        name=_text(raw.get("name", raw["id"]), f"{where}.name"),
        level=level,
        description=_text(raw["description"], f"{where}.description"),
        inputs=_inputs(raw["inputs"], f"{where}.inputs"),
        returns=_text(raw["returns"], f"{where}.returns"),
        declares=_declares(raw["declares"], level, f"{where}.declares"),
        connector=None if raw.get("connector") is None else _ident(raw["connector"], f"{where}.connector"),
        price_cents=price,
        long_running=_bool(raw.get("longRunning", False), f"{where}.longRunning"),
    )


def _python(value: Any) -> PythonEntry:
    raw = _fields(value, "python", ("module", "folder"))
    if not isinstance(raw["module"], str) or not _MODULE.match(raw["module"]):
        raise ManifestError("python.module must be the name of a Python module: letters, digits and underscores.")
    folder = _text(raw["folder"], "python.folder")
    parts = re.split(r"[\\/]+", folder)
    if folder.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", folder) or ".." in parts:
        raise ManifestError("python.folder must be a folder inside the Extension's own folder.")
    return PythonEntry(raw["module"], folder)


def parse_manifest(raw: Any) -> Manifest:
    """A checked Manifest from parsed JSON, or ManifestError saying what is wrong."""
    top = _fields(raw, "extension.json", ("id", "name", "version", "summary", "needs", "sendsOut", "commands", "python"))
    version = top["version"]
    if not isinstance(version, str) or not _VERSION.match(version):
        raise ManifestError("version must be numbers with dots, such as 1.0.0.")
    commands = tuple(_command(c, i) for i, c in enumerate(_list(top["commands"], "commands", at_most=100)))
    if not commands:
        raise ManifestError("commands must hold at least one command.")
    _unique([c.id for c in commands], "commands")
    sends_out = _sends_out(top["sendsOut"])
    declared_connectors = {s.connector for s in sends_out if s.connector}
    for i, command in enumerate(commands):
        if command.connector and command.connector not in declared_connectors:
            raise ManifestError(f"commands[{i}] uses the Connector {command.connector}, which sendsOut does not name.")
    return Manifest(
        id=_ident(top["id"], "id"),
        name=_text(top["name"], "name"),
        version=version,
        summary=_text(top["summary"], "summary"),
        needs=_needs(top["needs"]),
        sends_out=sends_out,
        commands=commands,
        python=_python(top["python"]),
    )


def read_manifest(path: Path) -> Manifest:
    """Reads and checks one extension.json. NaN, Infinity and anything that is not JSON are refused."""
    try:
        raw = loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise ManifestError("There is no extension.json in this folder.") from None
    except (StrictJsonError, UnicodeDecodeError, OSError):
        raise ManifestError("extension.json is not JSON the Guard can read.") from None
    return parse_manifest(raw)
