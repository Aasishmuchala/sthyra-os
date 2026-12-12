"""Stand-in Role work for proposals and Workflows: what the Roles offer on the sample world, in stand-in and test modes.

A port of app/src/guard/sample/data/proposals.ts and of the drafting half of data/workflows.ts. With the carrier the
conversation does this work (the Roles write the options and the drafts), so `areas/proposals.py` and
`areas/workflows.py` import this module only when the Max link is the stand-in.

- `PROPOSAL_TEMPLATES`: what MaxGaffer, MaxDirector, the Landscape Role and the Modelling Role offer for Veranza, as
  options a person chooses between. `lights` (a lighting option) or `adds` (an Add) say what choosing it does.
- `TERRACE`: the terrace job that several Roles share, then the Creative Director reviews.
- `draft_workflow(text)`: the Workflow the sample writes from any sentence ("Reference to material").

Every value here is handed out as a fresh copy, so nothing a Guard does to a proposal reaches another world.
"""

from __future__ import annotations

import copy
import re
from typing import Any

from ..core.text import js_trim

PROJECT_ID = "veranza"

# The proposal seeded on Veranza, so its sheet has a fixed address.
SEEDED_PROPOSAL_ID = "prop-veranza-c03"
# How long before the world's now the seeded proposal was made.
SEEDED_PROPOSAL_AGE_MS = 25 * 60_000

# N8-g1.
PLANTING_GATE = (
    "Forest Pack has no official scripting reference. Until a one-day test on the workstation passes, planting is "
    "placed as proxies."
)
# N8-g2.
COMPONENT_GATE = "Simple repeating components only. Reshaping the building by instruction is not offered."


def media(file: str, alt: str) -> dict[str, str]:
    return {"src": f"sample-media/{file}", "alt": alt}


def _table(values: list[tuple[str, str]]) -> list[dict[str, str]]:
    return [{"label": label, "value": value} for label, value in values]


def _adds(names: list[str], kind: str) -> list[dict[str, str]]:
    return [{"name": name, "kind": kind} for name in names]


