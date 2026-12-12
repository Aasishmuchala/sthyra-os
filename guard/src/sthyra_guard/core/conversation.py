"""The conversation: the three suggested requests, the scripted sample requests, and the fixed reply to free text.

A port of app/src/guard/sample/core/conversation.ts (`conversation.appendMessage`, `sdkSession` and `setSdkSession`
are the app-internal methods of the AI turns). A scripted request registered with `k.register_requests` is a dict (or
an object) with `id`, `projectId`, `label`, `role` (optional) and `run`, a function answering the reply's blocks.

Departures from conversation.ts, because the Guard runs with the carrier too:
- The sample world's scripted requests (its scenarios and the registered requests) and the fixed reply to free text
  run only in stand-in and test modes. With the carrier every Project has the three plain suggested requests (Looks
  the Guard runs through `k.submit`), and free text is answered "The conversation needs the studio key. Add it in
  Settings." before anything is written: with a key, the app's conversation loop takes free text, not the Guard.
- While a scripted request of the sample world (contract/sample-world.json, `registered`) is not registered yet by
  the module that makes it, `sampleRequests` for its Project and a `send` naming it answer `not_built()`, as the
  method that would run it does. Once every one of them is registered, this check never stops a call.
"""

from __future__ import annotations

import copy
import threading
from pathlib import Path
from typing import Any

from ..errors import UNDEFINED, GuardError, not_built
from ..registry import rpc
from .rules import plan_step_status
from .scenarios import SCENARIOS
from .studio import CONCEPT_REASON
from .text import js_string, js_trim, js_truthy

NEEDS_THE_KEY = "The conversation needs the studio key. Add it in Settings."
FIXED_REPLY = (
    "This is sample data, so I cannot act on a new request. Sthyra OS is not connected to 3ds Max yet. "
    "The suggested requests below run against the sample Guard and show how it decides."
)
NDA_ATTACHMENTS = "On an NDA Project your attached pictures stay on this workstation and are withheld from the AI."


def _plain_suggestions(project_id: str) -> list[dict[str, Any]]:
    return [
        {
            "id": f"{project_id}:look-selection",
            "projectId": project_id,
            "label": "What is selected in the scene?",
            "role": "coordinator",
            "request": {"role": "coordinator", "requestKind": "typed-action", "action": "selection.read"},
            "text": "Here is the selection in the Attached Scene.",
            "resultTitle": "Selection and current materials",
        },
        {
            "id": f"{project_id}:references",
            "projectId": project_id,
            "label": "List the references in this Project",
            "role": "coordinator",
            "request": {"role": "coordinator", "requestKind": "typed-action", "action": "files.list"},
            "text": "These are the references in the Project folder.",
            "resultTitle": "References",
        },
        {
            "id": f"{project_id}:spend",
            "projectId": project_id,
            "label": "Summarise this month's spend",
            "role": "coordinator",
            "request": {"role": "coordinator", "requestKind": "typed-action", "action": "spend.summary"},
            "text": "Here is what this Project has spent this month.",
            "resultTitle": "Spend this month",
        },
    ]


def _scripted(k: Any) -> bool:
    """The sample world's scripted work runs in stand-in and test modes only."""
    return bool(k.config.uses_stand_in)


def scenarios_for_project(k: Any, project_id: str) -> list[dict[str, Any]]:
    own = [s for s in SCENARIOS if s["projectId"] == project_id] if _scripted(k) else []
    if len(own) == 3:
        return own
    return _plain_suggestions(project_id)


def _field(request: Any, name: str) -> Any:
    if isinstance(request, dict):
        return request.get(name)
    return getattr(request, name, None)


def registered_for(k: Any, project_id: str) -> list[dict[str, Any]]:
    if not _scripted(k):
        return []
    return [r for r in k.registered if _field(r["request"], "projectId") == project_id]


# ---------------------------------------------------------------- the sample world's scripted requests not yet registered
_world_lock = threading.Lock()
_world_registered: dict[tuple[str, int, int], list[dict[str, Any]]] = {}


