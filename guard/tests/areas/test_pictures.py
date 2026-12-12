"""The pictures area (areas/pictures.py): a Finish only from a real render, Quotes at the Guard's prices, the picture
made through the picture service adapter when its Quote is accepted, the Concept mark on every saved Concept, the
preservation check on a Finish, keeping a Finish as a Concept, waiting orders across a restart, and the size rule for a
picture sent to the AI."""

from __future__ import annotations

import io
import random
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from sthyra_guard.adapters import picture_provider as provider_module
from sthyra_guard.adapters.picture_provider import ConnectorPictureProvider, PictureMade, PictureOrder
from sthyra_guard.areas import pictures as pictures_area
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin.picture_provider import StandInPictureProvider
from sthyra_guard.world import create_world, load_guard

NOW = "2026-12-09T10:00:00.000Z"


@pytest.fixture
def k(config: GuardConfig) -> GuardKernel:
    return create_world(config, clock=FixedClock.at(NOW), options={"now": NOW})


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def source(k: GuardKernel, kind: str, project_id: str = "veranza", file_name: str | None = None) -> dict[str, Any]:
    return next(s for s in call(k, "pictures.sources", project_id) if s["kind"] == kind and (file_name is None or s["fileName"] == file_name))


def make(k: GuardKernel, src: dict[str, Any], label: str, instruction: str, connector: str = "higgsfield", project_id: str = "veranza") -> Any:
    return call(k, "pictures.make", project_id, {"sourceId": src["id"], "label": label, "instruction": instruction, "connectorId": connector})


def accept(k: GuardKernel, quote_id: str) -> dict[str, Any]:
    """What accepting the Quote runs for the area (decisions.acceptQuote calls the same `k.quote_ran` entry)."""
    quote = dict(k.quote_of(quote_id))
    with k.lock:
        k.quote_ran[quote_id](quote)
    return next(p for p in call(k, "pictures.list", quote["projectId"]) if p["madeNote"]["date"] == NOW and p["title"] == quote["label"])


def own_file(k: GuardKernel, picture: dict[str, Any]) -> Path:
    src = picture["media"]["src"]
    assert src.startswith(pictures_area.MEDIA_SCHEME)
    return k.config.media_dir.joinpath(*src[len(pictures_area.MEDIA_SCHEME) :].split("/"))


def corner(path: Path) -> Image.Image:
    with Image.open(path) as img:
        return img.convert("RGB").crop((img.width - 120, img.height - 50, img.width, img.height))


# ---------------------------------------------------------------- sources and refusals
def test_sources_of_the_world(k: GuardKernel) -> None:
    sources = call(k, "pictures.sources", "veranza")
    assert [s["kind"] for s in sources].count("render") == 5
    assert [s["kind"] for s in sources].count("viewport-grab") == 2
    assert set(sources[0]) == {"id", "kind", "title", "camera", "fileName", "media"}
    assert call(k, "pictures.sources", "cedar") == []
    assert refused(k, "pictures.sources", "nowhere").code == "not-found"


def test_a_finish_from_a_grab_is_refused_without_a_quote(k: GuardKernel) -> None:
    quotes = len(k.state["quotes"])
    out = make(k, source(k, "viewport-grab"), "finish", "Warm dusk light.")
    assert out == {"status": "refused", "refusal": {"code": "finish-needs-render", "reason": pictures_area.FINISH_NEEDS_RENDER, "objectNames": []}}
    assert len(k.state["quotes"]) == quotes
    entry = call(k, "history.list", "veranza")[0]
    assert (entry["kind"], entry["role"], entry["level"]) == ("refusal", "visualisation", "add")


def test_refusals_of_make(k: GuardKernel) -> None:
    render = source(k, "render")
    assert refused(k, "pictures.make", "veranza", {"sourceId": render["id"], "label": "finish", "instruction": "  ", "connectorId": "higgsfield"}).code == "invalid-input"
    error = refused(k, "pictures.make", "veranza", {"sourceId": "src-none", "label": "finish", "instruction": "x", "connectorId": "higgsfield"})
    assert (error.code, error.message) == ("not-found", "There is no render or viewport grab src-none in Trifecta Veranza.")
    assert make(k, source(k, "render", "birchfield"), "finish", "Dusk.", project_id="birchfield")["refusal"]["code"] == "nda"
    assert make(k, render, "finish", "Dusk.", connector="runway")["refusal"]["code"] == "connector-unavailable"
    # A label with no price in the Guard's table gives the paid step no amount, so the request cannot be read.
    with pytest.raises(GuardError) as caught:
        make(k, render, "other", "Dusk.")
    assert caught.value.code == "invalid-input"


