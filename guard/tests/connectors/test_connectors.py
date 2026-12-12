"""Both Open Connectors, from hand-written fixtures shaped by the Sources' public API descriptions. No test reaches the
network: the transport is `FixtureTransport`, and the one real transport is only asked to refuse."""

from __future__ import annotations

import json
import socket
from pathlib import Path
from urllib.parse import urlencode

import pytest

from sthyra_guard.connectors import (
    AmbientCgConnector,
    ConnectorError,
    FixtureTransport,
    PolyHavenConnector,
    UrllibTransport,
)
from sthyra_guard.connectors import ambientcg, polyhaven

FIX = Path(__file__).parent / "fixtures"
PH = "https://api.polyhaven.com"
DL = "https://dl.polyhaven.org/file/ph-assets/"
ACG = "https://ambientcg.com/api/v2/full_json"


def ph_transport() -> FixtureTransport:
    r = {
        f"{PH}/assets?type=textures": FIX / "ph_assets_textures.json",
        f"{PH}/assets?type=hdris": FIX / "ph_assets_hdris.json",
        f"{PH}/assets?type=models": FIX / "ph_assets_models.json",
    }
    for slug in ("travertine_slab", "studio_small_03", "potted_fig", "bad_md5", "evil_path", "wrong_host"):
        r[f"{PH}/info/{slug}"] = FIX / f"ph_info_{slug}.json"
        r[f"{PH}/files/{slug}"] = FIX / f"ph_files_{slug}.json"
    for name, slug in [("diff_1k.jpg", "travertine_slab"), ("nor_gl_1k.png", "travertine_slab"), ("rough_1k.jpg", "travertine_slab")]:
        r[f"{DL}{slug}/{slug}_{name}"] = FIX / f"{slug}_{name}"
    r[f"{DL}studio_small_03/studio_small_03_1k.hdr"] = FIX / "studio_small_03_1k.hdr"
    r[f"{DL}potted_fig/potted_fig_1k.gltf"] = FIX / "potted_fig_1k.gltf"
    r[f"{DL}potted_fig/textures/potted_fig_diff_1k.jpg"] = FIX / "potted_fig_diff_1k.jpg"
    r[f"{DL}bad_md5/bad_md5_1k.hdr"] = FIX / "bad_md5_1k.hdr"
    r[f"{DL}evil_path/e.gltf"] = FIX / "e.gltf"
    return FixtureTransport(r)


def acg_transport() -> FixtureTransport:
    base = {"sort": "Downloads", "limit": "50", "include": "displayData,previewData,downloadData"}
    r = {
        f"{ACG}?" + urlencode({"q": "concrete", "type": "Material", **base}): FIX / "acg_search_material.json",
        f"{ACG}?" + urlencode({"q": "plant", "type": "3DModel,HDRI", **base}): FIX / "acg_search_asset.json",
        "https://ambientcg.com/get?file=Concrete034_1K-JPG.zip": FIX / "Concrete034_1K-JPG.zip",
        "https://ambientcg.com/get?file=Size_1K-JPG.zip": FIX / "Size_1K-JPG.zip",
    }
    for i in ("Concrete034", "Fake", "Size", "Gone"):
        r[f"{ACG}?" + urlencode({"id": i, "include": "downloadData"})] = FIX / f"acg_id_{i}.json"
    return FixtureTransport(r)


# Poly Haven

def test_polyhaven_search_filters_by_words_and_kind() -> None:
    t = ph_transport()
    c = PolyHavenConnector(t)
    found = c.search("travertine", "material")
    assert [r.id for r in found] == ["travertine_slab"]
    r = found[0]
    assert (r.source_id, r.kind, r.licence, r.name) == ("polyhaven", "material", "CC0", "Travertine Slab")
    assert r.media == {"src": "https://cdn.polyhaven.com/asset_img/thumbs/travertine_slab.png?width=256&height=256", "alt": "Travertine Slab"}
    assert set(r.to_dict()) == {"id", "sourceId", "name", "kind", "media", "licence", "detail", "sizeBytes", "inLibrary"}
    assert [c_[0] for c_ in t.calls] == ["get_json"]  # a material search asks for textures only
    # words match tags too; most downloaded first
    assert [r.id for r in c.search("floor", "material")] == ["oak_planks", "travertine_slab"]
    assert [(r.id, r.kind) for r in c.search("oak", "asset")] == [("studio_small_03", "asset")]
    assert [r.id for r in c.search(["indoor"])] == ["studio_small_03", "potted_fig"]
    assert c.search("nothing-like-this") == []


def test_polyhaven_search_sends_only_the_kind_not_the_words() -> None:
    t = ph_transport()
    PolyHavenConnector(t).search("secret client name", "asset")
    assert all("secret" not in url for _, url in t.calls)


def test_polyhaven_downloads_a_texture(tmp_path: Path) -> None:
    got = PolyHavenConnector(ph_transport()).download("travertine_slab", tmp_path / "t")
    assert sorted(p.name for p in got.files) == ["travertine_slab_diff_1k.jpg", "travertine_slab_nor_gl_1k.png", "travertine_slab_rough_1k.jpg"]
    assert (tmp_path / "t" / "travertine_slab_diff_1k.jpg").read_bytes() == b"diff-bytes"
    assert (got.licence, got.source_url, got.author) == ("CC0", "https://polyhaven.com/a/travertine_slab", "A Maker, A Helper")


