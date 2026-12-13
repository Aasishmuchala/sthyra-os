"""The Holding Folder's virus scan: one `VirusScanner` per Guard.

- `DefenderScanner`: Microsoft Defender's command line on the workstation (Windows).
- `UnavailableScanner`: anywhere else (the Mac). The scan cannot run, so its check stays waiting and nothing it guards
  can be filed: the Guard fails closed.
- `SampleScanner`: only for the stand-in files the sample world makes (`catalog_world.py`); no real file is ever
  "scanned" by it.

A scanner never alters or moves the file it scans.
"""

from __future__ import annotations

import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Literal, Protocol

ScanState = Literal["passed", "failed", "waiting"]

SCAN_RUNS_ON_WORKSTATION = "The virus scan runs on the workstation."
NOTHING_FOUND = "Nothing found"


@dataclass(frozen=True)
class ScanOutcome:
    state: ScanState
    detail: str


class VirusScanner(Protocol):
    name: str
    # True when a scan can take long enough that it must not run under the Guard's lock.
    slow: bool

    def scan(self, path: Path) -> ScanOutcome:
        """Scans a file, or every file in a folder."""
        ...


class SampleScanner:
    """The sample world's answer for its own stand-in files: what the sample Guard says."""

    name = "sample"
    slow = False

    def scan(self, path: Path) -> ScanOutcome:
        return ScanOutcome("passed", NOTHING_FOUND)


class UnavailableScanner:
    """No virus scanner on this machine: the check waits, and the file cannot be filed."""

    name = "unavailable"
    slow = False

    def scan(self, path: Path) -> ScanOutcome:
        return ScanOutcome("waiting", SCAN_RUNS_ON_WORKSTATION)


Runner = Callable[[list[str], float], int]

# [box][win] architecture 8 (Sources): confirm on the workstation where MpCmdRun.exe is (it can also sit under
# ProgramData\Microsoft\Windows Defender\Platform\<version>\), and that it exits 0 when nothing is found and 2 when a
# threat is found, and how long a 1 GB download takes.
MPCMDRUN = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Windows Defender" / "MpCmdRun.exe"
DEFENDER_CLEAN = 0  # [box][win] as above: the exit code for "nothing found"
DEFENDER_THREAT = 2  # [box][win] as above: the exit code for "a threat was found"
DEFENDER_TIMEOUT_S = 900.0


def _run(command: list[str], timeout_s: float) -> int:
    # [box][win] architecture 8 (Sources): run Microsoft Defender's scan of one file or folder on the workstation.
    done = subprocess.run(command, capture_output=True, timeout=timeout_s, check=False)  # noqa: S603 - a fixed program
    return done.returncode


class DefenderScanner:
    """`MpCmdRun.exe -Scan -ScanType 3 -File <path>`: a custom scan of one file or folder."""

    name = "defender"
    slow = True

    def __init__(self, program: Path = MPCMDRUN, runner: Runner = _run, timeout_s: float = DEFENDER_TIMEOUT_S) -> None:
        self.program = program
        self.runner = runner
        self.timeout_s = timeout_s

    def command(self, path: Path) -> list[str]:
        return [str(self.program), "-Scan", "-ScanType", "3", "-File", str(path)]

    def scan(self, path: Path) -> ScanOutcome:
        try:
            code = self.runner(self.command(path), self.timeout_s)
        except subprocess.TimeoutExpired:
            return ScanOutcome("waiting", "The virus scan took too long and was stopped. Ask for the checks again.")
        except OSError:
            return ScanOutcome("waiting", "Microsoft Defender could not be started on this workstation.")
        if code == DEFENDER_CLEAN:
            return ScanOutcome("passed", "Microsoft Defender found nothing.")
        if code == DEFENDER_THREAT:
            return ScanOutcome("failed", "Microsoft Defender found a threat. The file can only be discarded.")
        return ScanOutcome("waiting", "Microsoft Defender could not finish the scan.")


def scanner_for(platform: str = sys.platform) -> VirusScanner:
    """The scanner real files get on this machine: Defender on Windows, none anywhere else."""
    if platform == "win32":
        return DefenderScanner()
    return UnavailableScanner()


__all__ = [
    "DefenderScanner",
    "NOTHING_FOUND",
    "SCAN_RUNS_ON_WORKSTATION",
    "SampleScanner",
    "ScanOutcome",
    "UnavailableScanner",
    "VirusScanner",
    "scanner_for",
]
