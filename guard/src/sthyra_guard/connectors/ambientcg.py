"""ambientCG's Connector. Route: its public API v2, `full_json` (search and download links), no sign-in.

The documentation lists the request side (`q`, `type`, `sort`, `limit`, `offset`, `id`, `include`) and says
`downloadLink` logs the download and redirects to `rawLink`. It does not show the answer's field names; they are
written here as known for v2 (`foundAssets`, `assetId`, `downloadFolders`, `downloads`).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Iterable

from .http import HttpTransport, check_link, safe_join
from .types import ConnectorError, DownloadedFiles, Kind, SourceResult, words_of

SOURCE_ID = "ambientcg"
API = "https://ambientcg.com/api/v2/full_json"
SITE = "https://ambientcg.com"
LICENCE = "CC0"
# [vendor] ambientCG: confirm the host that `rawLink` redirects to and that v2 stays served (its page says v2 gets no
# updates; v3 exists under /api/v3/assets with answer fields the documentation does not show).
ALLOWED_HOSTS = ("ambientcg.com", "acg-download.struffelproductions.com")
RESULT_LIMIT = 50
_TYPES_FOR_KIND: dict[str | None, str] = {
    "material": "Material",
    "asset": "3DModel,HDRI",
    None: "Material,3DModel,HDRI",
}
_PREFERRED_ATTRIBUTE = "1K-JPG"


class AmbientCgConnector:
    source_id = SOURCE_ID
    allowed_hosts = ALLOWED_HOSTS

    def __init__(self, transport: HttpTransport) -> None:
        self._http = transport

    def search(self, words: str | Iterable[str], kind: Kind | None = None) -> list[SourceResult]:
        """Assets matching the words, most downloaded first. Only the words and the kind go out."""
        if kind not in _TYPES_FOR_KIND:
            raise ConnectorError("bad-request", "A Source search is for materials or assets.")
        params = {
            "q": " ".join(words_of(words if isinstance(words, str) else list(words))),
            "type": _TYPES_FOR_KIND[kind],
            "sort": "Downloads",
            "limit": str(RESULT_LIMIT),
            "include": "displayData,previewData,downloadData",
        }
        answer = self._http.get_json(API, params)
        assets = answer.get("foundAssets") if isinstance(answer, dict) else None
        if not isinstance(assets, list):
            raise ConnectorError("source-bad-answer", "ambientCG's answer could not be read.")
        return [self._result(a) for a in assets if isinstance(a, dict) and isinstance(a.get("assetId"), str)]

    def _result(self, asset: dict[str, Any]) -> SourceResult:
        asset_id = asset["assetId"]
        name = str(asset.get("displayName") or asset_id)
        previews = asset.get("previewImage")
        src = None
        if isinstance(previews, dict) and previews:
            keyed = [v for k, v in sorted(previews.items()) if isinstance(v, str) and str(k).startswith("256")]
            src = (keyed or [v for v in previews.values() if isinstance(v, str)] or [None])[0]
        media = {"src": src, "alt": name} if isinstance(src, str) and src.startswith("https://") else None
        kind: Kind = "material" if asset.get("dataType") == "Material" else "asset"
        chosen = _pick_download(asset, _PREFERRED_ATTRIBUTE)
        size = chosen.get("size") if chosen else 0
        label = {"Material": "Material", "3DModel": "Model", "HDRI": "HDRI"}.get(str(asset.get("dataType")), "Asset")
        return SourceResult(
            id=asset_id, source_id=SOURCE_ID, name=name, kind=kind, media=media, licence=LICENCE,
            detail=f"{label} from ambientCG.", size_bytes=size if isinstance(size, int) and not isinstance(size, bool) else 0,
        )

    def download(self, result_id: str, dest_dir: Path, attribute: str = _PREFERRED_ATTRIBUTE) -> DownloadedFiles:
        """Fetches the asset's zip at one size and format (`attribute`, for example 1K-JPG) into `dest_dir`."""
        if not isinstance(result_id, str) or not result_id or not result_id.isalnum():
            raise ConnectorError("bad-request", "That is not an ambientCG asset name.")
        answer = self._http.get_json(API, {"id": result_id, "include": "downloadData"})
        assets = answer.get("foundAssets") if isinstance(answer, dict) else None
        asset = next((a for a in assets if isinstance(a, dict) and a.get("assetId") == result_id), None) if isinstance(assets, list) else None
        if asset is None:
            raise ConnectorError("not-found", "ambientCG has no asset with that name.")
        chosen = _pick_download(asset, attribute)
        if chosen is None:
            raise ConnectorError("not-offered", "ambientCG offers no download for that asset.")
        url = check_link(chosen.get("downloadLink"), ALLOWED_HOSTS)
        file_name = str(chosen.get("fileName") or f"{result_id}.zip").replace("\\", "/").rsplit("/", 1)[-1]
        dest_dir.mkdir(parents=True, exist_ok=True)
        target = safe_join(dest_dir, file_name)
        size = self._http.download(url, target)
        listed = chosen.get("size")
        if isinstance(listed, int) and not isinstance(listed, bool) and listed != size:
            target.unlink(missing_ok=True)
            raise ConnectorError("file-damaged", "A downloaded file did not match what ambientCG listed, so it was dropped.")
        return DownloadedFiles(files=[target], licence=LICENCE, source_url=f"{SITE}/view?id={result_id}")


def _downloads(asset: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    folders = asset.get("downloadFolders")
    for folder in folders.values() if isinstance(folders, dict) else []:
        categories = folder.get("downloadFiletypeCategories") if isinstance(folder, dict) else None
        for category in categories.values() if isinstance(categories, dict) else []:
            listed = category.get("downloads") if isinstance(category, dict) else None
            if isinstance(listed, list):
                out.extend(d for d in listed if isinstance(d, dict))
    return out


def _pick_download(asset: dict[str, Any], attribute: str) -> dict[str, Any] | None:
    """The zip with this attribute; failing that the smallest zip listed."""
    zips = [d for d in _downloads(asset) if str(d.get("fileName", "")).lower().endswith(".zip")]
    for d in zips:
        if d.get("attribute") == attribute:
            return d
    sized = [d for d in zips if isinstance(d.get("size"), int)]
    return min(sized, key=lambda d: d["size"]) if sized else (zips[0] if zips else None)