_PROPOSAL_TEMPLATES: list[dict[str, Any]] = [
    {
        "requestId": "veranza-light-c03",
        "group": "Lighting",
        "label": "Match the light in this reference for camera C03",
        "kind": "lighting-match",
        "title": "Match the reference light for C03",
        "role": "lighting",
        "extensionName": "MaxGaffer",
        "camera": "C03",
        "reference": media("r03.jpg", "Reference: the podium entrance at dusk"),
        "gate": None,
        "text": "MaxGaffer read the reference and offers three ways to light C03. Nothing changes until you choose one, "
        "and a lighting option is a Change that waits for your approval.",
        "layer": None,
        "options": [
            {
                "id": "opt-a",
                "name": "Warm dusk",
                "summary": "A low sun from the west and warm washes on the podium, closest to the reference.",
                "media": media("r04.jpg", "Option: warm dusk"),
                "level": "change",
                "rows": _table(
                    [
                        ("Sun_Main", "Lowered to 6 degrees, 3,400 K"),
                        ("Light_Facade_Wash_01", "Re-aimed at the podium, 2,900 K"),
                        ("Light_Facade_Wash_02", "Re-aimed at the podium, 2,900 K"),
                        ("Light_Lobby_Cove_01", "Brighter by a third"),
                    ]
                ),
                "lights": ["Sun_Main", "Light_Facade_Wash_01", "Light_Facade_Wash_02", "Light_Lobby_Cove_01"],
                "costCents": 0,
            },
            {
                "id": "opt-b",
                "name": "Blue hour",
                "summary": "The sun below the horizon; the lobby and the uplights carry the picture.",
                "media": media("r05.jpg", "Option: blue hour"),
                "level": "change",
                "rows": _table(
                    [
                        ("Sun_Main", "Below the horizon, 8,000 K sky"),
                        ("Light_Podium_Uplight_01", "Brighter, 3,000 K"),
                        ("Light_Podium_Uplight_02", "Brighter, 3,000 K"),
                    ]
                ),
                "lights": ["Sun_Main", "Light_Podium_Uplight_01", "Light_Podium_Uplight_02"],
                "costCents": 0,
            },
            {
                "id": "opt-c",
                "name": "Overcast",
                "summary": "Soft, even daylight with no hard shadows on the facade.",
                "media": media("r06.jpg", "Option: overcast"),
                "level": "change",
                "rows": _table([("Sun_Main", "Diffused, 6,500 K"), ("Light_Facade_Wash_01", "Off")]),
                "lights": ["Sun_Main", "Light_Facade_Wash_01"],
                "costCents": 0,
            },
        ],
    },
    {
        "requestId": "veranza-cameras-court",
        "group": "Cameras",
        "label": "Propose three cameras for the arrival court",
        "kind": "camera",
        "title": "Three cameras for the arrival court",
        "role": "visualisation",
        "extensionName": "MaxDirector",
        "camera": None,
        "reference": None,
        "gate": None,
        "text": "MaxDirector placed three candidate cameras on the arrival court. Choosing one adds that camera on a "
        "Sthyra layer; nothing that exists is moved.",
        "layer": "Sthyra_Cameras",
        "options": [
            {
                "id": "opt-a",
                "name": "Eye level from the drop-off",
                "summary": "Standing height, 24 mm, the entrance and the canopy in one frame.",
                "media": media("r07.jpg", "Camera option: eye level from the drop-off"),
                "level": "add",
                "rows": _table([("Adds", "Sthyra_Cam_Court_A"), ("Height", "1,650 mm"), ("Lens", "24 mm")]),
                "adds": _adds(["Sthyra_Cam_Court_A"], "camera"),
                "costCents": 0,
            },
            {
                "id": "opt-b",
                "name": "Low corner",
                "summary": "From the south corner, low, the tower rising over the court.",
                "media": media("r08.jpg", "Camera option: low corner"),
                "level": "add",
                "rows": _table([("Adds", "Sthyra_Cam_Court_B"), ("Height", "900 mm"), ("Lens", "18 mm")]),
                "adds": _adds(["Sthyra_Cam_Court_B"], "camera"),
                "costCents": 0,
            },
            {
                "id": "opt-c",
                "name": "First-floor balcony",
                "summary": "Looking down on the court from the first-floor terrace.",
                "media": media("r09.jpg", "Camera option: first-floor balcony"),
                "level": "add",
                "rows": _table([("Adds", "Sthyra_Cam_Court_C"), ("Height", "5,200 mm"), ("Lens", "28 mm")]),
                "adds": _adds(["Sthyra_Cam_Court_C"], "camera"),
                "costCents": 0,
            },
        ],
    },
    {
        "requestId": "veranza-planting-podium",
        "group": "Landscape",
        "label": "Plant the podium garden like this reference",
        "kind": "planting",
        "title": "Planting for the podium garden",
        "role": "landscape",
        "extensionName": None,
        "camera": None,
        "reference": media("r10.jpg", "Reference: a planted podium garden"),
        "gate": PLANTING_GATE,
        "text": "Two planting schemes from the Library, matched to the reference. Choosing one adds proxies on a "
        "Sthyra layer.",
        "layer": "Sthyra_Planting",
        "options": [
            {
                "id": "opt-a",
                "name": "Olive grove",
                "summary": "Six mature olive trees in a loose grid, low grasses under them.",
                "media": media("r10.jpg", "Planting option: olive grove"),
                "level": "add",
                "rows": _table([("Olive tree, mature", "6 proxies"), ("Grass, feather reed", "2 proxies, in drifts")]),
                "adds": _adds(
                    [*(f"Sthyra_Olive_Proxy_0{i + 1}" for i in range(6)), "Sthyra_Grass_Drift_01", "Sthyra_Grass_Drift_02"],
                    "geometry",
                ),
                "costCents": 0,
            },
            {
                "id": "opt-b",
                "name": "Shade garden",
                "summary": "Four multi-stem trees and ferns, denser along the north wall.",
                "media": media("r11.jpg", "Planting option: shade garden"),
                "level": "add",
                "rows": _table([("Multi-stem tree", "4 proxies"), ("Fern bed", "1 proxy")]),
                "adds": _adds([*(f"Sthyra_Multistem_Proxy_0{i + 1}" for i in range(4)), "Sthyra_Fern_Bed_01"], "geometry"),
                "costCents": 0,
            },
        ],
    },
    {
        "requestId": "veranza-component-louvres",
        "group": "Modelling",
        "label": "Add a louvre screen to the plant room",
        "kind": "component",
        "title": "A louvre screen for the plant room",
        "role": "modelling",
        "extensionName": None,
        "camera": None,
        "reference": None,
        "gate": COMPONENT_GATE,
        "text": "Two louvre screens sized to the plant room opening. Choosing one adds it as new objects on a Sthyra "
        "layer.",
        "layer": "Sthyra_Components",
        "options": [
            {
                "id": "opt-a",
                "name": "Vertical fins",
                "summary": "24 aluminium fins at 150 mm centres, full height of the opening.",
                "media": None,
                "level": "add",
                "rows": _table(
                    [("Adds", "Sthyra_Louvre_Screen_A"), ("Fins", "24 at 150 mm"), ("Material", "Aluminium_Powder_Bronze")]
                ),
                "adds": _adds(["Sthyra_Louvre_Screen_A"], "geometry"),
                "costCents": 0,
            },
            {
                "id": "opt-b",
                "name": "Horizontal blades",
                "summary": "18 blades at 200 mm, tilted 30 degrees to hide the plant from the street.",
                "media": None,
                "level": "add",
                "rows": _table(
                    [
                        ("Adds", "Sthyra_Louvre_Screen_B"),
                        ("Blades", "18 at 200 mm, 30 degrees"),
                        ("Material", "Aluminium_Powder_Bronze"),
                    ]
                ),
                "adds": _adds(["Sthyra_Louvre_Screen_B"], "geometry"),
                "costCents": 0,
            },
        ],
    },
]

