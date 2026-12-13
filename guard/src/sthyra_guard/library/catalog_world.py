"""The Library catalog the Library areas read and write, behind one protocol (`LibraryCatalog`), in two forms:

- `WorldCatalog`, in stand-in and test modes: the sample world's Library. Its Sources' results, its By Hand downloads
  and its linked folders are the world's (the `librarySources` area data), its items' maps and facts and the matches
  for a picture of one's own are the sample's tables below. What the world "downloads" arrives as a small stand-in
  file with the right first bytes for its type, so the Holding Folder's checks and filing run on real files; a linked
  folder of the world files into `<data>/stand-in/library/<folder id>/`.
- `WorkstationCatalog`, in carrier mode: the studio's real Library. Open Sources through the two Connectors (T13),
  the By Hand drop folder on disk, linked folders and items through the Library index (T12's `IndexCatalog`).

The area's own data (`k.area("librarySources")`) is the same in both: the Guard's Source table (`extras`), the last
results (`results`, so `download` finds a result by the Guard's id only, P1), the facts each item's checks found, the
items made here (`made`) and where each filed item went (`filed`).
"""

from __future__ import annotations

import io
import json
import os
import re
import urllib.parse
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

from ..clock import iso_from_ms
from ..core.rules import connector_unavailable_reason, connector_usable
from ..core.text import js_string, js_trim
from ..storage import safe_name
from .by_hand import ByHandFolder
from .holding import HoldingFolder, SCENE_TYPES, extension_of, size_of
from .licence import licence_text, note_beside, with_credit
from .scanners import VirusScanner, scanner_for

if TYPE_CHECKING:
    from ..config import GuardConfig
    from ..connectors.http import HttpTransport
    from ..kernel import GuardKernel
    from .index.catalog import IndexCatalog

AREA = "librarySources"
CATALOG = "library.catalog"
FILED = "filed"
# The Electron app shows a file the Guard serves under `/media/<path>` by this address (app/electron/mediaProtocol.ts).
MEDIA_PREFIX = "sthyra-media://guard/"
RESULTS_KEPT = 500
# How many of the Library index's items one search answers.
INDEX_ITEMS_SHOWN = 200
THUMBNAILS_PER_SEARCH = 24
MB = 1024 * 1024

Fact = dict[str, Any]


@dataclass
class Incoming:
    """A file (or a folder of files) that has just arrived, staged beside the Holding Folder, not yet an item."""

    entry: Path
    file_name: str
    size_bytes: int
    kind: str
    # The world's facts for its stand-in files; None when the checks read the file itself.
    facts: list[Fact] | None
    # True for the sample world's own stand-in files.
    stand_in: bool
    licence: str
    title: str | None = None
    source_url: str | None = None
    author: str | None = None
    media: dict[str, str] | None = None


class LibraryCatalog(Protocol):
    world: bool
    # True when its work (downloads, copies, scans of folders) must run with the Guard's lock let go.
    slow: bool

    def holding(self, k: GuardKernel) -> HoldingFolder: ...
    def scanner(self, k: GuardKernel) -> VirusScanner: ...
    # Sources
    def search(self, k: GuardKernel, connector: dict[str, Any], words: list[str]) -> list[dict[str, Any]]: ...
    def fetch(self, k: GuardKernel, connector: dict[str, Any], result: dict[str, Any], staging: Path) -> Incoming: ...
    def fetch_link(self, k: GuardKernel, connector: dict[str, Any], address: str, names: list[str], staging: Path) -> Incoming: ...
    # By Hand
    def by_hand_files(self, k: GuardKernel) -> list[dict[str, Any]]: ...
    def take_by_hand(self, k: GuardKernel, file: dict[str, Any], staging: Path) -> Incoming: ...
    # Linked folders
    def folders(self, k: GuardKernel) -> list[dict[str, Any]]: ...
    def link(self, k: GuardKernel, path: str) -> dict[str, Any]: ...
    def unlink(self, k: GuardKernel, folder_id: str) -> bool: ...
    # Filing
    def filing_folder(self, k: GuardKernel) -> tuple[dict[str, Any], Path]: ...
    def holding_entry(self, k: GuardKernel, item: dict[str, Any]) -> Path | None: ...
    def filed(self, k: GuardKernel, folder: dict[str, Any], target: Path, note: dict[str, Any]) -> None: ...
    def shown_path(self, k: GuardKernel, folder: dict[str, Any], target: Path) -> str: ...
    def filed_as(self, item: dict[str, Any], made: dict[str, Any]) -> dict[str, Any] | None: ...
    # Items
    def item_extra(self, k: GuardKernel, item: dict[str, Any]) -> dict[str, Any] | None: ...
    def find_item(self, k: GuardKernel, item_id: str) -> dict[str, Any] | None: ...
    def search_items(self, k: GuardKernel, text: str | None) -> list[dict[str, Any]]: ...
    def write_note(self, k: GuardKernel, item: dict[str, Any], note: dict[str, Any]) -> None: ...
    def own_picture_matches(self, k: GuardKernel, file_name: str) -> list[tuple[dict[str, Any], float]]: ...
    def asset_file(self, k: GuardKernel, item: dict[str, Any]) -> Path | None: ...


