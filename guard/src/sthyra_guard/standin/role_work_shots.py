"""The Roles' work for the shots area in stand-in and test modes, on the world's data (data/shotsExtra.ts).

Reading client notes into items (the Coordinator), reviewing a render (the Creative Director) and measuring finished
renders for set consistency are the AI's work. With the carrier the conversation does it, and the shots area says so;
on the stand-in these functions do it as the sample does, so the area's rules around them run unchanged.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The sample notes, exactly as a client might paste them.
SAMPLE_NOTES = "\n".join(
    [
        "C01: the travertine reads too yellow, please cool it slightly.",
        "C03 - can the podium wall move out about 300 mm so the entrance feels wider?",
        "Camera 4: add two more trees by the water.",
        "C07: the dusk sky is too purple.",
        "The balcony railings look thin everywhere.",
        "C02 night view: lights in the lobby are too dim.",
    ]
)

SAMPLE_FROM = "Trifecta design team"

# The locked object the C03 line would move. The conflict is named only when it is locked in the Project.
SAMPLE_CONFLICT_OBJECT = "Podium_Wall_East"

SAMPLE_CONFLICT_TEXT = f"{SAMPLE_CONFLICT_OBJECT} is in the Locked Set. A person must unlock it in Rules before it can move."

# The reading of the sample notes, line by line. The conflict on the C03 line is added when the wall is locked.
SAMPLE_READING: list[dict[str, Any]] = [
    {
        "text": "C01: the travertine reads too yellow, please cool it slightly.",
        "camera": "C01",
        "workKind": "material",
        "conflict": None,
        "proposedStep": "Cool the travertine on the podium cladding slightly. Material Role, a Change for your approval.",
    },
    {
        "text": "C03 - can the podium wall move out about 300 mm so the entrance feels wider?",
        "camera": "C03",
        "workKind": "modelling",
        "conflict": None,
        "proposedStep": "Move Podium_Wall_East 300 mm out. Modelling Role, a Change for your approval.",
    },
    {
        "text": "Camera 4: add two more trees by the water.",
        "camera": "C04",
        "workKind": "landscape",
        "conflict": None,
        "proposedStep": "Plant two more trees along the water’s edge. Landscape Role, an Add.",
    },
    {
        "text": "C07: the dusk sky is too purple.",
        "camera": "C07",
        "workKind": "lighting",
        "conflict": None,
        "proposedStep": "Shift the dusk sky toward blue. Lighting Role, a Change for your approval.",
    },
    {
        "text": "The balcony railings look thin everywhere.",
        "camera": None,
        "workKind": "modelling",
        "conflict": None,
        "proposedStep": "Thicken the balcony railing profile. Modelling Role, a Change for your approval.",
    },
    {
        "text": "C02 night view: lights in the lobby are too dim.",
        "camera": "C02",
        "workKind": "lighting",
        "conflict": None,
        "proposedStep": "Raise the lobby lights. Lighting Role, a Change for your approval.",
    },
]

# What one finished render measures (mean exposure, white balance, contrast), keyed by Shot id. Veranza has three
# cameras out of line: C03 exposure, C05 contrast, C07 white balance.
RENDER_MEASURES: dict[str, dict[str, float]] = {
    "shot-vz-c01": {"exposureEv": 11.4, "whiteBalanceK": 5400, "contrast": 0.62},
    "shot-vz-c02": {"exposureEv": 11.1, "whiteBalanceK": 5600, "contrast": 0.6},
    "shot-vz-c03": {"exposureEv": 10.3, "whiteBalanceK": 5500, "contrast": 0.66},
    "shot-vz-c04": {"exposureEv": 11.2, "whiteBalanceK": 5700, "contrast": 0.58},
    "shot-vz-c05": {"exposureEv": 11.3, "whiteBalanceK": 5500, "contrast": 0.44},
    "shot-vz-c06": {"exposureEv": 11.5, "whiteBalanceK": 5450, "contrast": 0.63},
    "shot-vz-c07": {"exposureEv": 11.0, "whiteBalanceK": 7350, "contrast": 0.61},
    "shot-vz-c08": {"exposureEv": 11.2, "whiteBalanceK": 5650, "contrast": 0.64},
    "shot-vz-c09": {"exposureEv": 11.1, "whiteBalanceK": 5600, "contrast": 0.59},
    "shot-vz-c10": {"exposureEv": 11.3, "whiteBalanceK": 5500, "contrast": 0.61},
    "shot-al-c01": {"exposureEv": 11.6, "whiteBalanceK": 5300, "contrast": 0.57},
    "shot-al-c02": {"exposureEv": 11.4, "whiteBalanceK": 5450, "contrast": 0.6},
    "shot-al-c03": {"exposureEv": 11.5, "whiteBalanceK": 5350, "contrast": 0.59},
    "shot-bf-c01": {"exposureEv": 11.8, "whiteBalanceK": 5600, "contrast": 0.55},
    "shot-bf-c02": {"exposureEv": 11.7, "whiteBalanceK": 5500, "contrast": 0.57},
    "shot-bf-c03": {"exposureEv": 12.5, "whiteBalanceK": 5650, "contrast": 0.56},
}

# JavaScript's \b and \d are ASCII.
_CODED = re.compile(r"\bC(\d{2})\b", re.IGNORECASE | re.ASCII)
_SPOKEN = re.compile(r"\bcamera\s+(\d{1,2})\b", re.IGNORECASE | re.ASCII)
_PICTURE = re.compile(r"\.(jpe?g|png)$", re.IGNORECASE)


def normalise(text: str) -> str:
    """Every line trimmed, empty lines left out."""
    from ..core.text import js_trim

    lines = (js_trim(line) for line in re.split(r"\r?\n", text))
    return "\n".join(line for line in lines if line)


def camera_in(line: str) -> str | None:
    """"C09 brighter" → C09; "Camera 4: …" → C04; otherwise None."""
    coded = _CODED.search(line)
    if coded:
        return f"C{coded.group(1)}"
    spoken = _SPOKEN.search(line)
    return f"C{spoken.group(1).rjust(2, '0')}" if spoken else None


# ---------------------------------------------------------------- the Coordinator reads client notes
def read_notes(k: GuardKernel, project_id: str, body: str) -> tuple[bool, list[dict[str, Any]]]:
    """Whether the notes were read in full (the sample notes), and their items without id and state."""
    if body != normalise(SAMPLE_NOTES):
        return False, [
            {"text": line, "camera": camera_in(line), "workKind": "other", "conflict": None, "proposedStep": None}
            for line in body.split("\n")
        ]
    wall_locked = any(o["name"] == SAMPLE_CONFLICT_OBJECT and o["locked"] for o in k.objects(project_id))
    items = []
    for item in SAMPLE_READING:
        conflict = {"with": "locked-set", "text": SAMPLE_CONFLICT_TEXT} if item["camera"] == "C03" and wall_locked else None
        items.append({**item, "conflict": conflict})
    return True, items


# ---------------------------------------------------------------- measuring finished renders
def measures(shots: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each Shot with a finished render that was measured: its camera and measures, in the shot book's order."""
    return [
        {"camera": s["camera"], **RENDER_MEASURES[s["id"]]}
        for s in shots
        if s.get("latestRender") is not None and RENDER_MEASURES.get(s["id"])
    ]


