"""The scripted suggested requests of the sample world: three per Project, in order.

A port of app/src/guard/sample/scenarios.ts. Each sends one request through `k.submit`; the reply is built from the
outcome (core/conversation.py). They name the sample world's Projects and objects, so they run only in stand-in and
test modes.

A scenario is a dict: `id`, `projectId`, `label`, `role` (the Role that replies), `request` (an ActionRequest without
`projectId`), and optionally `text` (before a look-result, change or quote block), `resultTitle` (the look-result's
title) and `followUp` (what appears when the Quote is accepted).
"""

from __future__ import annotations

from typing import Any


def media(file: str, alt: str) -> dict[str, str]:
    """A picture of the sample world (data/clock.ts)."""
    return {"src": f"sample-media/{file}", "alt": alt}


WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]

SCENARIOS: list[dict[str, Any]] = [
    {
        "id": "veranza-look-selection",
        "projectId": "veranza",
        "label": "What is selected in the scene?",
        "role": "coordinator",
        "request": {"role": "coordinator", "requestKind": "typed-action", "action": "selection.read"},
        "text": "Three objects are selected in Veranza_Tower_A_v14.max. Reading them changed nothing.",
        "resultTitle": "Selection and current materials",
    },
    {
        "id": "veranza-move-podium",
        "projectId": "veranza",
        "label": "Move the podium wall 300 mm east",
        "role": "modelling",
        "request": {
            "role": "modelling",
            "requestKind": "typed-action",
            "action": "object.transform",
            "objectIds": ["obj-vz-0007"],
            "values": {"position": "41500, 8650, 0", "title": "Move Podium_Wall_East 300 mm east"},
        },
    },
    {
        "id": "veranza-warmer-travertine",
        "projectId": "veranza",
        "label": "Try a warmer travertine on the same wall",
        "role": "material",
        "request": {
            "role": "material",
            "requestKind": "typed-action",
            "action": "material.assign",
            "objectIds": WALL,
            "groupName": "West facade cladding",
            "values": {"material": "Travertine_Veranza_02_Warm"},
        },
        "text": "Travertine_Veranza_02_Warm is ready. Assigning it alters three existing objects, so it waits for your decision.",
    },
    {
        "id": "alder-spend",
        "projectId": "alder",
        "label": "Summarise this month's spend",
        "role": "coordinator",
        "request": {"role": "coordinator", "requestKind": "typed-action", "action": "spend.summary"},
        "text": "Here is what Alder Court has spent this month, by service.",
        "resultTitle": "Spend this month",
    },
    {
        "id": "alder-finish-dusk",
        "projectId": "alder",
        "label": "Make a dusk Finish of camera C02",
        "role": "visualisation",
        "request": {
            "role": "visualisation",
            "requestKind": "typed-action",
            "action": "picture.generate",
            "paid": {"connectorId": "higgsfield", "amountCents": 60, "label": "Dusk Finish of camera C02"},
            "sendsPicture": {"connectorId": "higgsfield"},
        },
        "text": "A dusk Finish of camera C02 relights the latest render and keeps the architecture. It is quoted before it runs.",
        "followUp": {
            "label": "finish",
            "title": "Dusk relight of camera C02",
            "camera": "C02",
            "media": media("r08.jpg", "The villa at dusk"),
            "sourceRender": "C02_Day_v07.exr",
            "instruction": "Relight to dusk, warm interiors, pool lights on.",
            "caption": "Dusk Finish of camera C02. The architecture is kept.",
        },
    },
    {
        "id": "alder-film",
        "projectId": "alder",
        "label": "Make a 10-second film from camera C01",
        "role": "visualisation",
        "request": {
            "role": "visualisation",
            "requestKind": "typed-action",
            "action": "picture.generate",
            "paid": {"connectorId": "higgsfield", "amountCents": 1900, "label": "10-second film from camera C01"},
            "sendsPicture": {"connectorId": "higgsfield"},
        },
    },
    {
        "id": "birchfield-look-materials",
        "projectId": "birchfield",
        "label": "List the materials on the selected objects",
        "role": "coordinator",
        "request": {"role": "coordinator", "requestKind": "typed-action", "action": "selection.read"},
        "text": "Two objects are selected in Birchfield_House_v22.max. On an NDA Project the scene is read as text only.",
        "resultTitle": "Materials on the selection",
    },
    {
        "id": "birchfield-finish",
        "projectId": "birchfield",
        "label": "Make a Finish from the latest render",
        "role": "visualisation",
        "request": {
            "role": "visualisation",
            "requestKind": "typed-action",
            "action": "picture.generate",
            "paid": {"connectorId": "higgsfield", "amountCents": 60, "label": "Finish of camera C02"},
            "sendsPicture": {"connectorId": "higgsfield"},
        },
    },
    {
        "id": "birchfield-set-aside",
        "projectId": "birchfield",
        "label": "Set the site hoarding aside",
        "role": "technical",
        "request": {
            "role": "technical",
            "requestKind": "typed-action",
            "action": "object.set-aside",
            "objectIds": ["obj-bf-0310"],
        },
        "text": "Site_Hoarding_Temp would be set aside on a hidden Sthyra layer, not deleted. It waits for your decision.",
    },
    {
        "id": "cedar-look-selection",
        "projectId": "cedar",
        "label": "What is selected in the scene?",
        "role": "coordinator",
        "request": {"role": "coordinator", "requestKind": "typed-action", "action": "selection.read"},
        "text": "Nothing is selected in the Attached Scene.",
        "resultTitle": "Selection and current materials",
    },
    {
        "id": "cedar-references",
        "projectId": "cedar",
        "label": "List the references in this Project",
        "role": "coordinator",
        "request": {"role": "coordinator", "requestKind": "typed-action", "action": "files.list"},
        "text": "Cedar Row has these references. Listing them needs no scene.",
        "resultTitle": "References",
    },
    {
        "id": "cedar-concept",
        "projectId": "cedar",
        "label": "Sketch a Concept for the entrance",
        "role": "visualisation",
        "request": {
            "role": "visualisation",
            "requestKind": "typed-action",
            "action": "picture.generate",
            "paid": {"connectorId": "higgsfield", "amountCents": 45, "label": "Concept sketch of the entrance"},
        },
        "text": "A Concept is invented by the AI from words alone. It is watermarked and can never be delivered to a client.",
        "followUp": {
            "label": "concept",
            "title": "Entrance sketch",
            "camera": None,
            "media": media("r12.jpg", "Concept: the entrance as a pencil sketch"),
            "sourceRender": None,
            "instruction": "A pencil sketch of the entrance, morning light.",
            "caption": "Concept sketch of the entrance. Watermarked; never delivered to a client.",
        },
    },
]


def scenarios_for(project_id: str) -> list[dict[str, Any]]:
    return [s for s in SCENARIOS if s["projectId"] == project_id]


def find_scenario(id: str) -> dict[str, Any] | None:
    return next((s for s in SCENARIOS if s["id"] == id), None)