# ---------------------------------------------------------------- the area's data, the catalog of a Guard
def source_table() -> dict[str, dict[str, Any]]:
    """The Guard's own table of Sources (data/librarySources.ts `seedSourceExtras`): route, licence, account, why the
    class, the hosts a pasted address is matched against (ADR-0009) and how it fetches. When the terms were read is
    recorded by a person; a Guard that starts without the sample world has no date for it."""
    return {
        "polyhaven": {
            "route": "Poly Haven's published route for programs: search and download, no sign-in",
            "licence": "CC0, free for any use",
            "account": None,
            "termsReadAt": None,
            "whyThisClass": "Every asset is CC0, and Poly Haven publishes a route for programs to search and download. Nothing needs an account.",
            "hosts": ["polyhaven.com"],
            "fetches": "by-itself",
        },
        "ambientcg": {
            "route": "ambientCG's published route for programs: search and download, no sign-in",
            "licence": "CC0, free for any use",
            "account": None,
            "termsReadAt": None,
            "whyThisClass": "Every material is CC0, and ambientCG publishes a route for programs to search and download. Nothing needs an account.",
            "hosts": ["ambientcg.com"],
            "fetches": "by-itself",
        },
        "sketchfab": {
            "route": "Sketchfab's official download route, on the studio's account",
            "licence": "Set by each artist, most often CC BY 4.0. The licence travels with each model.",
            "account": "Studio account",
            "termsReadAt": None,
            "whyThisClass": "Its terms allow the official route on the studio's own account, with a person choosing each model. A program may not fetch in bulk.",
            "hosts": ["sketchfab.com"],
            "fetches": "one-at-a-time",
        },
        "poliigon": {
            "route": "None for programs. Its terms name only its own pages and its own app.",
            "licence": "Poliigon standard licence",
            "account": "Studio account",
            "termsReadAt": None,
            "whyThisClass": "Its terms do not say a program may download on the studio's account. The question is asked in writing; until the answer comes, a person downloads.",
            "hosts": ["poliigon.com"],
            "fetches": "by-a-person",
        },
        "cosmos": {
            "route": "None for programs outside its own browser inside 3ds Max.",
            "licence": "Chaos Cosmos licence",
            "account": "Studio account",
            "termsReadAt": None,
            "whyThisClass": "Its terms cover its own browser inside 3ds Max only. The question is asked in writing; until the answer comes, a person downloads.",
            "hosts": ["cosmos.chaos.com"],
            "fetches": "by-a-person",
        },
    }


def area_state(k: GuardKernel) -> dict[str, Any]:
    """The `librarySources` area's data: the sample world's when it has it, else the Guard's own Source table."""
    return k.area(AREA, lambda: {"extras": source_table(), "results": [], "byHand": [], "folders": [], "facts": {}, "made": {}})


def filed_records(k: GuardKernel) -> dict[str, Any]:
    """Where each item the Guard filed went, by Library item id. Kept in the area once something is filed."""
    return area_state(k).get(FILED) or {}


def catalog_for(k: GuardKernel) -> LibraryCatalog:
    """The Guard's catalog: the world's in stand-in and test modes, the workstation's in carrier mode."""
    found = k.runtime.get(CATALOG)
    if found is None:
        found = WorldCatalog(k.config) if k.config.uses_stand_in else WorkstationCatalog(k.config, clock=_KernelClock(k))
        k.runtime[CATALOG] = found
    return found


def install_catalog(k: GuardKernel, catalog: LibraryCatalog) -> LibraryCatalog:
    """For tests and for T26's wiring: this Guard reads and writes the Library through `catalog`."""
    k.runtime[CATALOG] = catalog
    return catalog


class _KernelClock:
    def __init__(self, k: GuardKernel) -> None:
        self._k = k

    def now_ms(self) -> int:
        return self._k.now_ms()

    def describe(self) -> dict[str, object]:
        return self._k.describe_clock()


# ---------------------------------------------------------------- shared helpers
def squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def file_safe(name: str) -> str:
    """"Olive tree, mature" becomes "Olive_tree_mature"."""
    return re.sub(r"^_+|_+$", "", re.sub(r"[^A-Za-z0-9]+", "_", name))


def _joined(parts: list[Any]) -> str:
    """`[…].join(' ')`: null and undefined become nothing."""
    return " ".join("" if part is None else js_string(part) for part in parts)


def storage_of(path: str) -> str:
    """Where a linked folder lives, read from its path (the sample's `storageOf`)."""
    if path.startswith("\\\\") or path.startswith("//"):
        return "nas"
    match = re.match(r"([a-z]):", path, re.IGNORECASE)
    drive = match.group(1).upper() if match else None
    return "external-drive" if drive and drive >= "E" else "workstation"


def label_of(path: str) -> str:
    parts = [p for p in re.split(r"[\\/]", path) if p]
    return parts[-1] if parts else path


def known_result(results: list[dict[str, Any]], source_id: str, names: list[str]) -> dict[str, Any] | None:
    """The result a pasted address names (the sample's match: by name, or the start of the file's name)."""
    squashed = [squash(n) for n in names]
    for r in results:
        if r.get("sourceId") != source_id:
            continue
        stem = squash(re.sub(r"\.[^.]+\Z", "", r.get("fileName") or ""))
        if any(squash(r["name"]) == n or (r.get("fileName") and stem.startswith(n)) for n in squashed):
            return r
    return None


def _main_scene_file(path: Path) -> Path | None:
    """A filed asset's file to merge: the entry itself, or the first scene file in its folder."""
    if path.is_file():
        return path
    if path.is_dir():
        for ext in ("max", "fbx", "gltf", "glb", "obj", "usd", "usdz", "usda", "usdc"):
            found = sorted(path.rglob(f"*.{ext}"))
            if found:
                return found[0]
    return None


# ---------------------------------------------------------------- stand-in files of the sample world
def stand_in_bytes(file_name: str) -> bytes:
    """A small file with the first bytes its type has, standing in for a download of the sample world."""
    ext = extension_of(file_name)
    note = f"A file of the sample world, standing in for {file_name}.\n".encode()
    if ext == "zip":
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("stand-in.txt", note)
        return buffer.getvalue()
    if ext == "rar":
        return b"Rar!\x1a\x07\x00" + bytes(25)
    if ext == "max":
        return b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + bytes(504)
    if ext == "fbx":
        return b"Kaydara FBX Binary  \x00\x1a\x00" + (7400).to_bytes(4, "little") + bytes(32)
    if ext == "glb":
        return b"glTF" + (2).to_bytes(4, "little") + (12).to_bytes(4, "little")
    if ext == "gltf":
        return b'{"asset": {"version": "2.0"}}\n'
    if ext == "obj":
        return b"# " + note + b"o stand_in\nv 0 0 0\n"
    if ext in ("jpg", "jpeg", "png", "tif", "tiff"):
        from PIL import Image

        buffer = io.BytesIO()
        Image.new("RGB", (8, 8), (128, 128, 128)).save(buffer, {"jpg": "JPEG", "jpeg": "JPEG", "png": "PNG"}.get(ext, "TIFF"))
        return buffer.getvalue()
    if ext == "exr":
        return b"v/1\x01" + bytes(28)
    if ext == "hdr":
        return b"#?RADIANCE\n" + note
    if ext == "exe":
        return b"MZ" + bytes(62)
    return note


