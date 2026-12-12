"""The look-alike model that runs on the workstation's GPU."""

from __future__ import annotations

from pathlib import Path


class GpuLookAlike:
    name = "workstation-gpu"
    dims = 0  # [box] ADR-0010: set by the model chosen in Stage 2

    def __init__(self) -> None:
        # [box] ADR-0010: load the Stage 2 model onto the workstation's GPU and prove its matches on the real Library.
        raise RuntimeError("The look-alike model runs on the workstation's GPU.")

    def embed(self, path: Path) -> list[float]:
        raise RuntimeError("The look-alike model runs on the workstation's GPU.")
