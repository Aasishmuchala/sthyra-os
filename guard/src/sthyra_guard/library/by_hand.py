"""The By Hand drop folder, `<data>/by-hand/` (C6): where a person puts what they downloaded from a By Hand Source.

`files()` lists what is there; `take()` moves one file into the Holding Folder, where its checks run. Only plain files
directly in the folder are offered: no sub-folder, no hidden or half-written file, no link to somewhere else.
"""

from __future__ import annotations

import os
import shutil
import stat
from pathlib import Path, PurePath
from typing import Any, Literal

ByHandKind = Literal["material", "asset", "other"]

# What a dropped file is offered as, by its extension. The person still says material or asset when filing it.
MATERIAL_EXTENSIONS = frozenset({".zip", ".rar", ".7z", ".mat", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".exr", ".hdr", ".tga"})
ASSET_EXTENSIONS = frozenset({".max", ".fbx", ".obj", ".gltf", ".glb", ".usd", ".usda", ".usdc", ".usdz"})
# Files a download leaves while it is still being written.
UNFINISHED_SUFFIXES = (".part", ".crdownload", ".download", ".tmp")


class ByHandError(Exception):
    """The file asked for is not one the drop folder offers."""


def kind_of(file_name: str) -> ByHandKind:
    ext = PurePath(file_name).suffix.lower()
    if ext in ASSET_EXTENSIONS:
        return "asset"
    if ext in MATERIAL_EXTENSIONS:
        return "material"
    return "other"


def plain_name(file_name: object) -> bool:
    """One file name and nothing else: no folder part, nothing hidden, no `..`."""
    if not isinstance(file_name, str) or not file_name or file_name in (".", ".."):
        return False
    if "/" in file_name or "\\" in file_name or "\x00" in file_name or ":" in file_name:
        return False
    return not file_name.startswith(".")


class ByHandFolder:
    def __init__(self, root: Path) -> None:
        self.root = Path(root)

    def _offered(self, entry: os.DirEntry[str]) -> bool:
        if not plain_name(entry.name) or entry.name.lower().endswith(UNFINISHED_SUFFIXES):
            return False
        try:
            info = entry.stat(follow_symlinks=False)
        except OSError:
            return False
        return stat.S_ISREG(info.st_mode)

    def files(self) -> list[dict[str, Any]]:
        """`ByHandFile` rows, by name."""
        if not self.root.is_dir():
            return []
        out = []
        with os.scandir(self.root) as entries:
            for entry in entries:
                if self._offered(entry):
                    out.append({"fileName": entry.name, "sizeBytes": entry.stat(follow_symlinks=False).st_size, "kind": kind_of(entry.name)})
        out.sort(key=lambda f: f["fileName"].lower())
        return out

    def path_of(self, file_name: str) -> Path | None:
        """The file's path when the folder offers it, else None."""
        if not plain_name(file_name):
            return None
        path = self.root / file_name
        try:
            info = path.lstat()
        except OSError:
            return None
        if not stat.S_ISREG(info.st_mode) or file_name.lower().endswith(UNFINISHED_SUFFIXES):
            return None
        return path

    def take(self, file_name: str, dest_dir: Path) -> Path:
        """Moves the file into `dest_dir` (the Holding Folder's) and answers where it is now."""
        source = self.path_of(file_name)
        if source is None:
            raise ByHandError(file_name)
        dest_dir.mkdir(parents=True, exist_ok=True)
        target = dest_dir / file_name
        try:
            os.replace(source, target)
        except OSError:
            # Another drive: copy whole, then remove the dropped file.
            partial = target.with_name(target.name + ".part")
            shutil.copyfile(source, partial)
            os.replace(partial, target)
            source.unlink()
        return target


__all__ = ["ByHandError", "ByHandFolder", "kind_of", "plain_name"]