def _world_requests(contract_dir: Path) -> list[dict[str, Any]]:
    """`registered` of the sample world (C5): every scripted request the sample Guard has, without its function."""
    from ..world.loader import read_world

    plain = contract_dir / "sample-world.json"
    path = plain if plain.is_file() else contract_dir / "sample-world.json.gz"
    try:
        stat = path.stat()
    except FileNotFoundError:
        return []
    version = (str(path), stat.st_mtime_ns, stat.st_size)
    with _world_lock:
        found = _world_registered.get(version)
    if found is None:
        found = list(read_world(contract_dir).get("registered") or [])
        with _world_lock:
            _world_registered.clear()
            _world_registered[version] = found
    return found


def _not_registered_yet(k: Any, project_id: str, request_id: str | None = None) -> bool:
    """A scripted request of the sample world for this Project that no module has registered yet."""
    if not _scripted(k):
        return False
    have = {_field(r["request"], "id") for r in k.registered}
    for entry in _world_requests(k.config.contract_dir):
        if entry.get("projectId") != project_id or entry.get("id") in have:
            continue
        if request_id is None or entry.get("id") == request_id:
            return True
    return False


# ---------------------------------------------------------------- reading the conversation
def conversation_for(k: Any, project_id: str) -> dict[str, Any]:
    k.project(project_id)
    state = k.state
    quotes = {q["id"]: q for q in state["quotes"] if q["projectId"] == project_id}
    changes = {c["id"]: k.change_view(c) for c in state["changes"] if c["projectId"] == project_id}
    plans: dict[str, Any] = {}
    for plan in (p for p in state["plans"] if p["projectId"] == project_id):
        steps = []
        for step in plan["steps"]:
            quote = quotes.get(step["quoteId"]) if js_truthy(step.get("quoteId")) else None
            change = changes.get(step["changeId"]) if js_truthy(step.get("changeId")) else None
            steps.append({**step, "status": plan_step_status(step, quote, change)})
        plans[plan["id"]] = {**plan, "steps": steps}
    proposals = {p["id"]: p for p in state["proposals"] if p["projectId"] == project_id}
    return {
        "projectId": project_id,
        "messages": [m for m in state["messages"] if m["projectId"] == project_id],
        "plans": plans,
        "quotes": quotes,
        "changes": changes,
        "proposals": proposals,
    }


def _follow_up(k: Any, scenario: dict[str, Any], quote_id: str) -> None:
    """What appears when a scenario's Quote is accepted."""
    f = scenario.get("followUp")
    if not f:
        return
    f = copy.deepcopy(f)

    def ran(quote: dict[str, Any]) -> None:
        concept = f["label"] == "concept"
        picture = {
            "id": k.store.next_id("other", "pic"),
            "projectId": quote["projectId"],
            "label": f["label"],
            "title": f["title"],
            "camera": f["camera"],
            "media": copy.deepcopy(f["media"]),
            "madeNote": {
                "sourceRender": f["sourceRender"],
                "service": quote["connectorName"],
                "model": "Sketch" if concept else "Relight",
                "instruction": f["instruction"],
                "costCents": quote["amountCents"],
                "date": k.now(),
            },
            "watermarked": concept,
            "preservationFlag": None,
            "canSendToClient": not concept,
            "cannotSendReason": CONCEPT_REASON if concept else None,
            "sentToClientAt": None,
        }
        k.state["pictures"].insert(0, picture)
        k.say(
            quote["projectId"],
            {"kind": "role", "role": quote["role"]},
            [{"type": "picture", "pictureId": picture["id"], "media": copy.deepcopy(picture["media"]), "label": picture["label"], "caption": f["caption"]}],
        )

    k.quote_ran[quote_id] = ran


