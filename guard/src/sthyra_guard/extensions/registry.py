"""The Guard's Extension table, built from manifests on disk when the Guard loads them.

Manifests are read from `<repo>/extensions/*/extension.json` (GuardConfig.extensions_dir) and any configured folder,
one Extension per subfolder, folders in the order given and subfolders by name. A manifest that fails the contract is
not loaded; the reason is kept in `problems`. The first folder that holds an id wins. An id that is the first part
of one of the Guard's own actions (`object`, `scene`, `material`, ...) is refused, so an Extension Command never reads
like a Typed Action in a Role's list or a Standing Approval.

The command table maps `<extension>.<command>` to the level, kinds of Change, properties and inputs its manifest
declares. It is the Guard's own (P1): a request names an action, and everything else about it is read from here.

On and off are kept in the workstation's `extensions.json`, the Hub's Extension list (the Guard writes its whole
`state["extensions"]` there). An Extension the file does not list is off until the person switches it on.
`merge_into` brings the loaded Extensions into that list in the `types.ts` shape, keeping each one's on or off and
its recent runs.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType
from typing import Any

from ..config import GuardConfig
from ..core.rules import TYPED_ACTIONS
from ..jsonio import StrictJsonError, read_json, write_json_atomic
from .compare import Declared
from .manifest import InputSpec, Level, Manifest, ManifestError, read_manifest

MANIFEST = "extension.json"
# The first parts of the Guard's own actions: the AI's Typed Actions and the internal ones only Guard code reaches (C4).
RESERVED_IDS = frozenset({a.split(".")[0] for a in TYPED_ACTIONS} | {"scene", "material", "extension", "undo", "max"})


@dataclass(frozen=True)
class CommandEntry:
    """One row of the command table: what the Guard knows about `<extension>.<command>`."""

    action: str
    extension_id: str
    command_id: str
    level: Level
    change_kinds: tuple[str, ...]
    properties: tuple[str, ...]
    inputs: tuple[InputSpec, ...]
    connector_id: str | None
    price_cents: int | None

    @property
    def kind(self) -> str | None:
        """The kind of Change the Guard classifies the command by."""
        return self.change_kinds[0] if self.level == "change" and self.change_kinds else None

    def declared(self, targets: Sequence[str] | None = None) -> Declared:
        """What the after-check compares the scene with: this command's declaration, on these targets."""
        return {"level": self.level, "changeKinds": list(self.change_kinds), "properties": list(self.properties),
                "targets": None if targets is None else list(targets)}


@dataclass(frozen=True)
class LoadedExtension:
    manifest: Manifest
    folder: Path


@dataclass(frozen=True)
class LoadProblem:
    folder: str
    message: str


def _module_present(folder: Path, manifest: Manifest) -> bool:
    base = folder / manifest.python.folder
    return (base / f"{manifest.python.module}.py").is_file() or (base / manifest.python.module / "__init__.py").is_file()


def hub_entry(manifest: Manifest, *, enabled: bool) -> dict[str, Any]:
    """An Extension in the shape of `types.ts` `Extension`, as the Hub and the classifier read it."""
    commands = []
    for c in manifest.commands:
        entry: dict[str, Any] = {"id": c.id, "name": c.name, "level": c.level, "description": c.description,
                                 "paid": c.price_cents is not None}
        if c.change_kind:
            entry["changeKind"] = c.change_kind
        if c.connector:
            entry["connectorId"] = c.connector
        if c.price_cents is not None:
            entry["priceCents"] = c.price_cents
        commands.append(entry)
    leaving = [s.data for s in manifest.sends_out]
    return {
        "id": manifest.id,
        "name": manifest.name,
        "version": manifest.version,
        "summary": manifest.summary,
        "enabled": enabled,
        "needs": manifest.needs.as_text(),
        "outsideServices": [s.service for s in manifest.sends_out],
        "dataLeaving": "; ".join(leaving) if leaving else "Nothing",
        "commands": commands,
        "recentRuns": [],
    }


