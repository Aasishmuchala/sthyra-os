"""The Holding Folder (`<data>/holding/<holdingId>/`, C6): where every file from outside waits until it is checked.

Nothing reaches a Library without passing through it (GLOSSARY, ADR-0009). Each Holding item holds one entry: a file,
or a folder of files when a Source gives an asset as several files. Its checks, in the sample's order and words:

- **File type**, by content: the file's first bytes must be what its extension says (a ZIP named .zip, an FBX named
  .fbx). A type the Library does not take, or a file whose contents are not what its name says, fails, and the item
  can only be discarded.
- **Virus scan**, through the Guard's `VirusScanner` (scanners.py). Where no scanner runs, the check waits.
- **Opened with embedded scripts blocked**, for 3ds Max scene files only: a background 3ds Max opens the file with its
  scripts blocked.
- **Asset checks** (assets) or **Maps and resolution** (materials): polygon count, scale, format, proxy and renderer fit
  need 3ds Max; the maps of a material are read here, from the pictures inside it.

Filing (`library.fileIntoLibrary`, `file_into_library`) is refused (`holding-checks-not-passed`) until every check
passed, and (rule HF) until the Licence Note is complete. It copies the entry into the first linked Library folder under
`Incoming/<Source name>/`, writes the Licence Note beside it as `<file>.licence.json` and into the index, and the item
leaves the Holding Folder. That is the only write the Guard makes into a linked folder.
"""

from __future__ import annotations

import os
import re
import secrets
import shutil
import stat
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Iterator

from ..core.text import js_string
from ..storage import safe_name
from .licence import credit_for, folder_name, missing_fields, note_path, write_beside
from .scanners import ScanOutcome, VirusScanner

if TYPE_CHECKING:
    from ..kernel import GuardKernel

Fact = dict[str, Any]
Check = dict[str, Any]

TYPE_CHECK = "File type"
VIRUS_CHECK = "Virus scan"
SCRIPTS_CHECK = "Opened with embedded scripts blocked"
ASSET_CHECK = "Asset checks"
MAPS_CHECK = "Maps and resolution"

NEEDS_MAX = "Needs 3ds Max. It runs when a scene is attached."
NOT_RUN = "Not run: the file type check failed."
NOT_A_SCENE = "Not a scene file"
SCRIPTS_NONE_FOUND = "Opened in a background 3ds Max with embedded scripts blocked. None found."
# [box] architecture 8 (Sources): open a downloaded scene file in a background 3ds Max with its embedded scripts
# blocked, as a background job, and say what it found. Until that is proven on the workstation the check waits.
SCRIPTS_NOT_READY = "Waits for a background 3ds Max to open it with its embedded scripts blocked. That check is not set up yet."
# [box] architecture 8 (asset checks): count polygons, read scale, format, proxy and renderer fit of a downloaded asset
# in a background 3ds Max. Until that is proven on the workstation the check waits.
ASSET_CHECKS_NOT_READY = "Waits for a background 3ds Max to count its polygons and read its scale and materials. That check is not set up yet."
EVERY_CHECK_FIRST = "Every check must pass first."