# ---------------------------------------------------------------- the Creative Director reviews a render
def _round(n: float, places: int) -> float:
    from ..core.text import js_round

    scale = 10**places
    return js_round(n * scale) / scale


def review_notes(k: GuardKernel, shot: dict[str, Any], review_id: str, consistency: dict[str, Any]) -> list[dict[str, Any]]:
    """The review's notes for one Shot, against the set's measures, its references and its Standing Rules."""
    from ..core.text import js_number_string

    notes: list[dict[str, Any]] = []
    own = next((c for c in consistency["cameras"] if c["camera"] == shot["camera"]), None)
    median = consistency["median"]
    if own is not None and "Exposure" in own["outliers"]:
        by = _round(own["exposureEv"] - median["exposureEv"], 1)
        notes.append(
            {
                "topic": "exposure",
                "text": f"Reads {js_number_string(abs(by))} EV {'darker' if by < 0 else 'brighter'} than the set’s median. Worth matching before it goes to the client.",
                "weight": "worth-a-look",
            }
        )
    if own is not None and "White balance" in own["outliers"]:
        by = own["whiteBalanceK"] - median["whiteBalanceK"]
        notes.append(
            {
                "topic": "colour-temperature",
                "text": f"The light sits {js_number_string(abs(by))} K {'cooler' if by > 0 else 'warmer'} than the set’s median, so this camera reads apart from the others.",
                "weight": "worth-a-look",
            }
        )
    picture_ref = next(
        (
            e
            for e in k.state["explorer"]
            if e["projectId"] == shot["projectId"] and e["section"] == "references" and _PICTURE.search(e["name"])
        ),
        None,
    )
    if picture_ref is not None:
        notes.append(
            {
                "topic": "material",
                "text": f"Compared with {picture_ref['name']}: the lit faces match; the shaded faces read slightly warmer.",
                "weight": "note",
            }
        )
    rule = next((r for r in k.state["rules"] if r["projectId"] == shot["projectId"] and r["state"] == "confirmed"), None)
    if rule is not None:
        notes.append({"topic": "standing-rule", "text": f"Checked against the Standing Rule “{rule['text']}” It holds in this render.", "weight": "note"})
    notes.append(
        {
            "topic": "composition",
            "text": "The horizon sits close to the middle of the frame. A lower horizon would give the building more room.",
            "weight": "note",
        }
    )
    return [{**n, "id": f"{review_id}-n{i + 1}", "state": "open"} for i, n in enumerate(notes)]


__all__ = [
    "RENDER_MEASURES",
    "SAMPLE_CONFLICT_OBJECT",
    "SAMPLE_CONFLICT_TEXT",
    "SAMPLE_FROM",
    "SAMPLE_NOTES",
    "SAMPLE_READING",
    "camera_in",
    "measures",
    "normalise",
    "read_notes",
    "review_notes",
]