# ---------------------------------------------------------------- sending
def send(k: Any, project_id: Any, input: Any) -> Any:
    # An archived Project accepts no work, and a message is a request for work: nothing is recorded.
    project = k.require_not_archived(project_id)
    person = k.person()
    given = input if isinstance(input, dict) else {}
    suggestion_id = given.get("suggestionId")
    scenario = None
    registered = None
    if js_truthy(suggestion_id):
        scenario = next((s for s in scenarios_for_project(k, project_id) if s["id"] == suggestion_id), None)
        if scenario is None:
            registered = next((r for r in registered_for(k, project_id) if _field(r["request"], "id") == suggestion_id), None)
        if scenario is None and registered is None:
            if _not_registered_yet(k, project_id, suggestion_id):
                raise not_built()
            raise GuardError("not-found", f"There is no suggested request {js_string(suggestion_id)}.")
    if scenario is not None:
        text = scenario["label"]
    elif registered is not None:
        text = _field(registered["request"], "label")
    else:
        typed = given.get("text")
        text = js_trim(typed) if isinstance(typed, str) else ""
    attachments = given.get("attachments") or []
    if not text and not attachments:
        raise GuardError("invalid-input", "A message needs text or an attachment.")
    if scenario is None and registered is None and not _scripted(k):
        raise GuardError("invalid-state", NEEDS_THE_KEY)

    blocks: list[dict[str, Any]] = [
        {"type": "attachment", "fileName": a.get("fileName"), "media": a.get("media"), "withheldFromAi": project["setting"] == "nda"}
        for a in attachments
    ]
    if text:
        blocks.append({"type": "text", "text": text})
    k.say(project_id, {"kind": "person", "person": person}, blocks)

    k.wait(k.latency_ms)

    if registered is not None:
        request = registered["request"]
        reply = list(_field(request, "run")())
        refused = any(b.get("type") == "refusal" for b in reply)
        role = _field(request, "role")
        author = {"kind": "guard"} if refused else {"kind": "role", "role": role if role is not None else "coordinator"}
        k.say(project_id, author, reply)
        return UNDEFINED

    if scenario is None:
        reply_blocks = [{"type": "text", "text": FIXED_REPLY}]
        if project["setting"] == "nda" and attachments:
            reply_blocks.append({"type": "text", "text": NDA_ATTACHMENTS})
        k.say(project_id, {"kind": "role", "role": "coordinator"}, reply_blocks)
        return UNDEFINED

    outcome = k.submit({**copy.deepcopy(scenario["request"]), "projectId": project_id, "requestedBy": person})
    lead = [{"type": "text", "text": scenario["text"]}] if scenario.get("text") else []
    author = {"kind": "role", "role": scenario["role"]}
    status = outcome["status"]
    if status == "done":
        reply_blocks = [*lead, {"type": "look-result", "title": scenario.get("resultTitle") or "Result", "rows": outcome["rows"]}]
    elif status == "awaiting-decision":
        reply_blocks = [*lead, {"type": "change", "changeId": outcome["changeId"]}]
    elif status == "applied-under-standing-approval":
        reply_blocks = [
            {"type": "notice", "tone": "info", "text": "Applied under your Standing Approval for this session."},
            {"type": "change", "changeId": outcome["changeId"]},
        ]
    elif status == "quoted":
        _follow_up(k, scenario, outcome["quoteId"])
        reply_blocks = [*lead, {"type": "quote", "quoteId": outcome["quoteId"]}]
    elif status == "refused":
        author = {"kind": "guard"}
        reply_blocks = [{"type": "refusal", "refusal": outcome["refusal"]}]
    else:
        raise ValueError("an outcome the conversation does not know")
    k.say(project_id, author, reply_blocks)
    return UNDEFINED


@rpc("conversation.get")
def get(k: Any, project_id: Any) -> Any:
    return k.reply(lambda: conversation_for(k, project_id))


@rpc("conversation.suggestions")
def suggestions(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return [{"id": s["id"], "projectId": project_id, "label": s["label"]} for s in scenarios_for_project(k, project_id)]

    return k.reply(answer)


@rpc("conversation.send")
def send_message(k: Any, project_id: Any, input: Any) -> Any:
    return send(k, project_id, input)


@rpc("conversation.sampleRequests")
def sample_requests(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        if _not_registered_yet(k, project_id):
            raise not_built()
        groups: list[dict[str, Any]] = [
            {
                "group": "Suggested",
                "requests": [{"id": s["id"], "projectId": project_id, "label": s["label"]} for s in scenarios_for_project(k, project_id)],
            }
        ]
        for entry in registered_for(k, project_id):
            request = entry["request"]
            group = next((g for g in groups if g["group"] == entry["group"]), None)
            if group is None:
                group = {"group": entry["group"], "requests": []}
                groups.append(group)
            group["requests"].append({"id": _field(request, "id"), "projectId": project_id, "label": _field(request, "label")})
        return groups

    return k.reply(answer)