def test_polyhaven_downloads_an_hdri_and_a_model_with_its_textures(tmp_path: Path) -> None:
    c = PolyHavenConnector(ph_transport())
    hdri = c.download("studio_small_03", tmp_path / "h")
    assert [p.name for p in hdri.files] == ["studio_small_03_1k.hdr"]
    model = c.download("potted_fig", tmp_path / "m")
    assert sorted(str(p.relative_to(tmp_path / "m")) for p in model.files) == ["potted_fig_1k.gltf", "textures/potted_fig_diff_1k.jpg"]
    assert model.to_dict()["author"] == "D Maker"


def test_polyhaven_refuses_what_it_should(tmp_path: Path) -> None:
    c = PolyHavenConnector(ph_transport())
    with pytest.raises(ConnectorError) as damaged:
        c.download("bad_md5", tmp_path / "a")
    assert damaged.value.code == "file-damaged"
    assert not (tmp_path / "a" / "bad_md5_1k.hdr").exists()
    with pytest.raises(ConnectorError) as evil:
        c.download("evil_path", tmp_path / "b")
    assert evil.value.code == "source-bad-answer"
    assert not (tmp_path.parent / "escape.jpg").exists()
    with pytest.raises(ConnectorError) as host:
        c.download("wrong_host", tmp_path / "c")
    assert host.value.code == "host-not-allowed"
    with pytest.raises(ConnectorError) as res:
        c.download("travertine_slab", tmp_path / "d", resolution="16k")
    assert res.value.code == "not-offered"
    with pytest.raises(ConnectorError) as name:
        c.download("../x", tmp_path / "e")
    assert name.value.code == "bad-request"
    with pytest.raises(ConnectorError):
        c.search("x", "scene")  # type: ignore[arg-type]


# ambientCG

def test_ambientcg_search() -> None:
    c = AmbientCgConnector(acg_transport())
    found = c.search("Concrete", "material")
    assert [r.id for r in found] == ["Concrete034", "Rock051"]
    first = found[0]
    assert (first.source_id, first.kind, first.licence, first.name) == ("ambientcg", "material", "CC0", "Concrete 034")
    assert first.size_bytes == len(b"PK-fake-zip-bytes")
    assert first.media == {"src": "https://ambientcg.com/p/Concrete034_256.jpg", "alt": "Concrete 034"}
    assert found[1].size_bytes == 5000  # no 1K-JPG: the smallest zip listed
    assert [(r.id, r.kind) for r in c.search("plant", "asset")] == [("PottedPlant001", "asset")]


def test_ambientcg_download(tmp_path: Path) -> None:
    got = AmbientCgConnector(acg_transport()).download("Concrete034", tmp_path / "x")
    assert [p.name for p in got.files] == ["Concrete034_1K-JPG.zip"]
    assert got.files[0].read_bytes() == b"PK-fake-zip-bytes"
    assert (got.licence, got.source_url, got.author) == ("CC0", "https://ambientcg.com/view?id=Concrete034", None)
    assert "author" not in got.to_dict()


def test_ambientcg_refuses_what_it_should(tmp_path: Path) -> None:
    c = AmbientCgConnector(acg_transport())
    with pytest.raises(ConnectorError) as host:
        c.download("Fake", tmp_path / "a")
    assert host.value.code == "host-not-allowed"
    with pytest.raises(ConnectorError) as size:
        c.download("Size", tmp_path / "b")
    assert size.value.code == "file-damaged"
    assert not (tmp_path / "b" / "Size_1K-JPG.zip").exists()
    with pytest.raises(ConnectorError) as gone:
        c.download("Gone", tmp_path / "c")
    assert gone.value.code == "not-found"
    with pytest.raises(ConnectorError) as name:
        c.download("../x", tmp_path / "d")
    assert name.value.code == "bad-request"


# transports

def test_the_fixture_transport_raises_on_anything_else_and_records_calls(tmp_path: Path) -> None:
    t = FixtureTransport({"https://a.example/x": FIX / "acg_id_Gone.json"})
    assert t.get_json("https://a.example/x")["numberOfResults"] == 0
    with pytest.raises(ConnectorError):
        t.get_json("https://a.example/y")
    with pytest.raises(ConnectorError):
        t.download("https://a.example/z", tmp_path / "z")
    assert t.calls == [("get_json", "https://a.example/x"), ("get_json", "https://a.example/y"), ("download", "https://a.example/z")]


def test_the_real_transport_refuses_a_host_not_on_its_list_without_connecting(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def never(*_a: object, **_k: object) -> None:
        raise AssertionError("a connection was tried")

    monkeypatch.setattr(socket.socket, "connect", never)
    monkeypatch.setattr(socket, "getaddrinfo", never)
    t = UrllibTransport(polyhaven.ALLOWED_HOSTS)
    for url in ("https://evil.example.com/a.json", "https://ambientcg.com/api", "http://api.polyhaven.com/assets",
                "https://api.polyhaven.com.evil.example/assets", "https://127.0.0.1:9/x"):
        with pytest.raises(ConnectorError) as e:
            t.get_json(url)
        assert e.value.code == "host-not-allowed"
    with pytest.raises(ConnectorError):
        t.download("https://evil.example.com/a.bin", tmp_path / "a.bin")
    assert not (tmp_path / "a.bin").exists()
    assert t.timeout == 30
    t.check_url("https://dl.polyhaven.org/file/x")  # a listed host passes the check


def test_the_connectors_lists_hold_only_their_own_hosts() -> None:
    assert all("polyhaven" in h for h in polyhaven.ALLOWED_HOSTS)
    assert "ambientcg.com" in ambientcg.ALLOWED_HOSTS
    assert not set(polyhaven.ALLOWED_HOSTS) & set(ambientcg.ALLOWED_HOSTS)


def test_every_fixture_is_json() -> None:
    for f in FIX.glob("*.json"):
        json.loads(f.read_text(encoding="utf-8"))