_TERRACE: dict[str, Any] = {
    "requestId": "veranza-terrace-roles",
    "group": "Several Roles",
    "label": "Dress the terrace and have it reviewed",
    "summary": "Dress the level 5 terrace, light it, and have the Creative Director review it.",
    "text": "The Coordinator handed this to three Roles. The Asset and Lighting Roles added to the terrace; the Creative "
    "Director reviewed the result before it reached you.",
    "steps": [
        {
            "text": "Place planters and loungers on the terrace from the Library",
            "role": "asset",
            "level": "add",
            "action": "asset.merge",
            "layer": "Sthyra_Assets",
            "adds": _adds(
                ["Sthyra_Planter_Terrace_01", "Sthyra_Planter_Terrace_02", "Sthyra_Lounger_Terrace_01", "Sthyra_Lounger_Terrace_02"],
                "geometry",
            ),
        },
        {
            "text": "Add warm string lights over the terrace",
            "role": "lighting",
            "level": "add",
            "action": "light.create",
            "layer": "Sthyra_Lights",
            "adds": _adds(["Sthyra_Light_Terrace_String_01", "Sthyra_Light_Terrace_String_02"], "light"),
        },
        {
            "text": "Review the terrace against the references and the Standing Rules",
            "role": "creative-director",
            "level": "look",
            "action": "scene.summary",
            "layer": None,
            "adds": [],
        },
    ],
    "review": {
        "title": "The level 5 terrace",
        "rows": _table(
            [
                ("Against", "2 references, 4 Standing Rules"),
                ("Composition", "The loungers block the view to the canopy from C05."),
                ("Light", "The string lights read warmer than the lobby; within the Standing Rule on colour."),
                ("Materials", "Planters match the podium concrete."),
            ]
        ),
    },
}


def proposal_templates() -> list[dict[str, Any]]:
    """The four kinds of proposal the Roles make on Veranza, in the order their requests are registered."""
    return copy.deepcopy(_PROPOSAL_TEMPLATES)


def seeded_template() -> dict[str, Any]:
    """The template of the seeded proposal: the lighting match for C03."""
    return copy.deepcopy(_PROPOSAL_TEMPLATES[0])


def terrace() -> dict[str, Any]:
    return copy.deepcopy(_TERRACE)


# ---------------------------------------------------------------- a Workflow written from a sentence
REFERENCE_SUMMARY = (
    "Builds a material from a reference photo and assigns it to the selection. Stops for the Quote and for your approval."
)
LONGEST_NAME = 48


def _step(n: int, text: str, request_kind: str, action: str, role: str, level: str, paid: bool = False) -> dict[str, Any]:
    return {
        "n": n,
        "text": text,
        "requestKind": request_kind,
        "action": action,
        "role": role,
        "level": level,
        "paid": paid,
        "approvalPoint": level == "change",
    }


def reference_to_material_steps() -> list[dict[str, Any]]:
    """The steps of "Reference to material", also what the stand-in drafts from any sentence."""
    return [
        _step(1, "Read the selection and its current materials", "typed-action", "selection.read", "coordinator", "look"),
        _step(2, "Build a material from the reference photo with MatForge", "extension-command", "matforge.build-from-photo", "material", "add", True),
        _step(3, "Assign the new material to the selection", "extension-command", "matforge.assign", "material", "change"),
        _step(4, "Read the objects' details to confirm the material", "typed-action", "object.details", "coordinator", "look"),
    ]


def _utf16_length(text: str) -> int:
    """`text.length`: JavaScript counts UTF-16 code units."""
    return sum(2 if ord(ch) > 0xFFFF else 1 for ch in text)


def _utf16_head(text: str, units: int) -> str:
    """`text.slice(0, units)`, never cutting a character in two."""
    out: list[str] = []
    used = 0
    for ch in text:
        width = 2 if ord(ch) > 0xFFFF else 1
        if used + width > units:
            break
        out.append(ch)
        used += width
    return "".join(out)


def _trim_end(text: str) -> str:
    """`text.trimEnd()`."""
    trimmed = js_trim("x" + text)
    return trimmed[1:]


def draft_workflow(text: str) -> dict[str, Any]:
    """A WorkflowDraft written from one sentence (already trimmed, not empty): named after the sentence."""
    name = re.sub(r"[.!?]+\Z", "", text)
    if _utf16_length(name) > LONGEST_NAME:
        name = f"{_trim_end(_utf16_head(name, LONGEST_NAME - 1))}…"
    return {"name": name, "summary": REFERENCE_SUMMARY, "writtenFrom": text, "steps": reference_to_material_steps()}


__all__ = [
    "COMPONENT_GATE",
    "PLANTING_GATE",
    "PROJECT_ID",
    "REFERENCE_SUMMARY",
    "SEEDED_PROPOSAL_AGE_MS",
    "SEEDED_PROPOSAL_ID",
    "draft_workflow",
    "media",
    "proposal_templates",
    "reference_to_material_steps",
    "seeded_template",
    "terrace",
]