def write_stand_in(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(stand_in_bytes(path.name))
    return path


# ---------------------------------------------------------------- the sample's tables (data/libraryItems.ts, data/library.ts)
_MATERIALS = "L:\\Library\\Materials"
_ASSETS = "L:\\Library\\Assets"


def _map(name: str, resolution: str, present: bool = True) -> dict[str, Any]:
    return {"name": name, "resolution": resolution, "present": present}


def _absent(name: str) -> dict[str, Any]:
    return {"name": name, "resolution": "", "present": False}


def _fact(label: str, value: str, flag: str | None = "ok") -> dict[str, Any]:
    return {"label": label, "value": value, "flag": flag}


def _full(resolution: str) -> list[dict[str, Any]]:
    return [_map("Colour", resolution), _map("Roughness", resolution), _map("Normal", resolution), _map("Height", resolution)]


# What the Library knows about each sample item beyond its card, keyed by Library item id.
ITEM_EXTRAS: dict[str, dict[str, Any]] = {
    "lib-m01": {"folderPath": f"{_MATERIALS}\\Stone\\Travertine_Honed", "maps": _full("4K")},
    "lib-m02": {"folderPath": f"{_MATERIALS}\\Ceramic\\Terracotta_Ribbed_Red", "maps": [_map("Colour", "2K"), _absent("Roughness"), _map("Normal", "2K"), _absent("Height")]},
    "lib-m03": {"folderPath": f"{_MATERIALS}\\Ceramic\\Terracotta_Ribbed_Dark", "maps": [_map("Colour", "1K"), _absent("Roughness"), _map("Normal", "1K"), _absent("Height")]},
    "lib-m04": {"folderPath": f"{_MATERIALS}\\Concrete\\Concrete_Board_Formed", "maps": _full("4K")},
    "lib-m05": {"folderPath": f"{_MATERIALS}\\Concrete\\Concrete_Smooth_Grey", "maps": _full("4K")},
    "lib-m06": {"folderPath": f"{_MATERIALS}\\Metal\\Bronze_Anodised_Dark", "maps": [*_full("4K"), _map("Metalness", "4K")]},
    "lib-m07": {"folderPath": f"{_MATERIALS}\\Metal\\Bronze_Anodised_Light", "maps": [*_full("4K"), _map("Metalness", "4K")]},
    "lib-m08": {"folderPath": f"{_MATERIALS}\\Timber\\Oak_Slat_Natural", "maps": _full("4K")},
    "lib-m09": {"folderPath": f"{_MATERIALS}\\Timber\\Timber_Dark_Stain", "maps": [_map("Colour", "1K"), _absent("Roughness"), _absent("Normal"), _absent("Height")]},
    "lib-m10": {"folderPath": f"{_MATERIALS}\\Timber\\Teak_Oiled", "maps": _full("2K")},
    "lib-m11": {"folderPath": f"{_MATERIALS}\\Timber\\Cedar_Shingle_Weathered", "maps": [_map("Colour", "2K"), _map("Roughness", "2K"), _absent("Normal"), _map("Height", "2K")]},
    "lib-m12": {"folderPath": f"{_MATERIALS}\\Stone\\Limestone_Sawn", "maps": _full("4K")},
    "lib-m13": {"folderPath": f"{_MATERIALS}\\Plaster\\Lime_Render_White", "maps": _full("4K")},
    "lib-m14": {"folderPath": f"{_MATERIALS}\\Masonry\\Brick_Clinker_Grey", "maps": [_map("Colour", "1K"), _map("Roughness", "1K"), _absent("Normal"), _absent("Height")]},
    "lib-m15": {"folderPath": f"{_MATERIALS}\\Glass\\Glass_Low_Iron", "maps": [_map("Colour", "2K"), _map("Roughness", "2K"), _absent("Normal"), _absent("Height")]},
    "lib-a01": {
        "folderPath": f"{_ASSETS}\\Planting\\Olive_Tree_Mature",
        "proxy": True,
        "facts": [
            _fact("Polygons", "2.4 million, 18,000 as a proxy"),
            _fact("Largest texture", "4K"),
            _fact("Scale", "Real-world, 4.2 m tall"),
            _fact("Format", "3ds Max 2025 scene"),
            _fact("Proxy", "V-Ray proxy, three variations"),
            _fact("Renderer fit", "V-Ray 7 materials"),
        ],
    },
    "lib-a02": {
        "folderPath": f"{_ASSETS}\\Furniture\\Lounge_Chair_Teak",
        "facts": [
            _fact("Polygons", "186,000"),
            _fact("Largest texture", "2K"),
            _fact("Scale", "Real-world, 780 mm seat height"),
            _fact("Format", "FBX, converted to a 3ds Max scene"),
            _fact("Proxy", "None", None),
            _fact("Renderer fit", "V-Ray 7 materials"),
        ],
    },
    "lib-a03": {
        "folderPath": f"{_ASSETS}\\Lighting\\Pendant_Brass",
        "facts": [
            _fact("Polygons", "41,000"),
            _fact("Largest texture", "1K", "warning"),
            _fact("Scale", "Was 10 times too large; scaled on filing", "warning"),
            _fact("Format", "3ds Max 2019 scene"),
            _fact("Proxy", "None", None),
            _fact("Renderer fit", "Corona materials, not V-Ray", "warning"),
        ],
        "incomplete": ["Largest texture is 1K", "Its materials are Corona, not V-Ray"],
    },
    "lib-a04": {
        "folderPath": f"{_ASSETS}\\Vehicles\\Sailing_Boat_9m",
        "facts": [
            _fact("Polygons", "1.1 million", "warning"),
            _fact("Largest texture", "2K"),
            _fact("Scale", "Real-world, 9 m long"),
            _fact("Format", "3ds Max 2021 scene"),
            _fact("Proxy", "None", "warning"),
            _fact("Renderer fit", "V-Ray 5 materials"),
        ],
        "incomplete": ["No proxy for 1.1 million polygons"],
    },
    "lib-a05": {
        "folderPath": f"{_ASSETS}\\Planting\\Ornamental_Grass_Clump",
        "proxy": True,
        "facts": [
            _fact("Polygons", "96,000, 4,000 as a proxy"),
            _fact("Largest texture", "2K"),
            _fact("Scale", "Real-world, 0.6 m tall"),
            _fact("Format", "3ds Max 2025 scene"),
            _fact("Proxy", "V-Ray proxy, five variations"),
            _fact("Renderer fit", "V-Ray 7 materials"),
        ],
    },
    "lib-a06": {
        "folderPath": f"{_ASSETS}\\Lighting\\Street_Lamp_Slim",
        "facts": [
            _fact("Polygons", "12,000"),
            _fact("Largest texture", "2K"),
            _fact("Scale", "Real-world, 4.5 m tall"),
            _fact("Format", "3ds Max 2024 scene"),
            _fact("Proxy", "None", None),
            _fact("Renderer fit", "V-Ray 7 materials, with an IES profile"),
        ],
    },
    "lib-a07": {
        "folderPath": f"{_ASSETS}\\Vehicles\\Parked_Hatchback",
        "facts": [
            _fact("Polygons", "640,000"),
            _fact("Largest texture", "1K", "warning"),
            _fact("Scale", "Real-world, 4.1 m long"),
            _fact("Format", "OBJ, converted to a 3ds Max scene"),
            _fact("Proxy", "None", None),
            _fact("Renderer fit", "Standard materials only", "warning"),
        ],
        "incomplete": ["Largest texture is 1K", "Standard materials only; no V-Ray materials"],
    },
    "lib-a08": {
        "folderPath": f"{_ASSETS}\\Generated\\Background_Shrub_Mass",
        "proxy": True,
        "facts": [
            _fact("Polygons", "310,000, 9,000 as a proxy"),
            _fact("Largest texture", "2K"),
            _fact("Scale", "Real-world, 1.4 m tall"),
            _fact("Format", "Generated mesh, converted to a 3ds Max scene"),
            _fact("Proxy", "V-Ray proxy"),
            _fact("Renderer fit", "V-Ray 7 materials; close up the leaves read as soft", "warning"),
        ],
        "incomplete": ["Leaves read as soft close up"],
    },
    "lib-a09": {
        "folderPath": f"{_ASSETS}\\Furniture\\Dining_Table_Oak",
        "facts": [
            _fact("Polygons", "58,000"),
            _fact("Largest texture", "4K"),
            _fact("Scale", "Real-world, 2.4 m long"),
            _fact("Format", "3ds Max 2025 scene"),
            _fact("Proxy", "None", None),
            _fact("Renderer fit", "V-Ray 7 materials"),
        ],
    },
}

# Pictures of one's own: the sample cannot read the picture, so the file name picks one of these sets.
OWN_PICTURE_MATCHES: list[list[dict[str, Any]]] = [
    [{"itemId": "lib-m01", "similarity": 0.91}, {"itemId": "lib-m12", "similarity": 0.84}, {"itemId": "lib-m13", "similarity": 0.69}],
    [
        {"itemId": "lib-m08", "similarity": 0.89},
        {"itemId": "lib-m10", "similarity": 0.77},
        {"itemId": "lib-m09", "similarity": 0.64},
        {"itemId": "lib-a09", "similarity": 0.55},
    ],
    [{"itemId": "lib-m05", "similarity": 0.87}, {"itemId": "lib-m04", "similarity": 0.81}, {"itemId": "lib-m14", "similarity": 0.58}],
]

# What a seeded Holding Folder item becomes in the Library when it is filed (data/library.ts).
HOLDING_RESULTS: dict[str, dict[str, Any]] = {
    "hold-01": {"name": "Plaster, rough", "category": "Plaster", "swatch": "#D6D1C6", "tags": ["plaster", "rough", "wall"], "detail": "Rough plaster, 4K maps, converted to V-Ray 7.", "licence": "CC0, free for any use"},
    "hold-02": {"name": "Garden bench, teak", "category": "Furniture", "swatch": None, "tags": ["bench", "teak", "outdoor"], "detail": "Teak garden bench.", "licence": "CC BY 4.0"},
    "hold-03": {"name": "Jacaranda tree, mature", "category": "Planting", "swatch": None, "tags": ["tree", "jacaranda", "planting"], "detail": "Mature jacaranda tree.", "licence": "Chaos Cosmos licence"},
    "hold-04": {"name": "Steel panel, brushed", "category": "Metal", "swatch": "#9A9C9E", "tags": ["steel", "brushed", "metal"], "detail": "Brushed steel panel.", "licence": "Poliigon standard licence"},
    "hold-05": {"name": "Outdoor lantern set", "category": "Lighting", "swatch": None, "tags": ["lantern", "outdoor"], "detail": "Outdoor lanterns.", "licence": "Poliigon standard licence"},
    "hold-06": {"name": "Oak veneer, quarter cut", "category": "Timber", "swatch": "#A88462", "tags": ["oak", "veneer", "timber", "wood"], "detail": "Quarter-cut oak veneer, 4K maps.", "licence": "Poliigon standard licence"},
    "hold-07": {"name": "Planter box, corten", "category": "Planting", "swatch": None, "tags": ["planter", "corten", "outdoor"], "detail": "Corten planter box, 1200 mm long.", "licence": "Chaos Cosmos licence"},
}

# The licence a pasted address of the sample world arrives with, when it names no result the world knows.
DEFAULT_LICENCE: dict[str, str] = {
    "polyhaven": "CC0, free for any use",
    "ambientcg": "CC0, free for any use",
    "sketchfab": "CC BY 4.0",
}


def own_picture_hash(text: str) -> int:
    """The sample's `hash`: `h * 31 + charCode`, kept to 32 bits, over UTF-16 code units."""
    h = 0
    data = text.encode("utf-16-le")
    for i in range(0, len(data), 2):
        h = (h * 31 + int.from_bytes(data[i : i + 2], "little")) & 0xFFFFFFFF
    return h


def _no_folder(k: GuardKernel) -> Any:
    return k.fail("invalid-state", "No Library folder is linked, so nothing can be filed. Link one first, then file it.")


def _offline(k: GuardKernel, folder: dict[str, Any]) -> Any:
    return k.fail(
        "invalid-state",
        f"{js_string(folder.get('label'))} is offline, so nothing can be filed into it. Plug the drive in, or link another folder first.",
    )


# ---------------------------------------------------------------- the sample world's catalog
class WorldCatalog:
    """Stand-in and test modes. Every answer is the sample world's; every file is a stand-in file on disk."""

    world = True
    slow = False

    def __init__(self, config: GuardConfig, *, scanner: VirusScanner | None = None) -> None:
        self.config = config
        self._holding = HoldingFolder(config.holding_dir)
        self._by_hand = ByHandFolder(config.by_hand_dir)
        self._scanner = scanner or scanner_for()

    def holding(self, k: GuardKernel) -> HoldingFolder:
        return self._holding

    def scanner(self, k: GuardKernel) -> VirusScanner:
        return self._scanner

    # ---- Sources
    def search(self, k: GuardKernel, connector: dict[str, Any], words: list[str]) -> list[dict[str, Any]]:
        return [
            r
            for r in area_state(k)["results"]
            if r["sourceId"] == connector["id"] and all(w in _joined([r["name"], r["detail"], r.get("fileName")]).lower() for w in words)
        ]

    def fetch(self, k: GuardKernel, connector: dict[str, Any], result: dict[str, Any], staging: Path) -> Incoming:
        return Incoming(
            entry=write_stand_in(staging / result["fileName"]),
            file_name=result["fileName"],
            size_bytes=result["sizeBytes"],
            kind=result["kind"],
            facts=list(result.get("facts") or []),
            stand_in=True,
            licence=result["licence"],
        )

    def fetch_link(self, k: GuardKernel, connector: dict[str, Any], address: str, names: list[str], staging: Path) -> Incoming:
        area = area_state(k)
        known = known_result(area["results"], connector["id"], names)
        if known is not None:
            return self.fetch(k, connector, known, staging)
        slug = re.sub(r"[^A-Za-z0-9_-]", "_", names[0] if names else "download")
        kind = "asset" if connector.get("sourceClass") == "account" else "material"
        file_name = f"{slug}.fbx" if kind == "asset" else f"{slug}.zip"
        extra = area["extras"].get(connector["id"]) or {}
        licence = DEFAULT_LICENCE.get(connector["id"])
        if licence is None:
            licence = extra.get("licence") if extra.get("licence") is not None else ""
        facts = (
            [
                _fact("Polygons", "31,000"),
                _fact("Largest texture", "2048 × 2048"),
                _fact("Scale", "Millimetres, as expected"),
                _fact("Format", "FBX 2020"),
                _fact("Proxy present", "No; small enough without one"),
                _fact("Renderer fit", "Converts cleanly to V-Ray 7"),
            ]
            if kind == "asset"
            else [_fact("Maps", "Colour, roughness, normal"), _fact("Resolution", "2048 × 2048")]
        )
        return Incoming(
            entry=write_stand_in(staging / file_name),
            file_name=file_name,
            size_bytes=24 * MB,
            kind=kind,
            facts=facts,
            stand_in=True,
            licence=licence,
        )

    # ---- By Hand: the world's downloads, and any real file a person drops in the drop folder
    def by_hand_files(self, k: GuardKernel) -> list[dict[str, Any]]:
        real = {f["fileName"]: f for f in self._by_hand.files()}
        out = [real.pop(f["fileName"], None) or f for f in area_state(k)["byHand"]]
        return [*out, *real.values()]

    def take_by_hand(self, k: GuardKernel, file: dict[str, Any], staging: Path) -> Incoming:
        name = file["fileName"]
        if self._by_hand.path_of(name) is not None:
            entry = self._by_hand.take(name, staging)
            return Incoming(entry=entry, file_name=name, size_bytes=size_of(entry), kind=file["kind"], facts=None, stand_in=False, licence="")
        return Incoming(
            entry=write_stand_in(staging / name),
            file_name=name,
            size_bytes=file["sizeBytes"],
            kind=file["kind"],
            facts=list(file.get("facts") or []),
            stand_in=True,
            licence="",
        )

    # ---- linked folders: the world's records
    def folders(self, k: GuardKernel) -> list[dict[str, Any]]:
        return area_state(k)["folders"]

    def link(self, k: GuardKernel, path: str) -> dict[str, Any]:
        folder = {
            "id": k.store.next_id("other", "lf"),
            "path": path,
            "label": label_of(path),
            "storage": storage_of(path),
            "state": "indexing",
            "itemCount": 0,
            "indexedAt": None,
            "progress": 0,
        }
        area_state(k)["folders"].append(folder)
        return folder

    def unlink(self, k: GuardKernel, folder_id: str) -> bool:
        area = area_state(k)
        if not any(f["id"] == folder_id for f in area["folders"]):
            return False
        area["folders"] = [f for f in area["folders"] if f["id"] != folder_id]
        return True

    # ---- filing into the world's first linked folder, kept under the stand-in folder
    def filing_folder(self, k: GuardKernel) -> tuple[dict[str, Any], Path]:
        folders = area_state(k)["folders"]
        if not folders:
            _no_folder(k)
        folder = folders[0]
        if folder.get("state") == "drive-offline":
            _offline(k, folder)
        return folder, self.config.stand_in_dir / "library" / safe_name(folder["id"])

    def holding_entry(self, k: GuardKernel, item: dict[str, Any]) -> Path | None:
        entries = self._holding.entries(item["id"])
        if entries:
            return entries[0]
        made = area_state(k)["made"].get(item["id"])
        if made is not None and not made.get("standIn", True):
            return None
        # A Holding item the world seeded has its stand-in file made when it is first needed.
        return write_stand_in(self._holding.entry(item["id"], item["fileName"]))

    def filed(self, k: GuardKernel, folder: dict[str, Any], target: Path, note: dict[str, Any]) -> None:
        # The world's Library is its list of items (`library`); filing adds the item there.
        return None

    def shown_path(self, k: GuardKernel, folder: dict[str, Any], target: Path) -> str:
        """Where the file is, as the world's folder shows it (`D:\\Sthyra\\Library\\Incoming\\…`)."""
        _, root = self.filing_folder(k)
        shown = js_string(folder.get("path"))
        separator = "\\" if "\\" in shown or ":" in shown[:3] else "/"
        relative = target.relative_to(root).parts
        return separator.join([shown.rstrip("\\/"), *relative])

    def filed_as(self, item: dict[str, Any], made: dict[str, Any]) -> dict[str, Any] | None:
        return HOLDING_RESULTS.get(item["id"])

    # ---- items
    def item_extra(self, k: GuardKernel, item: dict[str, Any]) -> dict[str, Any] | None:
        extra = ITEM_EXTRAS.get(item["id"])
        if extra is not None:
            return extra
        filed = filed_records(k).get(item["id"])
        return {"folderPath": filed["shown"], "maps": [], "facts": []} if filed else None

    def find_item(self, k: GuardKernel, item_id: str) -> dict[str, Any] | None:
        return None

    def search_items(self, k: GuardKernel, text: str | None) -> list[dict[str, Any]]:
        # The sample world's Library is the Guard's own list: no index beside it.
        return []

    def write_note(self, k: GuardKernel, item: dict[str, Any], note: dict[str, Any]) -> None:
        return None

    def own_picture_matches(self, k: GuardKernel, file_name: str) -> list[tuple[dict[str, Any], float]]:
        # The sample cannot read the picture: its name picks a set. Nothing is sent anywhere and nothing is recorded.
        chosen = OWN_PICTURE_MATCHES[own_picture_hash(file_name.lower()) % len(OWN_PICTURE_MATCHES)]
        library = k.state["library"]
        out = []
        for m in chosen:
            item = next((i for i in library if i["id"] == m["itemId"]), None)
            if item is not None:
                out.append((item, m["similarity"]))
        return out

    def asset_file(self, k: GuardKernel, item: dict[str, Any]) -> Path | None:
        filed = filed_records(k).get(item["id"])
        if filed:
            return _main_scene_file(Path(filed["path"]))
        extra = ITEM_EXTRAS.get(item["id"])
        if extra is None:
            return None
        # A sample asset has no file: the stand-in for 3ds Max merges what this small file lists.
        name = file_safe(item["name"]) + ("_Proxy" if extra.get("proxy") else "")
        path = self.config.stand_in_dir / "library" / "assets" / f"{safe_name(name)}.json"
        if not path.is_file():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps({"objects": [{"name": name, "kind": "geometry", "vertices": 8, "faces": 12}]}), encoding="utf-8")
        return path


