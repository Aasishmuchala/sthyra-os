"""Shots, on member `shots`: client notes read into items per camera, render review, set consistency and a camera's
render versions. Reading notes is reading: no Change, nothing in the scene.

A port of app/src/guard/sample/areas/shots.ts (`shots.list`, `setStatus` and `resolveNote` are core/studio.py's). The
area's rules, order of operations, ids and sentences are the sample's.

Departures, because the Guard runs with the carrier too:
- Reading client notes, reviewing a render and measuring renders for set consistency are the Roles' work. In stand-in
  and test modes it comes from sthyra_guard.standin.role_work_shots, as in the sample; with the carrier `readNotes`,
  `requestReview` and `consistency` answer that the conversation does this work, after the area's own checks (the
  Project, an archived Project, empty notes, NDA). `sampleNotes` answers no text with the carrier.
- Earlier versions of a render show the Project's sample pictures only in stand-in and test modes.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from ..clock import iso_from_ms, ms_from_iso
from ..core.text import js_round, js_string, js_trim
from ..registry import rpc
from ..standin import role_work_shots as role_work

if TYPE_CHECKING:
    from ..kernel import GuardKernel

NDA_REVIEW = "On an NDA Project pictures are withheld from the AI, so a render review cannot run."
NOTES_IN_CONVERSATION = "Client notes are read into items in the conversation. Paste them there."
REVIEW_IN_CONVERSATION = "A render review is the Creative Director's work in the conversation. Ask for it there."
CONSISTENCY_IN_CONVERSATION = "Set consistency is measured in the conversation. Ask for it there."
DAY = 86_400_000

# How far from the set's median a measure may sit before it is out of line.
OUT_OF_LINE = {"exposureEv": 0.5, "whiteBalanceK": 500, "contrast": 0.08}

# Earlier versions of a render reuse the Project's own sample pictures, newest first after the latest.
EARLIER_PICTURES: dict[str, list[str]] = {
    "veranza": ["r02.jpg", "r04.jpg", "r01.jpg", "r03.jpg", "r05.jpg"],
    "alder": ["r08.jpg", "r09.jpg", "r07.jpg"],
    "birchfield": ["r11.jpg", "r10.jpg"],
}

_SCENE_VERSION = re.compile(r"^(.*)_v(\d+)\.max$", re.ASCII)


def _media(file: str, alt: str) -> dict[str, str]:
    return {"src": f"sample-media/{file}", "alt": alt}


def _scripted(k: GuardKernel) -> bool:
    """The Roles' work comes from the stand-in in stand-in and test modes only."""
    return bool(k.config.uses_stand_in)


def _area(k: GuardKernel) -> dict[str, Any]:
    return k.area("shots", lambda: {"intakes": [], "reviews": []})


def _shot(k: GuardKernel, shot_id: Any) -> dict[str, Any]:
    found = next((s for s in k.state["shots"] if s["id"] == shot_id), None)
    if found is None:
        k.fail("not-found", f"There is no shot {js_string(shot_id)}.")
    return found