# What the File type check says of each type the Library takes (the sample's table, with .jpeg, .tiff and .hdr, which
# Open Sources give).
KNOWN_TYPES: dict[str, str] = {
    "zip": "ZIP of texture maps, as expected",
    "rar": "RAR of texture maps, as expected",
    "max": "3ds Max scene",
    "fbx": "FBX scene",
    "obj": "OBJ model",
    "glb": "glTF model",
    "gltf": "glTF model",
    "jpg": "JPEG picture",
    "jpeg": "JPEG picture",
    "png": "PNG picture",
    "exr": "OpenEXR picture",
    "tif": "TIFF picture",
    "tiff": "TIFF picture",
    "hdr": "Radiance HDR picture",
}
_WHAT: dict[str, str] = {
    "zip": "a ZIP archive",
    "rar": "a RAR archive",
    "max": "a 3ds Max scene",
    "fbx": "an FBX scene",
    "obj": "an OBJ model",
    "glb": "a glTF model",
    "gltf": "a glTF model",
    "jpg": "a JPEG picture",
    "jpeg": "a JPEG picture",
    "png": "a PNG picture",
    "exr": "an OpenEXR picture",
    "tif": "a TIFF picture",
    "tiff": "a TIFF picture",
    "hdr": "a Radiance HDR picture",
}
_OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    "zip": (b"PK\x03\x04", b"PK\x05\x06"),
    "rar": (b"Rar!\x1a\x07",),
    "max": (_OLE,),
    "fbx": (b"Kaydara FBX Binary",),
    "glb": (b"glTF",),
    "jpg": (b"\xff\xd8\xff",),
    "jpeg": (b"\xff\xd8\xff",),
    "png": (b"\x89PNG\r\n\x1a\n",),
    "exr": (b"v/1\x01",),
    "tif": (b"II*\x00", b"MM\x00*"),
    "tiff": (b"II*\x00", b"MM\x00*"),
    "hdr": (b"#?RADIANCE", b"#?RGBE"),
}
_TEXT_HEAD = 64 * 1024
PICTURE_TYPES = frozenset({"jpg", "jpeg", "png", "exr", "tif", "tiff", "hdr", "tga", "bmp", "webp"})
SCENE_TYPES = frozenset({"max", "fbx", "obj", "glb", "gltf", "usd", "usda", "usdc", "usdz"})
# Inside a folder a Source gives, a glTF model's buffers sit beside it.
_BESIDE_A_MODEL = frozenset({"bin"})
MAX_ENTRIES_READ = 500


def extension_of(file_name: str) -> str:
    """The sample's `extensionOf`: what follows the last dot, lower case; nothing when there is no dot."""
    return file_name.split(".")[-1].lower() if "." in file_name else ""


def is_max_scene(file_name: str) -> bool:
    return extension_of(file_name) == "max"


def kind_check(kind: str) -> str:
    return ASSET_CHECK if kind == "asset" else MAPS_CHECK


def starting_checks(file_name: str, kind: str) -> list[Check]:
    """The checks a new Holding item starts with: the file type running, the rest waiting."""
    return [
        {"name": TYPE_CHECK, "state": "running", "detail": None},
        {"name": VIRUS_CHECK, "state": "waiting", "detail": None},
        {"name": SCRIPTS_CHECK, "state": "waiting", "detail": None}
        if is_max_scene(file_name)
        else {"name": SCRIPTS_CHECK, "state": "not-needed", "detail": NOT_A_SCENE},
        {"name": kind_check(kind), "state": "waiting", "detail": None},
    ]


def overall(checks: list[Check]) -> str:
    if any(c["state"] == "failed" for c in checks):
        return "failed"
    if all(c["state"] in ("passed", "not-needed") for c in checks):
        return "passed"
    return "checking"


def every_check_passed(checks: list[Check]) -> bool:
    return all(c["state"] in ("passed", "not-needed") for c in checks)


# ---------------------------------------------------------------- File type, by content
@dataclass(frozen=True)
class TypeFinding:
    ok: bool
    detail: str


def _not_taken(ext: str) -> str:
    return f"A .{ext or 'unknown'} file is not a material or an asset. The Library does not take it; it can only be discarded."


def _not_what_it_says(ext: str) -> str:
    return f"This file is named .{ext} but its contents are not {_WHAT[ext]}. The Library does not take it; it can only be discarded."


def _head(path: Path, size: int) -> bytes:
    with path.open("rb") as handle:
        return handle.read(size)


def content_matches(path: Path, ext: str) -> bool:
    """Whether the file's contents are what its extension says."""
    try:
        if ext in ("obj", "gltf"):
            head = _head(path, _TEXT_HEAD)
            if b"\x00" in head:
                return False
            if ext == "gltf":
                return head.removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"{")
            return True
        head = _head(path, 64)
        if ext == "fbx" and head.removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"; FBX"):
            return True
        if not head.startswith(_SIGNATURES.get(ext, (b"\x00\x00not-a-signature",))):
            return False
        if ext == "zip":
            with zipfile.ZipFile(path) as archive:
                archive.infolist()
        return True
    except (OSError, zipfile.BadZipFile, ValueError):
        return False


def _files_in(folder: Path) -> Iterator[Path]:
    for here, dirs, files in os.walk(folder, followlinks=False):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for name in sorted(files):
            if not name.startswith("."):
                yield Path(here) / name