# ---------------------------------------------------------------- the workstation's catalog
@dataclass
class LiveSource:
    """An Open Source's Connector (T13) and the transport it was given, which also fetches its thumbnails."""

    connector: Any
    transport: HttpTransport


def default_sources() -> dict[str, LiveSource]:
    from ..connectors import AmbientCgConnector, PolyHavenConnector, UrllibTransport

    out: dict[str, LiveSource] = {}
    for cls in (PolyHavenConnector, AmbientCgConnector):
        transport = UrllibTransport(cls.allowed_hosts)
        out[cls.source_id] = LiveSource(cls(transport), transport)
    return out


def _guard_result_id(source_id: str, result_id: str) -> str:
    return f"res-{source_id}-{re.sub(r'[^A-Za-z0-9_-]', '_', result_id)[:100]}"


def address_asset_id(source_id: str, address: str) -> str | None:
    """The asset an Open Source's own address names: Poly Haven `/a/<name>`, ambientCG `?id=<name>`."""
    text = js_trim(address)
    if not re.match(r"^[a-z][a-z0-9+.-]*://", text, re.IGNORECASE):
        text = "https://" + text.lstrip("/")
    parts = urllib.parse.urlsplit(text)
    segments = [s for s in parts.path.split("/") if s]
    candidate: str | None = None
    if source_id == "ambientcg":
        query = urllib.parse.parse_qs(parts.query)
        candidate = (query.get("id") or [None])[0] or (segments[-1] if segments else None)
    elif source_id == "polyhaven":
        if "a" in segments and segments.index("a") + 1 < len(segments):
            candidate = segments[segments.index("a") + 1]
        elif segments:
            candidate = segments[-1]
    if candidate and re.fullmatch(r"[A-Za-z0-9_-]{1,100}", candidate):
        return candidate
    return None