def _book(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    return [s for s in k.state["shots"] if s["projectId"] == project_id]


def _intake_of(k: GuardKernel, intake_id: Any) -> dict[str, Any]:
    found = next((i for i in _area(k)["intakes"] if i["id"] == intake_id), None)
    if found is None:
        k.fail("not-found", f"There is no reading of client notes {js_string(intake_id)}.")
    return found


def _proposed_item(k: GuardKernel, intake: dict[str, Any], item_id: Any) -> dict[str, Any]:
    item = next((i for i in intake["items"] if i["id"] == item_id), None)
    if item is None:
        k.fail("not-found", f"There is no item {js_string(item_id)} in this reading.")
    if item["state"] != "proposed":
        k.fail("invalid-state", "This item was already accepted." if item["state"] == "accepted" else "This item was skipped.")
    return item


def _shot_for_camera(k: GuardKernel, project_id: str, camera: Any) -> dict[str, Any]:
    found = next((s for s in _book(k, project_id) if s["camera"] == camera), None)
    if found is None:
        k.fail("invalid-input", f"There is no camera {js_string(camera)} in this shot book. Choose one that is.")
    return found


def _median(values: list[float]) -> float:
    ordered = sorted(values)
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 == 1 else (ordered[mid - 1] + ordered[mid]) / 2


def _round(n: float, places: int) -> float:
    scale = 10**places
    return js_round(n * scale) / scale


def _whole(n: float) -> float:
    """A whole float as an int, so it is written as JavaScript writes it."""
    return int(n) if isinstance(n, float) and n.is_integer() else n


def consistency_of(k: GuardKernel, project_id: str) -> dict[str, Any]:
    """Each camera's measures and how far they sit from the set's median."""
    measured = role_work.measures(_book(k, project_id))
    med = {
        "exposureEv": _whole(_round(_median([m["exposureEv"] for m in measured]), 2)) if measured else 0,
        "whiteBalanceK": _whole(js_round(_median([m["whiteBalanceK"] for m in measured]))) if measured else 0,
        "contrast": _whole(_round(_median([m["contrast"] for m in measured]), 3)) if measured else 0,
    }
    cameras = []
    for m in measured:
        outliers: list[str] = []
        if len(measured) >= 2:
            if abs(m["exposureEv"] - med["exposureEv"]) > OUT_OF_LINE["exposureEv"]:
                outliers.append("Exposure")
            if abs(m["whiteBalanceK"] - med["whiteBalanceK"]) > OUT_OF_LINE["whiteBalanceK"]:
                outliers.append("White balance")
            if abs(m["contrast"] - med["contrast"]) > OUT_OF_LINE["contrast"]:
                outliers.append("Contrast")
        cameras.append({**m, "outliers": outliers})
    return {"measuredAt": k.now(), "median": med, "cameras": cameras}


# ---------------------------------------------------------------- client notes
@rpc("shots.sampleNotes")
def shots_sample_notes(k: GuardKernel) -> Any:
    return k.reply(lambda: role_work.SAMPLE_NOTES if _scripted(k) else "")


@rpc("shots.readNotes")
def shots_read_notes(k: GuardKernel, project_id: Any, input: Any = None) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        given = input if isinstance(input, dict) else {}
        text = given.get("text")
        body = role_work.normalise(text) if isinstance(text, str) else ""
        if not body:
            k.fail("invalid-input", "Paste the client’s notes first.")
        sent_by = given.get("from")
        sender = (js_trim(sent_by) if isinstance(sent_by, str) else "") or "Client"
        if not _scripted(k):
            k.fail("invalid-state", NOTES_IN_CONVERSATION)
        id = k.store.next_id("other", "intake")
        in_full, read = role_work.read_notes(k, project_id, body)
        intake = {
            "id": id,
            "projectId": project_id,
            "from": sender,
            "receivedAt": k.now(),
            "readInFull": in_full,
            "items": [{**item, "id": f"{id}-{i + 1}", "state": "proposed"} for i, item in enumerate(read)],
        }
        _area(k)["intakes"].insert(0, intake)
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "request",
                "summary": f"Read client notes from {sender} into {len(intake['items'])} items. Nothing in the scene changed.",
                "person": k.person()["name"],
                "role": "coordinator",
            }
        )
        k.touch(project["id"], f"Read client notes from {sender}")
        k.store.emit(["shots", "history"], project_id)
        return intake

    return k.reply(answer)


