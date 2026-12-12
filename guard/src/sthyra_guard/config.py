"""Where the Guard runs from and where it keeps things (C6), and in which mode."""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

Mode = Literal["stand-in", "carrier", "test"]
MODES: tuple[Mode, ...] = ("stand-in", "carrier", "test")

# guard/src/sthyra_guard/config.py -> the repository holds guard/, max/, contract/ and extensions/ side by side.
REPO_DIR = Path(__file__).resolve().parents[3]


def default_data_dir() -> Path:
    """C6's data folder for this Seat."""
    if sys.platform == "win32":
        # [win] C6: confirm %LOCALAPPDATA% is the folder the installer and the Electron app agree on.
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / "Sthyra OS"
    return Path.home() / "Library" / "Application Support" / "Sthyra OS"


def default_max_dir() -> Path:
    """The Max-side package's folder: STHYRA_MAX_DIR, else the repository's max/ (C3)."""
    override = os.environ.get("STHYRA_MAX_DIR")
    return Path(override) if override else REPO_DIR / "max"


def default_contract_dir() -> Path:
    override = os.environ.get("STHYRA_CONTRACT_DIR")
    return Path(override) if override else REPO_DIR / "contract"


@dataclass
class GuardConfig:
    """One Guard's folders. A test world is a Guard of its own with its own data folder."""

    data_dir: Path
    mode: Mode = "stand-in"
    max_dir: Path = field(default_factory=default_max_dir)
    contract_dir: Path = field(default_factory=default_contract_dir)
    extensions_dir: Path = field(default_factory=lambda: REPO_DIR / "extensions")

    def __post_init__(self) -> None:
        if self.mode not in MODES:
            raise ValueError(f"{self.mode!r} is not a mode")
        self.data_dir = Path(self.data_dir)

    # ---- the data folder (C6) ----
    @property
    def guard_json(self) -> Path:
        return self.data_dir / "guard.json"

    @property
    def secrets_dir(self) -> Path:
        return self.data_dir / "secrets"

    @property
    def app_secret_path(self) -> Path:
        return self.secrets_dir / "app-secret"

    @property
    def mcp_secret_path(self) -> Path:
        return self.secrets_dir / "mcp-secret"

    @property
    def workstation_dir(self) -> Path:
        return self.data_dir / "workstation"

    @property
    def holding_dir(self) -> Path:
        return self.data_dir / "holding"

    @property
    def by_hand_dir(self) -> Path:
        return self.data_dir / "by-hand"

    @property
    def library_dir(self) -> Path:
        return self.data_dir / "library"

    @property
    def thumbnails_dir(self) -> Path:
        return self.library_dir / "thumbnails"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    @property
    def conversation_dir(self) -> Path:
        return self.data_dir / "conversation"

    @property
    def stand_in_dir(self) -> Path:
        return self.data_dir / "stand-in"

    @property
    def media_dir(self) -> Path:
        """Pictures the Guard made (grabs, renders), served under /media/."""
        return self.data_dir / "media"

    @property
    def uses_stand_in(self) -> bool:
        """The Max link is the stand-in: `demo.*` is answered and max/ goes on sys.path."""
        return self.mode in ("stand-in", "test")

    def put_max_on_path(self) -> None:
        """C3: the Max-side package is importable by the Guard only in stand-in and test modes."""
        if not self.uses_stand_in:
            return
        folder = str(self.max_dir)
        if folder not in sys.path:
            sys.path.append(folder)
