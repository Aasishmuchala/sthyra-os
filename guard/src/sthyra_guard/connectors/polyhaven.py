"""Poly Haven's Connector. Route: its public API at api.polyhaven.com (listing, `/info/<id>`, `/files/<id>`), no sign-in.

Shapes follow the public API description (swagger): `/assets?type=` answers an object keyed by asset slug; `/info/<id>`
answers `name`, `type` (0 HDRI, 1 texture, 2 model), `authors`, `tags`, `download_count`; `/files/<id>` answers a tree
of `{url, md5, size}` leaves by map or format, then resolution, then file type.
Every asset is CC0. The API's terms ask for a "Powered by Poly Haven" credit wherever the live API is used; the Library
screen shows the Source's name beside each result.
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any, Iterable

from .http import HttpTransport, check_link, safe_join
from .types import ConnectorError, DownloadedFiles, Kind, SourceResult, words_of

SOURCE_ID = "polyhaven"
API = "https://api.polyhaven.com"
SITE = "https://polyhaven.com"
LICENCE = "CC0"
# [vendor] Poly Haven: confirm the hosts the live answers name for files (the download host) and thumbnails, and
# whether the API asks for a particular client name; these hosts are written from the documentation and memory.
ALLOWED_HOSTS = ("api.polyhaven.com", "polyhaven.com", "dl.polyhaven.org", "cdn.polyhaven.com")
RESULT_LIMIT = 50
_TYPE_NAMES = {0: "HDRI", 1: "Texture", 2: "Model"}
_TYPES_FOR_KIND: dict[str | None, tuple[str, ...]] = {
    "material": ("textures",),
    "asset": ("hdris", "models"),
    None: ("textures", "hdris", "models"),
}
_NOT_MAPS = {"blend", "gltf", "mtlx", "fbx", "usd"}
_MAP_FORMATS = ("jpg", "png", "exr")


class PolyHavenConnector:
    source_id = SOURCE_ID
    allowed_hosts = ALLOWED_HOSTS

    def __init__(self, transport: HttpTransport) -> None:
        self._http = transport

    def search(self, words: str | Iterable[str], kind: Kind | None = None) -> list[SourceResult]:
        """Assets whose name, slug, tags or categories hold every word, most downloaded first. Words only go out."""
        wanted = words_of(words if isinstance(words, str) else list(words))
        if kind not in _TYPES_FOR_KIND:
            raise ConnectorError("bad-request", "A Source search is for materials or assets.")
        found: list[tuple[int, str, SourceResult]] = []
        for api_type in _TYPES_FOR_KIND[kind]:
            listing = self._http.get_json(f"{API}/assets", {"type": api_type})
            if not isinstance(listing, dict):
                raise ConnectorError("source-bad-answer", "Poly Haven's answer could not be read.")
            for slug, meta in listing.items():
                if not isinstance(meta, dict):
                    continue
                result = self._result(slug, meta, api_type)
                text = " ".join([slug, str(meta.get("name", "")), *_strings(meta.get("tags")), *_strings(meta.get("categories"))]).lower()
                if all(w in text for w in wanted):
                    count = meta.get("download_count")
                    found.append((count if isinstance(count, int) and not isinstance(count, bool) else 0, slug, result))
        found.sort(key=lambda row: (-row[0], row[1]))
        return [r for _, _, r in found[:RESULT_LIMIT]]

    def _result(self, slug: str, meta: dict[str, Any], api_type: str) -> SourceResult:
        name = str(meta.get("name") or slug)
        thumb = meta.get("thumbnail_url")
        media = {"src": thumb, "alt": name} if isinstance(thumb, str) and thumb.startswith("https://") else None
        kind: Kind = "material" if api_type == "textures" else "asset"
        label = {"textures": "Texture", "hdris": "HDRI", "models": "Model"}[api_type]
        top = meta.get("max_resolution")
        size = f", up to {top[0]}x{top[1]}" if isinstance(top, list) and len(top) == 2 else ""
        # The listing does not give a size; the file list does, when the person asks for the download.
        return SourceResult(
            id=slug, source_id=SOURCE_ID, name=name, kind=kind, media=media, licence=LICENCE,
            detail=f"{label} from Poly Haven{size}.", size_bytes=0,
        )

    def download(self, result_id: str, dest_dir: Path, resolution: str = "1k") -> DownloadedFiles:
        """Fetches one asset at one resolution into `dest_dir`, checking each file against the size and md5 listed."""
        if not isinstance(result_id, str) or not result_id or not all(c.isalnum() or c in "_-" for c in result_id):
            raise ConnectorError("bad-request", "That is not a Poly Haven asset name.")
        info = self._http.get_json(f"{API}/info/{result_id}")
        files = self._http.get_json(f"{API}/files/{result_id}")
        if not isinstance(info, dict) or not isinstance(files, dict):
            raise ConnectorError("source-bad-answer", "Poly Haven's answer could not be read.")
        wanted = self._plan(info.get("type"), files, resolution)
        dest_dir.mkdir(parents=True, exist_ok=True)
        written: list[Path] = []
        for relative, leaf in wanted:
            url = check_link(leaf.get("url"), ALLOWED_HOSTS)
            target = safe_join(dest_dir, relative)
            target.parent.mkdir(parents=True, exist_ok=True)
            size = self._http.download(url, target)
            self._verify(target, size, leaf)
            written.append(target)
        authors = info.get("authors")
        author = ", ".join(str(a) for a in authors) if isinstance(authors, dict) and authors else None
        return DownloadedFiles(files=written, licence=LICENCE, source_url=f"{SITE}/a/{result_id}", author=author)

    def _plan(self, kind: object, files: dict[str, Any], res: str) -> list[tuple[str, dict[str, Any]]]:
        plan: list[tuple[str, dict[str, Any]]] = []
        if kind == 0:
            hdri = _at(files, "hdri", res)
            for fmt in ("hdr", "exr"):
                if isinstance(hdri.get(fmt), dict):
                    plan.append((_name(hdri[fmt]), hdri[fmt]))
                    break
        elif kind == 1:
            for key in sorted(k for k in files if k not in _NOT_MAPS):
                by_res = files[key]
                if not isinstance(by_res, dict) or not isinstance(by_res.get(res), dict):
                    continue
                for fmt in _MAP_FORMATS:
                    leaf = by_res[res].get(fmt)
                    if isinstance(leaf, dict):
                        plan.append((_name(leaf), leaf))
                        break
        elif kind == 2:
            gltf = _at(files, "gltf", res).get("gltf")
            if isinstance(gltf, dict):
                plan.append((_name(gltf), gltf))
                includes = gltf.get("include")
                for relative, leaf in sorted(includes.items()) if isinstance(includes, dict) else []:
                    if isinstance(leaf, dict):
                        plan.append((relative, leaf))
        else:
            raise ConnectorError("source-bad-answer", "Poly Haven's answer could not be read.")
        if not plan:
            raise ConnectorError("not-offered", f"Poly Haven does not offer that asset at {res}.")
        return plan

    def _verify(self, target: Path, size: int, leaf: dict[str, Any]) -> None:
        listed_size, listed_md5 = leaf.get("size"), leaf.get("md5")
        bad = isinstance(listed_size, int) and listed_size != size
        if not bad and isinstance(listed_md5, str):
            bad = hashlib.md5(target.read_bytes(), usedforsecurity=False).hexdigest() != listed_md5.lower()
        if bad:
            target.unlink(missing_ok=True)
            raise ConnectorError("file-damaged", "A downloaded file did not match what Poly Haven listed, so it was dropped.")


def _at(files: dict[str, Any], key: str, res: str) -> dict[str, Any]:
    node = files.get(key)
    node = node.get(res) if isinstance(node, dict) else None
    return node if isinstance(node, dict) else {}


def _name(leaf: dict[str, Any]) -> str:
    url = leaf.get("url")
    base = url.rsplit("/", 1)[-1].split("?", 1)[0] if isinstance(url, str) else ""
    return base or "file"


def _strings(value: object) -> list[str]:
    return [v for v in value if isinstance(v, str)] if isinstance(value, list) else []