@rpc("shots.intake")
def shots_intake(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return [i for i in _area(k)["intakes"] if i["projectId"] == project_id]

    return k.reply(answer)


@rpc("shots.assignCamera")
def shots_assign_camera(k: GuardKernel, intake_id: Any, item_id: Any, camera: Any) -> Any:
    def answer() -> Any:
        intake = _intake_of(k, intake_id)
        k.require_not_archived(intake["projectId"])
        item = _proposed_item(k, intake, item_id)
        _shot_for_camera(k, intake["projectId"], camera)
        item["camera"] = camera
        k.store.emit(["shots"], intake["projectId"])
        return intake

    return k.reply(answer)


@rpc("shots.acceptItem")
def shots_accept_item(k: GuardKernel, intake_id: Any, item_id: Any) -> Any:
    def answer() -> Any:
        intake = _intake_of(k, intake_id)
        k.require_not_archived(intake["projectId"])
        item = _proposed_item(k, intake, item_id)
        if not item.get("camera"):
            k.fail("invalid-input", "Choose a camera first.")
        target = _shot_for_camera(k, intake["projectId"], item["camera"])
        note = {
            "id": k.store.next_id("other", "note"),
            "text": item["text"],
            "from": intake["from"],
            "receivedAt": intake["receivedAt"],
            "state": "open",
            "conflict": item["conflict"],
        }
        target["notes"].append(note)
        item["state"] = "accepted"
        k.store.emit(["shots"], intake["projectId"])
        return intake

    return k.reply(answer)


@rpc("shots.skipItem")
def shots_skip_item(k: GuardKernel, intake_id: Any, item_id: Any) -> Any:
    def answer() -> Any:
        intake = _intake_of(k, intake_id)
        k.require_not_archived(intake["projectId"])
        _proposed_item(k, intake, item_id)["state"] = "skipped"
        k.store.emit(["shots"], intake["projectId"])
        return intake

    return k.reply(answer)


# ---------------------------------------------------------------- render review
@rpc("shots.review")
def shots_review(k: GuardKernel, shot_id: Any) -> Any:
    def answer() -> Any:
        _shot(k, shot_id)
        return next((r for r in _area(k)["reviews"] if r["shotId"] == shot_id), None)

    return k.reply(answer)


@rpc("shots.requestReview")
def shots_request_review(k: GuardKernel, shot_id: Any) -> Any:
    def answer() -> Any:
        s = _shot(k, shot_id)
        if k.require_not_archived(s["projectId"])["setting"] == "nda":
            k.fail("nda", NDA_REVIEW)
        if not _scripted(k):
            k.fail("invalid-state", REVIEW_IN_CONVERSATION)
        id = k.store.next_id("other", "review")
        review = {
            "id": id,
            "shotId": shot_id,
            "reviewedAt": k.now(),
            "against": {
                "references": [e["name"] for e in k.state["explorer"] if e["projectId"] == s["projectId"] and e["section"] == "references"],
                "rules": sum(1 for r in k.state["rules"] if r["projectId"] == s["projectId"] and r["state"] == "confirmed"),
            },
            "notes": role_work.review_notes(k, s, id, consistency_of(k, s["projectId"])),
        }
        reviews = _area(k)["reviews"]
        at = next((i for i, r in enumerate(reviews) if r["shotId"] == shot_id), -1)
        if at >= 0:
            del reviews[at]
        reviews.insert(0, review)
        k.store.append_history(
            {
                "projectId": s["projectId"],
                "kind": "request",
                "summary": f"Render review of {s['camera']} by the Creative Director. Advice only; the Shot was not changed.",
                "person": k.person()["name"],
                "role": "creative-director",
            }
        )
        k.store.emit(["shots", "history"], s["projectId"])
        return review

    return k.reply(answer)


@rpc("shots.setReviewNoteState")
def shots_set_review_note_state(k: GuardKernel, review_id: Any, note_id: Any, state: Any) -> Any:
    def answer() -> Any:
        review = next((r for r in _area(k)["reviews"] if r["id"] == review_id), None)
        if review is None:
            k.fail("not-found", f"There is no review {js_string(review_id)}.")
        note = next((n for n in review["notes"] if n["id"] == note_id), None)
        if note is None:
            k.fail("not-found", f"There is no note {js_string(note_id)} in this review.")
        k.require_not_archived(_shot(k, review["shotId"])["projectId"])
        note["state"] = state
        k.store.emit(["shots"], _shot(k, review["shotId"])["projectId"])
        return review

    return k.reply(answer)


# ---------------------------------------------------------------- set consistency and render versions
@rpc("shots.consistency")
def shots_consistency(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        if not _scripted(k):
            k.fail("invalid-state", CONSISTENCY_IN_CONVERSATION)
        return consistency_of(k, project_id)

    return k.reply(answer)


@rpc("shots.renders")
def shots_renders(k: GuardKernel, shot_id: Any) -> Any:
    def answer() -> Any:
        s = _shot(k, shot_id)
        if not s.get("latestRender"):
            return []
        count = min(5, s["revisionRounds"] + 1)
        scene = _SCENE_VERSION.match(s["renderedFromScene"])
        stem = scene.group(1) if scene else re.sub(r"\.max$", "", s["renderedFromScene"])
        scene_version = int(scene.group(2)) if scene else None
        earlier = EARLIER_PICTURES.get(s["projectId"], []) if _scripted(k) else []
        latest_at = ms_from_iso(s["renderedAt"])
        out = []
        for back in range(count):
            version = count - back
            if scene_version is None:
                scene_file_name = s["renderedFromScene"]
            else:
                scene_file_name = f"{stem}_v{max(1, scene_version - back):02d}.max"
            file = earlier[(back - 1 + len(earlier)) % len(earlier)] if earlier else None
            if back == 0:
                media = s["latestRender"]
            else:
                media = _media(file, f"Camera {s['camera']}, version {version}") if file else None
            out.append(
                {
                    "version": version,
                    "fileName": f"{stem}_{s['camera']}_v{version:02d}.png",
                    "sceneFileName": scene_file_name,
                    "renderedAt": iso_from_ms(latest_at - back * 2 * DAY),
                    "media": media,
                }
            )
        return out

    return k.reply(answer)