def type_of(entry: Path, file_name: str) -> TypeFinding:
    """The File type check of one entry: a file, or every file of a folder."""
    if entry.is_dir() and not entry.is_symlink():
        files = list(_files_in(entry))
        if not files:
            return TypeFinding(False, "The download holds no file. The Library does not take it; it can only be discarded.")
        exts = [extension_of(f.name) for f in files]
        has_model = any(e in ("gltf", "glb", "fbx", "obj", "max") for e in exts)
        for path, ext in zip(files, exts):
            relative = path.relative_to(entry).as_posix()
            if ext in _BESIDE_A_MODEL and has_model:
                continue
            if ext not in KNOWN_TYPES:
                return TypeFinding(False, f"{relative}: {_not_taken(ext)}")
            if not content_matches(path, ext):
                return TypeFinding(False, f"{relative}: {_not_what_it_says(ext)}")
        if has_model:
            return TypeFinding(True, f"A model with {len(files) - 1} {'file' if len(files) == 2 else 'files'} beside it, as expected")
        return TypeFinding(True, f"{len(files)} texture {'map' if len(files) == 1 else 'maps'}, as expected")
    ext = extension_of(file_name)
    if ext not in KNOWN_TYPES:
        return TypeFinding(False, _not_taken(ext))
    if not entry.is_file() or entry.is_symlink() or not content_matches(entry, ext):
        return TypeFinding(False, _not_what_it_says(ext))
    return TypeFinding(True, KNOWN_TYPES[ext])


# ---------------------------------------------------------------- Maps and resolution, read from the pictures
_MAP_ORDER = ("Colour", "Roughness", "Normal", "Displacement", "Ambient occlusion", "Metalness", "Opacity", "Specular", "Gloss")
_MAP_WORDS: dict[str, tuple[str, ...]] = {
    "diff": ("Colour",), "diffuse": ("Colour",), "albedo": ("Colour",), "basecolor": ("Colour",),
    "basecolour": ("Colour",), "color": ("Colour",), "colour": ("Colour",), "col": ("Colour",),
    "rough": ("Roughness",), "roughness": ("Roughness",),
    "nor": ("Normal",), "normal": ("Normal",), "normalgl": ("Normal",), "normaldx": ("Normal",), "nrm": ("Normal",),
    "disp": ("Displacement",), "displacement": ("Displacement",), "height": ("Displacement",),
    "ao": ("Ambient occlusion",), "ambientocclusion": ("Ambient occlusion",), "occlusion": ("Ambient occlusion",),
    "metal": ("Metalness",), "metalness": ("Metalness",), "metallic": ("Metalness",),
    "opacity": ("Opacity",), "alpha": ("Opacity",),
    "spec": ("Specular",), "specular": ("Specular",),
    "gloss": ("Gloss",), "glossiness": ("Gloss",),
    "arm": ("Ambient occlusion", "Roughness", "Metalness"),
}
_CORE_MAPS = ("Colour", "Roughness", "Normal")
_WORD = re.compile(r"[a-z0-9]+")


def map_names(file_name: str) -> list[str]:
    """Which maps a picture's name says it is (`travertine_slab_nor_gl_1k.png` is a normal map)."""
    stem = file_name.rsplit("/", 1)[-1].rsplit(".", 1)[0].lower()
    words = _WORD.findall(stem.replace("-", "_"))
    found: list[str] = []
    for word in words:
        for name in _MAP_WORDS.get(word, ()):
            if name not in found:
                found.append(name)
    return found


def _picture_size(open_file: Any) -> tuple[int, int] | None:
    from PIL import Image

    try:
        with Image.open(open_file) as image:
            return image.size
    except Exception:  # noqa: BLE001 - a picture Pillow cannot read just has no size here
        return None


def _pictures(entry: Path) -> list[tuple[str, tuple[int, int] | None]]:
    """(name, size) of every picture in an entry: a picture file, a folder of them, or a ZIP of them."""
    out: list[tuple[str, tuple[int, int] | None]] = []
    if entry.is_dir():
        for path in list(_files_in(entry))[:MAX_ENTRIES_READ]:
            if extension_of(path.name) in PICTURE_TYPES:
                out.append((path.name, _picture_size(path)))
        return out
    ext = extension_of(entry.name)
    if ext in PICTURE_TYPES:
        return [(entry.name, _picture_size(entry))]
    if ext == "zip":
        try:
            with zipfile.ZipFile(entry) as archive:
                for info in archive.infolist()[:MAX_ENTRIES_READ]:
                    if info.is_dir() or extension_of(info.filename) not in PICTURE_TYPES:
                        continue
                    try:
                        with archive.open(info) as member:
                            size = _picture_size(member)
                    except (OSError, zipfile.BadZipFile, RuntimeError, NotImplementedError):
                        size = None
                    out.append((info.filename, size))
        except (OSError, zipfile.BadZipFile):
            return []
    return out