class WorkstationCatalog:
    """Carrier mode: the studio's real Library on the workstation."""

    world = False
    slow = True

    def __init__(
        self,
        config: GuardConfig,
        *,
        clock: Any,
        sources: dict[str, LiveSource] | None = None,
        scanner: VirusScanner | None = None,
        index: IndexCatalog | None = None,
    ) -> None:
        self.config = config
        self.clock = clock
        self._sources = sources
        self._scanner = scanner or scanner_for()
        self._index = index
        self._holding = HoldingFolder(config.holding_dir)
        self._by_hand = ByHandFolder(config.by_hand_dir)

    @property
    def sources(self) -> dict[str, LiveSource]:
        if self._sources is None:
            self._sources = default_sources()
        return self._sources

    @property
    def index(self) -> IndexCatalog:
        if self._index is None:
            from .index.catalog import IndexCatalog

            self._index = IndexCatalog(self.config.library_dir, clock=self.clock)
        return self._index

    def close(self) -> None:
        """When the Guard stops: the Library index's database is closed, if it was opened."""
        if self._index is not None:
            self._index.close()

    def holding(self, k: GuardKernel) -> HoldingFolder:
        return self._holding

    def scanner(self, k: GuardKernel) -> VirusScanner:
        return self._scanner

    # ---- Sources: Open through their Connectors only
    def live(self, k: GuardKernel, connector: dict[str, Any]) -> LiveSource:
        """The Connector of an Open Source that may be used now; else the Guard's refusal."""
        if connector.get("sourceClass") == "account":
            # [key] Sketchfab: its official route on the studio's account, one asset at a time with the artist
            # present, needs the studio's key and a Connector of its own. Until then a person downloads.
            k.fail(
                "connector-unavailable",
                f"{connector['name']}'s route on the studio's account is not connected yet. Download it yourself, then file it by hand.",
            )
        live = self.sources.get(connector["id"]) if connector.get("sourceClass") == "open" else None
        if live is None:
            k.fail("no-official-route", f"{connector['name']} has no official route for programs. Download it yourself, then file it by hand.")
        if not connector_usable(connector):
            k.fail("connector-unavailable", connector_unavailable_reason(connector))
        return live  # type: ignore[return-value]

    def live_again(self, k: GuardKernel, connector: dict[str, Any]) -> LiveSource:
        """P2: after work done with the lock let go, the Source is checked again on the Guard's live table."""
        current = next((c for c in k.state["connectors"] if c["id"] == connector["id"]), None)
        if current is None:
            k.fail("not-found", f"There is no Source {js_string(connector['id'])}.")
        return self.live(k, current)  # type: ignore[arg-type]

    def _thumbnail(self, source_id: str, live: LiveSource, result: Any) -> dict[str, str] | None:
        """The result's picture, fetched through its Connector's transport into the Guard's own folder, shown via /media."""
        from ..connectors.http import check_link

        src = (result.media or {}).get("src")
        if not isinstance(src, str):
            return None
        ext = Path(urllib.parse.urlsplit(src).path).suffix.lower()
        ext = ext if ext in (".png", ".jpg", ".jpeg", ".webp") else ".jpg"
        name = re.sub(r"[^A-Za-z0-9_-]", "_", result.id)[:100] + ext
        folder = self.config.thumbnails_dir / "sources" / safe_name(source_id)
        target = folder / name
        if not target.is_file():
            part = folder / f".{name}.part"
            try:
                check_link(src, live.connector.allowed_hosts)
                live.transport.download(src, part)
                from PIL import Image

                with Image.open(part) as picture:
                    picture.verify()
                os.replace(part, target)
            except Exception:  # noqa: BLE001 - a result without a picture still shows (ConnectorError, OSError, not a picture)
                part.unlink(missing_ok=True)
                return None
        return {"src": f"{MEDIA_PREFIX}thumbnails/sources/{source_id}/{name}", "alt": js_string((result.media or {}).get("alt") or result.name)}

    def search(self, k: GuardKernel, connector: dict[str, Any], words: list[str]) -> list[dict[str, Any]]:
        from ..connectors.types import ConnectorError

        live = self.live(k, connector)
        source_id = connector["id"]
        with k.unlocked():
            try:
                found = live.connector.search(words)
            except ConnectorError as error:
                raise _unavailable(connector, error) from None
            seeds = []
            for number, r in enumerate(found):
                seeds.append(
                    {
                        "id": _guard_result_id(source_id, r.id),
                        "sourceId": source_id,
                        "name": r.name,
                        "kind": r.kind,
                        "media": self._thumbnail(source_id, live, r) if number < THUMBNAILS_PER_SEARCH else None,
                        "licence": licence_text(None, r.licence),
                        "detail": with_credit(source_id, r.detail),
                        "sizeBytes": r.size_bytes,
                        "fileName": None,
                        "seededInLibrary": False,
                        "facts": None,
                        "sourceResultId": r.id,
                    }
                )
        self.live_again(k, connector)
        area = area_state(k)
        fresh = {s["id"] for s in seeds}
        area["results"] = [*(r for r in area["results"] if r["id"] not in fresh), *seeds][-RESULTS_KEPT:]
        return seeds

    def _download(self, k: GuardKernel, connector: dict[str, Any], live: LiveSource, asset_id: str, staging: Path, kind: str | None, title: str | None, media: dict[str, str] | None) -> Incoming:
        from ..connectors.types import ConnectorError

        landing = staging / "download"
        with k.unlocked():
            try:
                got = live.connector.download(asset_id, landing)
            except ConnectorError as error:
                raise _unavailable(connector, error) from None
        self.live_again(k, connector)
        files = [Path(f) for f in got.files]
        if len(files) == 1 and files[0].parent == landing:
            entry = staging / files[0].name
            os.replace(files[0], entry)
            landing.rmdir()
        else:
            entry = staging / asset_id
            os.replace(landing, entry)
        if kind is None:
            exts = {extension_of(f.name) for f in files}
            kind = "asset" if exts & SCENE_TYPES else "material"
        return Incoming(
            entry=entry,
            file_name=entry.name,
            size_bytes=size_of(entry),
            kind=kind,
            facts=None,
            stand_in=False,
            licence=licence_text(connector["id"], got.licence),
            title=title,
            source_url=got.source_url,
            author=got.author,
            media=media,
        )

    def fetch(self, k: GuardKernel, connector: dict[str, Any], result: dict[str, Any], staging: Path) -> Incoming:
        live = self.live(k, connector)
        asset_id = result.get("sourceResultId")
        if not isinstance(asset_id, str):
            k.fail("not-found", f"There is no search result {js_string(result.get('id'))}.")
        return self._download(k, connector, live, asset_id, staging, result.get("kind"), result.get("name"), result.get("media"))  # type: ignore[arg-type]

    def fetch_link(self, k: GuardKernel, connector: dict[str, Any], address: str, names: list[str], staging: Path) -> Incoming:
        live = self.live(k, connector)
        known = known_result(area_state(k)["results"], connector["id"], names)
        if known is not None and isinstance(known.get("sourceResultId"), str):
            return self.fetch(k, connector, known, staging)
        asset_id = address_asset_id(connector["id"], address)
        if asset_id is None:
            k.fail("invalid-input", f"This address does not name one asset on {connector['name']}. Open the asset's own page, then paste that address.")
        return self._download(k, connector, live, asset_id, staging, None, asset_id, None)  # type: ignore[arg-type]

    # ---- By Hand: the drop folder
    def by_hand_files(self, k: GuardKernel) -> list[dict[str, Any]]:
        return self._by_hand.files()

    def take_by_hand(self, k: GuardKernel, file: dict[str, Any], staging: Path) -> Incoming:
        entry = self._by_hand.take(file["fileName"], staging)
        return Incoming(entry=entry, file_name=entry.name, size_bytes=size_of(entry), kind=file["kind"], facts=None, stand_in=False, licence="")

    # ---- linked folders: the index
    @staticmethod
    def _folder_view(row: dict[str, Any]) -> dict[str, Any]:
        return {**row, "progress": None}

    def folders(self, k: GuardKernel) -> list[dict[str, Any]]:
        return [self._folder_view(f) for f in self.index.folders()]

    def link(self, k: GuardKernel, path: str) -> dict[str, Any]:
        with k.unlocked():
            row = self.index.link(path, label_of(path), storage_of(path))  # type: ignore[arg-type]
        return self._folder_view(row)

    def unlink(self, k: GuardKernel, folder_id: str) -> bool:
        return self.index.unlink(folder_id)

    # ---- filing into the first linked folder
    def filing_folder(self, k: GuardKernel) -> tuple[dict[str, Any], Path]:
        folders = self.index.folders()
        if not folders:
            _no_folder(k)
        folder = folders[0]
        root = Path(folder["path"])
        if folder.get("state") == "drive-offline" or not root.is_dir():
            _offline(k, folder)
        return folder, root

    def holding_entry(self, k: GuardKernel, item: dict[str, Any]) -> Path | None:
        entries = self._holding.entries(item["id"])
        return entries[0] if entries else None

    def filed(self, k: GuardKernel, folder: dict[str, Any], target: Path, note: dict[str, Any]) -> None:
        """Puts the filed file(s) into the index with their Licence Note, without a scan of the whole folder."""
        from .index.kinds import extension_of as index_extension, kind_of
        from .index.scanner import words_of

        root = Path(folder["path"])
        files = [target] if target.is_file() else sorted(p for p in target.rglob("*") if p.is_file())
        for path in files:
            kind = kind_of(path.name)
            if kind is None:
                continue
            rel_path = path.relative_to(root).as_posix()
            info = path.stat()
            item_id = self.index.db.put_item(
                folder["id"],
                rel_path,
                {
                    "kind": kind,
                    "extension": index_extension(path.name),
                    "size": info.st_size,
                    "mtime_ns": info.st_mtime_ns,
                    "words": words_of(rel_path),
                    "thumbnail": None,
                    "signature": None,
                    "signature_model": None,
                },
            )
            self.index.set_licence_note(item_id, note)

    def shown_path(self, k: GuardKernel, folder: dict[str, Any], target: Path) -> str:
        return str(target)

    def filed_as(self, item: dict[str, Any], made: dict[str, Any]) -> dict[str, Any] | None:
        return None

    # ---- items: those filed here, and any file the index holds
    def _view(self, k: GuardKernel, row: dict[str, Any]) -> dict[str, Any]:
        filed = filed_records(k)
        for item in k.state["library"]:
            record = filed.get(item["id"])
            if record and (record["path"] == row["path"] or Path(row["path"]).is_relative_to(record["path"])):
                return item
        name = Path(row["relativePath"]).stem
        parent = Path(row["relativePath"]).parent.name
        thumb = row.get("thumbnail")
        return {
            "id": f"idx-{row['id']}",
            "kind": "asset" if row["kind"] == "asset" else "material",
            "name": name,
            "category": parent or label_of(str(Path(row["path"]).parent)),
            "tags": row.get("tags") or row["words"].split(" "),
            "media": {"src": f"{MEDIA_PREFIX}thumbnails/{Path(thumb).name}", "alt": name} if thumb else None,
            "swatch": None,
            "licenceNote": row.get("licenceNote") or note_beside(Path(row["path"])),
            "sourceId": None,
            "addedAt": iso_from_ms(row["modifiedNs"] // 1_000_000),
            "usedIn": [],
            "generated": False,
            "detail": row["relativePath"],
        }

    def _index_row(self, item_id: str) -> dict[str, Any] | None:
        match = re.fullmatch(r"idx-(\d{1,18})", item_id)
        return self.index.item(int(match.group(1))) if match else None

    def item_extra(self, k: GuardKernel, item: dict[str, Any]) -> dict[str, Any] | None:
        filed = filed_records(k).get(item["id"])
        if filed:
            return {"folderPath": filed["shown"], "maps": [], "facts": []}
        row = self._index_row(item["id"])
        return {"folderPath": row["path"], "maps": [], "facts": []} if row else None

    def find_item(self, k: GuardKernel, item_id: str) -> dict[str, Any] | None:
        row = self._index_row(item_id) if isinstance(item_id, str) else None
        return self._view(k, row) if row else None

    def search_items(self, k: GuardKernel, text: str | None) -> list[dict[str, Any]]:
        """The Library index's items: those matching the words, or the most recently changed when there are none.
        An item the Guard filed answers as its own Library item."""
        rows = self.index.search(text, limit=INDEX_ITEMS_SHOWN) if text else self.index.recent(INDEX_ITEMS_SHOWN)
        out: list[dict[str, Any]] = []
        seen: set[str] = set()
        for row in rows:
            view = self._view(k, row)
            if view["id"] not in seen:
                seen.add(view["id"])
                out.append(view)
        return out

    def write_note(self, k: GuardKernel, item: dict[str, Any], note: dict[str, Any]) -> None:
        """A Licence Note written for a file the index holds is kept in the index (never written into a linked folder)."""
        row = self._index_row(item["id"])
        if row is not None:
            self.index.set_licence_note(row["id"], note)

    def own_picture_matches(self, k: GuardKernel, file_name: str) -> list[tuple[dict[str, Any], float]]:
        """Matches read on this workstation from the picture itself. Nothing is sent anywhere."""
        path = Path(file_name)
        if not path.is_file():
            k.fail("invalid-input", "The Guard cannot read that picture. Choose a picture on this workstation.")
        with k.unlocked():
            try:
                found = self.index.by_picture(path, 12)
            except Exception:  # noqa: BLE001 - a file Pillow cannot read is not a picture
                found = None
        if found is None:
            k.fail("invalid-input", "The Guard cannot read that picture. Choose a picture on this workstation.")
        out: list[tuple[dict[str, Any], float]] = []
        seen: set[str] = set()
        for row in found or []:
            view = self._view(k, row)
            if view["id"] not in seen:
                seen.add(view["id"])
                out.append((view, max(0.0, min(1.0, float(row["similarity"])))))
        return out

    def asset_file(self, k: GuardKernel, item: dict[str, Any]) -> Path | None:
        filed = filed_records(k).get(item["id"])
        if filed:
            return _main_scene_file(Path(filed["path"]))
        row = self._index_row(item["id"])
        if row and extension_of(row["path"]) in SCENE_TYPES:
            return Path(row["path"])
        return None


def _unavailable(connector: dict[str, Any], error: Any) -> Exception:
    from ..errors import GuardError

    return GuardError("connector-unavailable", f"{connector['name']} could not answer: {error.message}")


__all__ = [
    "AREA",
    "CATALOG",
    "FILED",
    "HOLDING_RESULTS",
    "ITEM_EXTRAS",
    "Incoming",
    "LibraryCatalog",
    "LiveSource",
    "MEDIA_PREFIX",
    "OWN_PICTURE_MATCHES",
    "WorkstationCatalog",
    "WorldCatalog",
    "address_asset_id",
    "area_state",
    "catalog_for",
    "file_safe",
    "filed_records",
    "install_catalog",
    "known_result",
    "label_of",
    "own_picture_hash",
    "source_table",
    "squash",
    "stand_in_bytes",
    "storage_of",
]