class ExtensionRegistry:
    def __init__(self, folders: Sequence[Path | str], *, on_off_file: Path | str | None = None) -> None:
        self.folders = [Path(f) for f in folders]
        self.on_off_file = None if on_off_file is None else Path(on_off_file)
        self._extensions: dict[str, LoadedExtension] = {}
        self._commands: dict[str, CommandEntry] = {}
        self._problems: list[LoadProblem] = []

    @classmethod
    def for_config(cls, config: GuardConfig, extra_folders: Sequence[Path | str] = ()) -> ExtensionRegistry:
        """The repository's extensions/ folder and any configured ones, with on and off in workstation/extensions.json."""
        return cls([config.extensions_dir, *extra_folders], on_off_file=config.workstation_dir / "extensions.json")

    # ----- loading -----

    def load(self) -> ExtensionRegistry:
        extensions: dict[str, LoadedExtension] = {}
        problems: list[LoadProblem] = []
        for root in self.folders:
            if not root.is_dir():
                continue
            for folder in sorted(p for p in root.iterdir() if p.is_dir() and (p / MANIFEST).is_file()):
                try:
                    manifest = read_manifest(folder / MANIFEST)
                except ManifestError as error:
                    problems.append(LoadProblem(str(folder), error.message))
                    continue
                if manifest.id in RESERVED_IDS:
                    problems.append(LoadProblem(str(folder), f"The id {manifest.id} is the start of the Guard's own actions."))
                    continue
                if manifest.id in extensions:
                    problems.append(LoadProblem(str(folder), f"Another folder already holds the Extension {manifest.id}."))
                    continue
                if not _module_present(folder, manifest):
                    problems.append(LoadProblem(str(folder), f"There is no Python module called {manifest.python.module} in it."))
                    continue
                extensions[manifest.id] = LoadedExtension(manifest, folder)
        commands: dict[str, CommandEntry] = {}
        for extension in extensions.values():
            m = extension.manifest
            for c in m.commands:
                action = f"{m.id}.{c.id}"
                commands[action] = CommandEntry(action, m.id, c.id, c.level, c.declares.change_kinds, c.declares.properties,
                                                c.inputs, c.connector, c.price_cents)
        self._extensions, self._commands, self._problems = extensions, commands, problems
        return self

    @property
    def extensions(self) -> Mapping[str, LoadedExtension]:
        return MappingProxyType(self._extensions)

    @property
    def commands(self) -> Mapping[str, CommandEntry]:
        return MappingProxyType(self._commands)

    @property
    def problems(self) -> list[LoadProblem]:
        return list(self._problems)

    def command(self, action: str) -> CommandEntry | None:
        """The table's row for an action, or None. Nothing about the request is read."""
        return self._commands.get(action) if isinstance(action, str) else None

    # ----- on and off -----

    def _listed(self) -> list[dict[str, Any]]:
        if self.on_off_file is None:
            return []
        try:
            value = read_json(self.on_off_file, [])
        except (StrictJsonError, OSError, UnicodeDecodeError):
            return []
        return [e for e in value if isinstance(e, dict) and isinstance(e.get("id"), str)] if isinstance(value, list) else []

    def on_off(self) -> dict[str, bool]:
        """Each listed Extension's switch. Only `true` is on."""
        return {e["id"]: e.get("enabled") is True for e in self._listed()}

    def is_enabled(self, extension_id: str) -> bool:
        return self.on_off().get(extension_id, False)

    def set_enabled(self, extension_id: str, enabled: bool) -> dict[str, Any]:
        """Switches a loaded Extension on or off in extensions.json. With a Guard running, its state is the list to
        change (`settings.setExtensionEnabled`); the Guard writes it to this same file."""
        if self.on_off_file is None:
            raise ValueError("This Extension table has no extensions.json to keep on and off in.")
        loaded = self._extensions.get(extension_id)
        if loaded is None:
            raise KeyError(extension_id)
        listed = self._listed()
        entry = next((e for e in listed if e["id"] == extension_id), None)
        if entry is None:
            entry = hub_entry(loaded.manifest, enabled=bool(enabled))
            listed.append(entry)
        entry["enabled"] = bool(enabled)
        write_json_atomic(self.on_off_file, listed)
        return entry

    # ----- the Hub's list -----

    def hub_entry(self, extension_id: str) -> dict[str, Any]:
        loaded = self._extensions[extension_id]
        return hub_entry(loaded.manifest, enabled=self.is_enabled(extension_id))

    def merge_into(self, extensions: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Brings every loaded Extension into the Hub's list, in place: an entry already there takes the manifest's
        description and commands and keeps its on or off and its recent runs; a new one is added after the others."""
        switches = self.on_off()
        for extension_id, loaded in self._extensions.items():
            current = next((e for e in extensions if isinstance(e, dict) and e.get("id") == extension_id), None)
            if current is None:
                extensions.append(hub_entry(loaded.manifest, enabled=switches.get(extension_id, False)))
                continue
            fresh = hub_entry(loaded.manifest, enabled=current.get("enabled") is True)
            fresh["recentRuns"] = current.get("recentRuns", [])
            current.clear()
            current.update(fresh)
        return extensions