# ---------------------------------------------------------------- making a picture
def test_a_concept_is_quoted_at_45_cents_and_saved_only_with_its_mark(k: GuardKernel) -> None:
    grab = source(k, "viewport-grab")
    out = make(k, grab, "concept", "A pencil sketch of the arrival court.")
    assert out["status"] == "quoted"
    assert k.quote_of(out["quoteId"])["amountCents"] == 45
    before = len(call(k, "pictures.list", "veranza"))
    made = accept(k, out["quoteId"])
    assert len(call(k, "pictures.list", "veranza")) == before + 1
    assert (made["label"], made["watermarked"], made["canSendToClient"]) == ("concept", True, False)
    assert made["cannotSendReason"] == "A Concept can never be delivered to a client."
    assert made["madeNote"] == {
        "sourceRender": "Viewport grab: Grab_C03_viewport.png",
        "service": "Higgsfield",
        "model": "Sketch",
        "instruction": "A pencil sketch of the arrival court.",
        "costCents": 45,
        "date": NOW,
    }
    kept = own_file(k, made)
    assert kept.is_file() and kept.parent == k.config.media_dir / "pictures"
    # The mark is in the corner, and the unmarked picture is not kept anywhere.
    unmarked = Image.open(io.BytesIO(kept.read_bytes()))
    assert not list((k.config.media_dir / "pictures").glob("*-made.png"))
    stand_in = provider_module.picture_provider_for(k)
    assert isinstance(stand_in, StandInPictureProvider) and stand_in.made[-1].label == "concept"
    assert unmarked.size == (640, 360)
    assert corner(kept).getextrema() != ((0, 0), (0, 0), (0, 0))
    assert refused(k, "pictures.sendToClient", made["id"]).code == "concept-not-deliverable"
    assert "orders" in k.state["areas"]["pictures"] and out["quoteId"] not in k.state["areas"]["pictures"]["orders"]


def test_a_finish_whose_outlines_moved_is_flagged_and_can_be_kept_as_a_concept(k: GuardKernel) -> None:
    flagged = source(k, "render", file_name="C04_Day_v14.exr")
    out = make(k, flagged, "finish", "Dawn mist.")
    assert k.quote_of(out["quoteId"])["amountCents"] == 60
    made = accept(k, out["quoteId"])
    assert (made["label"], made["preservationFlag"], made["canSendToClient"]) == ("finish", pictures_area.OUTLINES_MOVED, True)
    assert made["madeNote"]["model"] == "Relight" and made["madeNote"]["sourceRender"] == "C04_Day_v14.exr"
    finish_file = own_file(k, made)
    finish_corner = corner(finish_file)

    history = len(call(k, "history.list", "veranza"))
    concept = call(k, "pictures.relabelAsConcept", made["id"])
    assert (concept["label"], concept["watermarked"], concept["canSendToClient"], concept["preservationFlag"]) == ("concept", True, False, None)
    marked = own_file(k, concept)
    assert marked != finish_file and marked.is_file() and not finish_file.exists()
    assert corner(marked).tobytes() != finish_corner.tobytes()
    assert len(call(k, "history.list", "veranza")) == history + 1
    assert refused(k, "pictures.sendToClient", made["id"]).code == "concept-not-deliverable"


def test_a_finish_whose_outlines_hold_is_not_flagged(k: GuardKernel) -> None:
    plain = source(k, "render", file_name="C01_Day_v14.exr")
    made = accept(k, make(k, plain, "finish", "Plain relight.")["quoteId"])
    assert made["preservationFlag"] is None and made["canSendToClient"] is True
    assert own_file(k, made).is_file()
    # The source is the stand-in's picture of the render, drawn once and never changed.
    drawn = k.config.media_dir / "pictures" / "sources" / "src-vz-c01.png"
    assert drawn.is_file()


def test_relabel_rules(k: GuardKernel) -> None:
    assert refused(k, "pictures.relabelAsConcept", "pic-vz-10").code == "invalid-state"
    world = call(k, "pictures.relabelAsConcept", "pic-vz-08")
    assert world["label"] == "concept" and world["media"]["src"].startswith("sample-media/")
    assert refused(k, "pictures.relabelAsConcept", "pic-vz-08").code == "invalid-state"
    assert refused(k, "pictures.relabelAsConcept", "pic-none").code == "not-found"