def _resolution_label(width: int, height: int) -> str:
    return f"{width} × {height}"


def _k_label(side: int) -> str:
    for label, at_least in (("8K", 8192), ("4K", 4096), ("2K", 2048), ("1K", 1024)):
        if side >= at_least:
            return label
    return f"{side} px"


def inspect_maps(entry: Path) -> list[Fact]:
    """What the Maps and resolution check finds in a material: which maps, the largest map, and what is worth knowing."""
    pictures = _pictures(entry)
    names: list[str] = []
    for picture, _ in pictures:
        for name in map_names(picture):
            if name not in names:
                names.append(name)
    names.sort(key=_MAP_ORDER.index)
    sizes = [size for _, size in pictures if size]
    facts: list[Fact] = []
    if names:
        listed = ", ".join([names[0], *(n.lower() for n in names[1:])])
        facts.append({"label": "Maps", "value": listed, "flag": "ok"})
    else:
        facts.append({"label": "Maps", "value": "None named", "flag": None})
    if sizes:
        width, height = max(sizes, key=lambda s: s[0] * s[1])
        facts.append({"label": "Resolution", "value": _resolution_label(width, height), "flag": "ok"})
    warnings: list[str] = []
    if not pictures:
        warnings.append("No texture maps were found inside")
    else:
        missing = [n.lower() for n in _CORE_MAPS if n not in names]
        if missing:
            warnings.append("No " + " or ".join(missing) + (" map" if len(missing) == 1 else " maps"))
        if sizes:
            side = max(max(s) for s in sizes)
            if side < 2048:
                warnings.append(f"The largest map is {_k_label(side)}")
    facts.extend({"label": "Worth knowing", "value": w, "flag": "warning"} for w in warnings)
    return facts


# ---------------------------------------------------------------- deciding the checks
@dataclass
class FileFindings:
    """What reading the entry found: the file type, the scan and (for a real material) its maps."""

    type: TypeFinding
    scan: ScanOutcome | None = None
    facts: list[Fact] | None = None


def read_entry(entry: Path, file_name: str, kind: str, scanner: VirusScanner, *, inspect: bool) -> FileFindings:
    """The slow part of the checks: reading the file and scanning it. Touches no Guard state."""
    found = FileFindings(type_of(entry, file_name))
    if not found.type.ok:
        return found
    found.scan = scanner.scan(entry)
    if inspect and kind != "asset":
        found.facts = inspect_maps(entry)
    return found


def decide(
    checks: list[Check],
    findings: FileFindings,
    facts: list[Fact],
    *,
    file_name: str,
    connected: bool,
    stand_in: bool,
) -> list[Check]:
    """The sample's `settle` for one item: every check that can be decided now. A scene file's checks wait for 3ds Max.

    `stand_in` items are the sample world's own files: their asset facts are the world's, and 3ds Max "opens" them
    when a scene is attached, as in the sample. Real files get only what this Guard can really do.
    """
    worth = [f for f in facts if f.get("flag") == "warning"]
    out: list[Check] = []
    for check in checks:
        if check["state"] == "not-needed":
            out.append(check)
            continue
        if not findings.type.ok:
            if check["name"] == TYPE_CHECK:
                out.append({**check, "state": "failed", "detail": findings.type.detail})
            else:
                out.append({**check, "state": "waiting", "detail": NOT_RUN})
            continue
        name = check["name"]
        if name == TYPE_CHECK:
            out.append({**check, "state": "passed", "detail": findings.type.detail})
        elif name == VIRUS_CHECK:
            scan = findings.scan
            out.append({**check, "state": scan.state, "detail": scan.detail} if scan else check)
        elif name == SCRIPTS_CHECK:
            if not connected:
                out.append({**check, "state": "waiting", "detail": NEEDS_MAX})
            elif stand_in:
                out.append({**check, "state": "passed", "detail": SCRIPTS_NONE_FOUND})
            else:
                out.append({**check, "state": "waiting", "detail": SCRIPTS_NOT_READY})
        elif name == ASSET_CHECK:
            if is_max_scene(file_name) and not connected:
                out.append({**check, "state": "waiting", "detail": NEEDS_MAX})
            elif stand_in:
                detail = f"Done. {len(worth)} worth knowing; see the facts." if worth else "Done. Nothing worth knowing."
                out.append({**check, "state": "passed", "detail": detail})
            else:
                out.append({**check, "state": "waiting", "detail": ASSET_CHECKS_NOT_READY})
        elif name == MAPS_CHECK:
            detail = f"Done. {worth[0]['value']}." if worth else "Done. Every map is present."
            out.append({**check, "state": "passed", "detail": detail})
        else:
            out.append(check)
    return out


