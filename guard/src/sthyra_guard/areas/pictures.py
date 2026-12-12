"""Pictures, on member `pictures`: what a picture can be made from, making a Finish or a Concept through a Quote, and
keeping a Finish whose outlines moved as a Concept. No method turns a Concept into a Finish.

A port of app/src/guard/sample/areas/pictures.ts (`pictures.list` and `sendToClient` are core/studio.py's). The rules,
order of operations, ids and sentences are the sample's: a Finish never starts from a viewport grab; the price is the
Guard's own (`PICTURE_PRICES`); NDA, the Connector and the cap are checked by `k.quote` on the submit path.

What real infrastructure changes:
- The picture is made by the picture service (adapters/picture_provider.py) when its Quote is accepted, from the
  source picture on disk, into the Guard's media folder (`pictures/`). A Concept is saved only with the Concept mark
  (`pictures.watermark.apply`); the unmarked picture is not kept. A Finish from a render is compared with that render
  (`pictures.preservation.compare`) and flagged when its outlines moved; the person may then keep it as a Concept,
  which marks it the same way. The picture's `media` is the Guard's file (`sthyra-media://guard/pictures/…`).
- A picture still waiting on its Quote is kept in the area's data (`orders`), so accepting the Quote after the Guard
  restarted still makes it (`k.quote_ran` is memory only).
- When the picture service cannot be asked at all (with the carrier, until its key and calls exist), `make` is refused
  `connector-unavailable` before any Quote, with a History entry, so nothing is quoted that cannot be made.

Departure: the flag on a Finish whose outlines moved says so in general words, "The outlines moved against the source
render. …", since the Guard measures the outlines; the sample's sentence named the tower B crown of its one flagged
source.

`fit_for_model` is the size rule for a picture a Look made before it goes to the AI (C7, Cloud Allowed only); the MCP
picture rule (core/ceilings.py) calls it on every picture it sends.
"""

from __future__ import annotations

import io
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final

from PIL import Image

from ..adapters.picture_provider import PictureOrder, picture_provider_for
from ..core.studio import CONCEPT_REASON
from ..core.text import js_string, js_trim
from ..errors import GuardError
from ..pictures import preservation, watermark
from ..registry import LOAD_ORDER, on_load, rpc

if TYPE_CHECKING:
    from ..kernel import GuardKernel

FINISH_NEEDS_RENDER = "A Finish starts from a real render. A picture made from a viewport grab is a Concept."

# What the Guard writes on a Finish whose outlines moved against its source render.
OUTLINES_MOVED = "The outlines moved against the source render. Compare it with the source before sending, or keep it as a Concept instead."

# Prices come from the Guard, in cents.
PICTURE_PRICES: Final[dict[str, int]] = {"finish": 60, "concept": 45}

# The Guard's own pictures, under its media folder, as the app's screens address them (C2 /media/).
MEDIA_SCHEME = "sthyra-media://guard/"
PICTURES_FOLDER = "pictures"
_OWN_PICTURE = re.compile(r"^pictures/[A-Za-z0-9_.-]+\.png$")

NO_SOURCE_PICTURE = "The source picture is not on this workstation, so no picture was made."
UNMARKABLE = "The Concept mark could not be written, so no picture was made."
UNCHECKABLE = "The Finish could not be compared with its source render, so no picture was made."


def unavailable_reason(connector_name: str) -> str:
    return f"{connector_name} cannot make pictures for Sthyra OS yet. Nothing was quoted or spent."


def _area(k: GuardKernel) -> dict[str, Any]:
    def seed() -> dict[str, Any]:
        sources: list[dict[str, Any]] = []
        if k.config.uses_stand_in:
            from ..standin.film_apps import world_area

            sources = list((world_area(k, "pictures") or {}).get("sources") or [])
        return {"sources": sources}

    area = k.area("pictures", seed)
    area.setdefault("orders", {})
    return area


def _view(source: dict[str, Any]) -> dict[str, Any]:
    return {name: source.get(name) for name in ("id", "kind", "title", "camera", "fileName", "media")}


