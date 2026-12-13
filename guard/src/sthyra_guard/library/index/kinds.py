"""What kind of file a Library file is, by its extension."""

from __future__ import annotations

from pathlib import PurePath

PICTURE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff"})
TEXTURE_EXTENSIONS = frozenset({".tga", ".dds", ".tx", ".hdr"})
MATERIAL_EXTENSIONS = frozenset({".mat"})
ASSET_EXTENSIONS = frozenset({".max", ".fbx", ".obj", ".gltf", ".glb", ".usd", ".usda", ".usdc", ".usdz"})
PDF_EXTENSIONS = frozenset({".pdf"})
VIDEO_EXTENSIONS = frozenset({".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"})
EXR_EXTENSIONS = frozenset({".exr"})
DWG_EXTENSIONS = frozenset({".dwg"})

_BY_KIND = {
    "picture": PICTURE_EXTENSIONS,
    "texture": TEXTURE_EXTENSIONS,
    "material": MATERIAL_EXTENSIONS,
    "asset": ASSET_EXTENSIONS,
    "pdf": PDF_EXTENSIONS,
    "video": VIDEO_EXTENSIONS,
    "exr": EXR_EXTENSIONS,
    "dwg": DWG_EXTENSIONS,
}
KINDS = tuple(_BY_KIND)
_KIND_OF = {ext: kind for kind, exts in _BY_KIND.items() for ext in exts}

# Kinds Pillow reads as a raster picture: thumbnails and look-alike signatures are made for these.
RASTER_KINDS = frozenset({"picture", "texture"})


def extension_of(name: str) -> str:
    return PurePath(name).suffix.lower()


def kind_of(name: str) -> str | None:
    """The kind of a file name, or None for a file the Library does not index."""
    return _KIND_OF.get(extension_of(name))