# ---------------------------------------------------------------- the folder on disk
class HoldingFolder:
    """`<data>/holding/`: one folder per Holding item, holding its entry. Incoming files are staged beside them."""

    STAGING_PREFIX = ".incoming-"

    def __init__(self, root: Path) -> None:
        self.root = Path(root)

    def folder(self, holding_id: str) -> Path:
        return self.root / safe_name(holding_id)

    def entry(self, holding_id: str, entry_name: str) -> Path:
        return self.folder(holding_id) / entry_name

    def staging(self) -> Path:
        """A new, empty folder for one incoming download, not yet a Holding item."""
        path = self.root / f"{self.STAGING_PREFIX}{secrets.token_hex(8)}"
        path.mkdir(parents=True)
        return path

    def place(self, holding_id: str, staged: Path) -> Path:
        """Moves a staged entry into the item's own folder and answers where it is now."""
        folder = self.folder(holding_id)
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / staged.name
        os.replace(staged, target)
        return target

    def drop_staging(self, staging: Path) -> None:
        if staging.name.startswith(self.STAGING_PREFIX) and staging.parent == self.root:
            shutil.rmtree(staging, ignore_errors=True)

    def remove(self, holding_id: str) -> None:
        shutil.rmtree(self.folder(holding_id), ignore_errors=True)

    def prune(self, keep: set[str]) -> None:
        """Removes the folder of every item no longer in the Holding Folder (discarded or filed), and old staging."""
        if not self.root.is_dir():
            return
        for child in self.root.iterdir():
            if child.name.startswith("."):
                continue
            if child.name not in keep and child.is_dir() and not child.is_symlink():
                shutil.rmtree(child, ignore_errors=True)

    def entries(self, holding_id: str) -> list[Path]:
        folder = self.folder(holding_id)
        if not folder.is_dir():
            return []
        return sorted(p for p in folder.iterdir() if not p.name.startswith("."))


def size_of(entry: Path) -> int:
    if entry.is_dir():
        return sum(p.stat().st_size for p in _files_in(entry))
    return entry.stat().st_size


# ---------------------------------------------------------------- filing (library.fileIntoLibrary)
def _holding_or_fail(k: GuardKernel, holding_id: Any) -> dict[str, Any]:
    item = next((h for h in k.state["holding"] if h["id"] == holding_id), None)
    if item is None:
        k.fail("not-found", f"There is no Holding Folder item {js_string(holding_id)}.")
    return item  # type: ignore[return-value]


def ready_to_file(k: GuardKernel, holding_id: Any) -> dict[str, Any]:
    """The Holding item, when every check passed and its Licence Note is complete (rule HF); else the refusal."""
    item = _holding_or_fail(k, holding_id)
    if not every_check_passed(item["checks"]):
        k.fail("holding-checks-not-passed", EVERY_CHECK_FIRST)
    # Rule HF: nothing reaches the Library without a complete Licence Note.
    missing = missing_fields(item.get("licenceNote"))
    if missing:
        k.fail(
            "licence-note-incomplete",
            f"{item['fileName']} needs a complete Licence Note first: write its {', '.join(missing)}.",
            {"missing": missing},
        )
    return item


def free_name(folder: Path, name: str) -> Path:
    """`name` in `folder`, or `name (2)`, `name (3)`… when a file, a folder or a Licence Note already has it."""
    stem, dot, ext = name.rpartition(".") if "." in name.strip(".") else (name, "", "")
    candidate = folder / name
    number = 2
    while candidate.exists() or note_path(candidate).exists():
        candidate = folder / (f"{stem} ({number}).{ext}" if dot else f"{name} ({number})")
        number += 1
    return candidate