def _connector_name(k: GuardKernel, connector_id: Any) -> str:
    connector = next((c for c in k.state["connectors"] if c.get("id") == connector_id), None)
    return connector["name"] if connector is not None else js_string(connector_id)


# ---------------------------------------------------------------- the Guard's picture files
def _own_file(k: GuardKernel, media: Any) -> Path | None:
    """The Guard's own file behind a picture's media, when it is one; None for anything else (the world's pictures)."""
    src = media.get("src") if isinstance(media, dict) else None
    if not isinstance(src, str) or not src.startswith(MEDIA_SCHEME):
        return None
    rest = src[len(MEDIA_SCHEME) :]
    if not _OWN_PICTURE.match(rest):
        return None
    path = k.config.media_dir.joinpath(*rest.split("/"))
    return path if path.is_file() else None


def _media_of(path: Path, alt: str) -> dict[str, str]:
    return {"src": f"{MEDIA_SCHEME}{PICTURES_FOLDER}/{path.name}", "alt": alt}


def _source_file(k: GuardKernel, source: dict[str, Any]) -> Path | None:
    """The source picture on disk: a render or grab the Guard keeps, else the one the picture service supplies."""
    own = _own_file(k, source.get("media"))
    if own is not None:
        return own
    return picture_provider_for(k).source_file(source)


def _remove(*paths: Path) -> None:
    for path in paths:
        try:
            path.unlink()
        except FileNotFoundError:
            pass


def _mark(made: Path, dest: Path) -> Path:
    """The Concept mark on a copy at `dest`; the unmarked picture is not kept."""
    try:
        watermark.apply(made, dest)
    except (OSError, ValueError):
        _remove(dest)
        raise GuardError("invalid-state", UNMARKABLE) from None
    _remove(made)
    return dest


def _make_files(k: GuardKernel, picture_id: str, source: dict[str, Any], label: str, instruction: str, quote: dict[str, Any]) -> tuple[Path, str | None, str | None]:
    """Asks the picture service for the picture, then marks a Concept or checks a Finish. Answers the file kept, the
    model, and the preservation flag. Leaves no file behind when anything fails."""
    source_path = _source_file(k, source)
    if source_path is None:
        k.fail("invalid-state", NO_SOURCE_PICTURE)
    folder = k.config.media_dir / PICTURES_FOLDER
    made_path = folder / f"{picture_id}-made.png"
    kept = folder / f"{picture_id}.png"
    order = PictureOrder(
        connector_id=quote["connectorId"],
        connector_name=quote["connectorName"],
        label=label,
        instruction=instruction,
        source=dict(source),
        source_path=source_path,
        dest=made_path,
    )
    try:
        made = picture_provider_for(k).make(order)
    except BaseException:
        _remove(made_path)
        raise
    flag = None
    if label == "concept":
        _mark(made.file, kept)
    else:
        if source.get("kind") == "render":
            try:
                moved = preservation.compare(source_path, made.file)["moved"]
            except (OSError, ValueError):
                _remove(made.file)
                raise GuardError("invalid-state", UNCHECKABLE) from None
            flag = OUTLINES_MOVED if moved else None
        made.file.replace(kept)
    return kept, made.model, flag


def _ran(k: GuardKernel, project_id: str, source_id: str, label: str, instruction: str) -> Any:
    """What happens when the picture's Quote is accepted: the picture is made, marked or checked, and listed."""

    def on_ran(quote: dict[str, Any]) -> None:
        area = _area(k)
        src = next((s for s in area["sources"] if s["id"] == source_id and s["projectId"] == project_id), None)
        if src is None:
            k.fail("not-found", f"There is no render or viewport grab {js_string(source_id)} in {k.project(project_id)['name']}.")
        concept = label == "concept"
        word = "Finish" if label == "finish" else "Concept"
        from_ = f"camera {src['camera']}" if src.get("camera") else src["title"]
        picture_id = k.store.next_id("other", "pic")
        kept, model, flag = _make_files(k, picture_id, src, label, instruction, quote)
        picture = {
            "id": picture_id,
            "projectId": project_id,
            "label": label,
            "title": f"{word} of {from_}",
            "camera": src.get("camera"),
            "media": _media_of(kept, f"{word} of {from_}"),
            "madeNote": {
                "sourceRender": src["fileName"] if src["kind"] == "render" else f"Viewport grab: {src['fileName']}",
                "service": quote["connectorName"],
                "model": model,
                "instruction": instruction,
                "costCents": quote["amountCents"],
                "date": k.now(),
            },
            "watermarked": concept,
            "preservationFlag": None if concept else flag,
            "canSendToClient": not concept,
            "cannotSendReason": CONCEPT_REASON if concept else None,
            "sentToClientAt": None,
        }
        k.state["pictures"].insert(0, picture)
        # Made: the order is done. Until here a failure leaves it waiting with its Quote.
        area["orders"].pop(quote["id"], None)
        k.store.emit(["pictures"], project_id)

    return on_ran