def test_a_picture_the_service_could_not_make_leaves_nothing(k: GuardKernel) -> None:
    class Broken(StandInPictureProvider):
        def make(self, order: PictureOrder) -> PictureMade:
            order.dest.parent.mkdir(parents=True, exist_ok=True)
            order.dest.write_bytes(b"half")
            raise GuardError("connector-unavailable", "The service did not answer.")

    out = make(k, source(k, "render"), "finish", "Dusk.")
    k.runtime[provider_module.RUNTIME_KEY] = Broken(k.config.media_dir)
    before = len(k.state["pictures"])
    with pytest.raises(GuardError):
        accept(k, out["quoteId"])
    assert len(k.state["pictures"]) == before
    assert not list((k.config.media_dir / "pictures").glob("*-made.png"))
    assert out["quoteId"] in k.state["areas"]["pictures"]["orders"]


# ---------------------------------------------------------------- the carrier, not connected yet
def test_with_no_picture_service_nothing_is_quoted(k: GuardKernel) -> None:
    k.runtime[provider_module.RUNTIME_KEY] = ConnectorPictureProvider()
    quotes = len(k.state["quotes"])
    out = make(k, source(k, "render"), "finish", "Dusk.")
    assert out["status"] == "refused"
    assert out["refusal"] == {"code": "connector-unavailable", "reason": "Higgsfield cannot make pictures for Sthyra OS yet. Nothing was quoted or spent.", "objectNames": []}
    assert len(k.state["quotes"]) == quotes
    assert call(k, "history.list", "veranza")[0]["summary"] == out["refusal"]["reason"]
    order = PictureOrder("higgsfield", "Higgsfield", "finish", "x", {}, Path("a.png"), Path("b.png"))
    with pytest.raises(GuardError) as caught:
        ConnectorPictureProvider().make(order)
    assert caught.value.code == "connector-unavailable"


def test_the_carrier_starts_with_no_sources(k: GuardKernel) -> None:
    del k.state["areas"]["pictures"]
    k.config.mode = "carrier"
    k.runtime.pop(provider_module.RUNTIME_KEY, None)
    assert call(k, "pictures.sources", "veranza") == []
    assert isinstance(provider_module.picture_provider_for(k), ConnectorPictureProvider)


# ---------------------------------------------------------------- a waiting order across a restart
def test_a_waiting_picture_is_made_after_a_restart(k: GuardKernel) -> None:
    out = make(k, source(k, "viewport-grab"), "concept", "After the restart.")
    k.persist()
    again = load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert out["quoteId"] in again.quote_ran
    made = accept(again, out["quoteId"])
    assert made["madeNote"]["instruction"] == "After the restart." and made["watermarked"] is True
    assert own_file(again, made).is_file()


def test_an_order_whose_quote_is_no_longer_waiting_is_dropped_on_load(k: GuardKernel) -> None:
    out = make(k, source(k, "render"), "finish", "Declined.")
    k.quote_of(out["quoteId"])["state"] = "declined"
    k.persist()
    again = load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert out["quoteId"] not in again.quote_ran
    assert again.state["areas"]["pictures"]["orders"] == {}


# ---------------------------------------------------------------- the size rule for the AI
def _png(width: int, height: int, *, noise: bool = False) -> bytes:
    img = Image.new("RGB", (width, height), (120, 140, 160))
    if noise:
        rng = random.Random(7)
        img = Image.frombytes("RGB", (width, height), bytes(rng.getrandbits(8) for _ in range(width * height * 3)))
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


def test_a_picture_that_fits_goes_as_it_is() -> None:
    data = _png(640, 360)
    assert pictures_area.fit_for_model(data, "image/png") == (data, "image/png")


def test_a_large_picture_is_scaled_to_the_models_long_side() -> None:
    fitted = pictures_area.fit_for_model(_png(4000, 2250), "image/png")
    assert fitted is not None
    data, mime = fitted
    with Image.open(io.BytesIO(data)) as img:
        assert img.size == (1568, 882)
    assert mime == "image/png"


def test_a_heavy_picture_becomes_a_jpeg_under_the_limit() -> None:
    heavy = _png(1500, 1400, noise=True)
    assert len(heavy) > pictures_area.MODEL_MAX_BYTES
    fitted = pictures_area.fit_for_model(heavy, "image/png")
    assert fitted is not None
    data, mime = fitted
    assert mime == "image/jpeg" and len(data) <= pictures_area.MODEL_MAX_BYTES


def test_an_unreadable_picture_is_not_sent() -> None:
    assert pictures_area.fit_for_model(b"not a picture", "image/png") is None