def stage_copy(entry: Path, dest_dir: Path) -> Path:
    """A whole copy of the entry in `dest_dir` under a hidden name, renamed into place by the caller."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    partial = dest_dir / f".{entry.name}.{secrets.token_hex(6)}.part"
    if entry.is_dir():
        shutil.copytree(entry, partial, symlinks=False)
    else:
        shutil.copyfile(entry, partial)
    return partial


def _remove(path: Path) -> None:
    try:
        info = path.lstat()
    except OSError:
        return
    if stat.S_ISDIR(info.st_mode):
        shutil.rmtree(path, ignore_errors=True)
    else:
        path.unlink(missing_ok=True)


def file_into_library(k: GuardKernel, holding_id: Any) -> dict[str, Any]:
    """`library.fileIntoLibrary`: a checked Holding item with a complete Licence Note becomes a Library item."""
    from .catalog_world import FILED, area_state, catalog_for

    item = ready_to_file(k, holding_id)
    catalog = catalog_for(k)
    folder, root = catalog.filing_folder(k)
    entry = catalog.holding_entry(k, item)
    if entry is None:
        k.fail("invalid-state", f"{item['fileName']} is no longer in the Holding Folder. Discard it and fetch it again.")
    dest_dir = root / "Incoming" / folder_name(js_string(item.get("sourceName") or "Unknown Source"))
    if catalog.slow:
        with k.unlocked():
            partial = stage_copy(entry, dest_dir)  # type: ignore[arg-type]
    else:
        partial = stage_copy(entry, dest_dir)  # type: ignore[arg-type]
    try:
        # P2: while the file was copied the item may have been discarded, filed or its note changed.
        item = ready_to_file(k, holding_id)
        target = free_name(dest_dir, entry.name)  # type: ignore[union-attr]
        os.replace(partial, target)
    except BaseException:
        _remove(partial)
        raise
    area = area_state(k)
    made = area["made"].get(item["id"]) or {}
    note = dict(item["licenceNote"])
    write_beside(
        target,
        note,
        {
            "sourceId": item.get("sourceId"),
            "origin": item.get("origin"),
            "sourceUrl": made.get("sourceUrl"),
            "author": made.get("author"),
            "credit": credit_for(item.get("sourceId")) if made.get("sourceUrl") else None,
            "filedAt": k.now(),
            "filedBy": k.person()["name"],
        },
    )
    catalog.filed(k, folder, target, note)
    result = catalog.filed_as(item, made) or {
        "name": made.get("title") or item["fileName"],
        "category": "Material" if item["kind"] == "material" else "Asset",
        "swatch": None,
        "tags": [],
        "detail": item["fileName"],
        "licence": note["licence"],
    }
    library_item = {
        "id": k.store.next_id("other", "lib"),
        "kind": item["kind"],
        "name": result["name"],
        "category": result["category"],
        "tags": list(result["tags"]),
        "media": made.get("media"),
        "swatch": result["swatch"],
        "licenceNote": note,
        "sourceId": item.get("sourceId"),
        "addedAt": k.now(),
        "usedIn": [],
        "generated": False,
        "detail": result["detail"],
    }
    k.state["library"].append(library_item)
    k.state["holding"] = [h for h in k.state["holding"] if h["id"] != item["id"]]
    area.setdefault(FILED, {})[library_item["id"]] = {
        "path": str(target),
        "shown": catalog.shown_path(k, folder, target),
        "folderId": folder.get("id"),
        "holdingId": item["id"],
    }
    area["made"].pop(item["id"], None)
    area["facts"].pop(item["id"], None)
    catalog.holding(k).remove(item["id"])
    k.store.emit(["library"])
    return library_item


__all__ = [
    "ASSET_CHECK",
    "FileFindings",
    "HoldingFolder",
    "KNOWN_TYPES",
    "MAPS_CHECK",
    "NEEDS_MAX",
    "SCRIPTS_CHECK",
    "TYPE_CHECK",
    "TypeFinding",
    "VIRUS_CHECK",
    "decide",
    "every_check_passed",
    "extension_of",
    "file_into_library",
    "inspect_maps",
    "is_max_scene",
    "kind_check",
    "map_names",
    "overall",
    "read_entry",
    "ready_to_file",
    "size_of",
    "starting_checks",
    "type_of",
]