@on_load(LOAD_ORDER["pictures"])
def restore_orders(k: GuardKernel) -> None:
    """Pictures still waiting on their Quote are made when it is accepted, after a restart as before it."""
    area = k.state.get("areas", {}).get("pictures")
    if not area or not area.get("orders"):
        return
    waiting = {q["id"] for q in k.state["quotes"] if q.get("state") == "awaiting"}
    for quote_id, order in list(area["orders"].items()):
        if quote_id not in waiting:
            del area["orders"][quote_id]
        elif quote_id not in k.quote_ran:
            k.quote_ran[quote_id] = _ran(k, order["projectId"], order["sourceId"], order["label"], order["instruction"])


# ---------------------------------------------------------------- the methods
@rpc("pictures.sources")
def pictures_sources(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return [_view(s) for s in _area(k)["sources"] if s["projectId"] == project_id]

    return k.reply(answer)


@rpc("pictures.make")
def pictures_make(k: GuardKernel, project_id: Any, input: Any = None) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        given = input if isinstance(input, dict) else {}
        source = next((s for s in _area(k)["sources"] if s["id"] == given.get("sourceId") and s["projectId"] == project_id), None)
        if source is None:
            k.fail("not-found", f"There is no render or viewport grab {js_string(given.get('sourceId'))} in {project['name']}.")
        given_instruction = given.get("instruction")
        instruction = js_trim(given_instruction) if isinstance(given_instruction, str) else ""
        if not instruction:
            k.fail("invalid-input", "Write the instruction.")

        label = given.get("label")
        person = k.person()
        # A Finish keeps the architecture of a real render, so it never starts from a grab.
        if label == "finish" and source["kind"] == "viewport-grab":
            refusal = {"code": "finish-needs-render", "reason": FINISH_NEEDS_RENDER, "objectNames": []}
            k.store.append_history(
                {"projectId": project_id, "kind": "refusal", "summary": FINISH_NEEDS_RENDER, "person": person["name"], "role": "visualisation", "level": "add"}
            )
            k.store.emit(["history"], project_id)
            return {"status": "refused", "refusal": refusal}

        connector_id = given.get("connectorId")
        if not picture_provider_for(k).ready(connector_id):
            reason = unavailable_reason(_connector_name(k, connector_id))
            refusal = {"code": "connector-unavailable", "reason": reason, "objectNames": []}
            k.store.append_history(
                {"projectId": project_id, "kind": "refusal", "summary": reason, "person": person["name"], "role": "visualisation", "level": "add"}
            )
            k.store.emit(["history"], project_id)
            return {"status": "refused", "refusal": refusal}

        word = "Finish" if label == "finish" else "Concept"
        from_ = f"camera {source['camera']}" if source.get("camera") else source["title"]
        outcome = k.quote(
            {
                "projectId": project_id,
                "role": "visualisation",
                "label": f"{word} of {from_}",
                "connectorId": connector_id,
                "amountCents": PICTURE_PRICES.get(label) if isinstance(label, str) else None,
                "sendsPicture": True,
                "onRan": _ran(k, project_id, source["id"], label, instruction),
            }
        )
        if outcome["status"] == "quoted":
            _area(k)["orders"][outcome["quoteId"]] = {"projectId": project_id, "sourceId": source["id"], "label": label, "instruction": instruction}
        return outcome

    return k.reply(answer)


@rpc("pictures.relabelAsConcept")
def pictures_relabel_as_concept(k: GuardKernel, picture_id: Any) -> Any:
    def answer() -> Any:
        p = next((x for x in k.state["pictures"] if x["id"] == picture_id), None)
        if p is None:
            k.fail("not-found", f"There is no picture {js_string(picture_id)}.")
        k.require_not_archived(p["projectId"])
        if p["label"] != "finish":
            k.fail("invalid-state", f'"{p["title"]}" is not a Finish. Only a Finish can be kept as a Concept.')
        # A picture the Guard made gets the Concept mark on its file before it is called a Concept.
        own = _own_file(k, p.get("media"))
        if own is not None:
            marked = _mark(own, own.with_name(f"{own.stem}-concept.png"))
            p["media"] = _media_of(marked, js_string((p.get("media") or {}).get("alt")))
        p["label"] = "concept"
        p["watermarked"] = True
        p["canSendToClient"] = False
        p["cannotSendReason"] = CONCEPT_REASON
        p["preservationFlag"] = None
        k.store.append_history(
            {
                "projectId": p["projectId"],
                "kind": "request",
                "summary": f'Kept "{p["title"]}" as a Concept instead of a Finish. It is watermarked and can never go to a client.',
                "person": k.person()["name"],
            }
        )
        k.store.emit(["pictures", "history"], p["projectId"])
        return p

    return k.reply(answer)


# ---------------------------------------------------------------- the size rule for a picture sent to the AI
# The largest picture the model reads without scaling it down itself, on its long side, and the most one picture may
# weigh. A larger region render or viewport grab is made smaller here before it is sent.
# [key] C7: confirm both limits against the live model with the studio key (Anthropic documents 1568 px and 5 MB).
MODEL_LONG_SIDE: Final = 1568
MODEL_MAX_BYTES: Final = 5 * 1024 * 1024
_FORMATS: Final[dict[str, str]] = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP", "image/gif": "GIF"}


def _encode(image: Image.Image, fmt: str, quality: int) -> bytes:
    out = io.BytesIO()
    if fmt == "JPEG":
        image.convert("RGB").save(out, format="JPEG", quality=quality, optimize=True)
    elif fmt == "PNG":
        image.save(out, format="PNG", optimize=True)
    else:
        image.save(out, format=fmt)
    return out.getvalue()


def fit_for_model(data: bytes, mime_type: str) -> tuple[bytes, str] | None:
    """A picture made small enough for the model: as it is when it already fits, else scaled so its long side is at
    most `MODEL_LONG_SIDE` and re-encoded (as a JPEG when a PNG would still weigh more than `MODEL_MAX_BYTES`).
    Answers (bytes, MIME type), or None when the picture cannot be read."""
    try:
        with Image.open(io.BytesIO(data)) as opened:
            opened.load()
            image = opened.copy()
    except (OSError, ValueError, Image.DecompressionBombError):
        return None
    fmt = _FORMATS.get(mime_type)
    if fmt is None:
        return None
    if max(image.size) <= MODEL_LONG_SIDE and len(data) <= MODEL_MAX_BYTES:
        return data, mime_type
    if max(image.size) > MODEL_LONG_SIDE:
        image.thumbnail((MODEL_LONG_SIDE, MODEL_LONG_SIDE), Image.Resampling.LANCZOS)
    if fmt in ("PNG", "JPEG"):
        if image.mode not in ("RGB", "RGBA", "L", "LA"):
            image = image.convert("RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB")
        encoded = _encode(image, fmt, 90)
        if len(encoded) <= MODEL_MAX_BYTES:
            return encoded, mime_type
    else:
        image = image.convert("RGB")
    # Still too heavy, or a format that cannot be re-encoded smaller: a JPEG, at lower quality until it fits.
    for quality in (85, 75, 60, 45):
        encoded = _encode(image, "JPEG", quality)
        if len(encoded) <= MODEL_MAX_BYTES:
            return encoded, "image/jpeg"
    return None


__all__ = ["FINISH_NEEDS_RENDER", "MEDIA_SCHEME", "MODEL_LONG_SIDE", "MODEL_MAX_BYTES", "OUTLINES_MOVED", "PICTURE_PRICES", "fit_for_model"]
