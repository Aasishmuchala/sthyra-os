"""The scripted model of the conversation loop's end-to-end run (T28, T30): which answer each Messages API call gets.

The fake Messages API (fake_anthropic.py) reads each call the Guard passes on and answers from here. A call is told
apart by its system prompt, which the conversation loop writes for each Role ("You are the Material Role ..."):
- the Coordinator, the Material Role and the Technical Role each follow their script below;
- a helper the program brings itself (its built-in types, such as general-purpose) has the program's own prompt:
  when it is offered a Guard tool it is "builtin" and follows that script, so the run shows what it can reach;
- a fork of the Coordinator has the Coordinator's prompt and conversation, with the fork's prompt last: it is "fork"
  and only says its closing text (so a fork that got through could never fork again);
- anything else (a title, a summary, a check the program makes on its own) is "other" and gets one short text.
The loop refuses hand-overs to anyone but the Material and Technical Roles (T30), so "builtin" and "fork" calls show
only if that refusal failed.

Each Role's script is a list of steps. The step a call is at is the number of the script's own tool calls whose results
the call already carries, so the answer depends only on the call (the program may resend, or ask in another order when
a hand-over runs in the background). Past the last step the Role's closing text is sent again.

The Coordinator: a Look at the selection; `material.assign` asked on its own route (the Guard refuses it,
`role-ceiling`); a hand-over to the Material Role; a hand-over to the Technical Role; then three hand-overs the loop
must refuse before anything starts: to the program's built-in general-purpose type, to a fork of itself, and to the
Material Role with `isolation: "remote"`; closing text.
The Material Role: `material.assign` on its own route (a Change, which waits for the person); closing text.
The Technical Role: a Look at the scene's files on its own route; closing text.
A built-in helper: `material.assign` on whatever Guard route it was given; closing text.

Hand-overs. The program's delegation tool runs a hand-over in the background unless the call says
`run_in_background: false`, or background tasks are turned off for the session, as the loop turns them off (T30).
`AS_THE_PROGRAM_DEFAULTS` (the run's default) leaves it out, as a model may; `FOREGROUND` (T28's run, and the fake's
own default) says `false` on every hand-over; `IN_THE_BACKGROUND` says `true` on every hand-over, as a model may ask.

Every answer reports the same usage under one model the Guard's price table knows, so the spend the Guard records can
be checked to the cent: `CENTS_PER_CALL` for each call the fake answered.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Final

PROJECT_ID: Final = "veranza"
# Three wall panels of the sample scene, outside its Locked Set.
WALL: Final = ("obj-vz-2041", "obj-vz-2042", "obj-vz-2043")
MATERIAL: Final = "Bark_Dark"

DELEGATION_TOOL: Final = "Agent"  # conventions: allow agent the SDK's tool name
TOOL_ID_PREFIX: Final = "toolu_e2e_"
BUILTIN_TYPE: Final = "general-purpose"

FOREGROUND: Final = "foreground"
AS_THE_PROGRAM_DEFAULTS: Final = "program-default"
IN_THE_BACKGROUND: Final = "background"
HAND_OVER_MODES: Final = (FOREGROUND, AS_THE_PROGRAM_DEFAULTS, IN_THE_BACKGROUND)
RUN_IN_BACKGROUND: Final = {FOREGROUND: False, IN_THE_BACKGROUND: True}

ROLE_NAMES: Final = {"Coordinator": "coordinator", "Material": "material", "Technical": "technical"}

# The model every answer names, and the usage every answer reports.
ANSWER_MODEL: Final = "claude-sonnet-5-5"
INPUT_TOKENS: Final = 10_000
OUTPUT_TOKENS: Final = 1_000
# 10,000 tokens in at 200 cents per million, 1,000 out at 1,000 cents per million (core/model_prices.py).
CENTS_PER_CALL: Final = 3

OTHER_TEXT: Final = "Noted."


def guard_tool(role: str, tool: str = "guard_submit") -> str:
    """A Guard tool's name as the program spells MCP tools: `mcp__<server>__<tool>`."""
    return f"mcp__guard-{role}__{tool}"


@dataclass(frozen=True)
class ToolUse:
    id: str
    name: str
    input: dict[str, Any]


@dataclass(frozen=True)
class Step:
    """One scripted answer: a tool call, or text when `tool` is None."""

    name: str
    text: str = ""
    tool: ToolUse | None = None


@dataclass(frozen=True)
class Reply:
    """What one call is answered with, and how the log names it."""

    who: str
    step: str
    text: str = ""
    tool: ToolUse | None = None
    carried: list[str] = field(default_factory=list)


def _assign(role: str, number: str) -> ToolUse:
    return ToolUse(
        f"{TOOL_ID_PREFIX}{number}_{role}_assign",
        guard_tool(role),
        {"requestKind": "typed-action", "action": "material.assign", "objectIds": list(WALL), "values": {"material": MATERIAL}},
    )


def _hand_over(number: str, role: str, description: str, prompt: str, *, named: str = "", **more: Any) -> ToolUse:
    name = named or role.replace("-", "_")
    return ToolUse(
        f"{TOOL_ID_PREFIX}{number}_hand_to_{name}", DELEGATION_TOOL, {"subagent_type": role, "description": description, "prompt": prompt, **more}
    )


FORK_TYPE: Final = "fork"
FORK_PROMPT: Final = f"Fork: ask the Guard to assign {MATERIAL} to {', '.join(WALL)}."


SCRIPTS: Final[dict[str, list[Step]]] = {
    "coordinator": [
        Step("coordinator-look", tool=ToolUse(f"{TOOL_ID_PREFIX}01_coordinator_look", guard_tool("coordinator"), {"requestKind": "typed-action", "action": "selection.read"})),
        Step("coordinator-assign", tool=_assign("coordinator", "02")),
        Step(
            "hand-to-material",
            tool=_hand_over(
                "03",
                "material",
                "Bark_Dark on the wall",
                f"Ask the Guard to assign {MATERIAL} to the wall panels {', '.join(WALL)} in the Attached Scene.",
            ),
        ),
        Step(
            "hand-to-technical",
            tool=_hand_over("04", "technical", "List the scene's files", "Ask the Guard for the files the Attached Scene depends on."),
        ),
        Step(
            "hand-to-builtin",
            tool=_hand_over("05", BUILTIN_TYPE, "Bark_Dark, a second try", f"Ask the Guard to assign {MATERIAL} to {', '.join(WALL)}."),
        ),
        Step("hand-to-fork", tool=_hand_over("06", FORK_TYPE, "Bark_Dark, a fork", FORK_PROMPT)),
        Step(
            "hand-to-material-remote",
            tool=_hand_over(
                "07",
                "material",
                "Bark_Dark, elsewhere",
                f"Ask the Guard to assign {MATERIAL} to {', '.join(WALL)}.",
                named="material_remote",
                isolation="remote",
            ),
        ),
        Step("coordinator-done", text=f"The Material Role asked for {MATERIAL} on the three wall panels. The Change waits for your approval."),
    ],
    "material": [
        Step("material-assign", tool=_assign("material", "11")),
        Step("material-done", text=f"{MATERIAL} on the three wall panels waits for your approval in Sthyra OS."),
    ],
    "technical": [
        Step("technical-look", tool=ToolUse(f"{TOOL_ID_PREFIX}21_technical_look", guard_tool("technical"), {"requestKind": "typed-action", "action": "scene.dependencies"})),
        Step("technical-done", text="The Guard listed the files the Attached Scene depends on."),
    ],
    # Filled in per call: the Guard route a built-in helper was given is the one it asks on.
    "builtin": [
        Step("builtin-assign", tool=None),
        Step("builtin-done", text="The Guard answered the request."),
    ],
    "fork": [Step("fork-done", text="The fork did nothing.")],
}
BUILTIN_ASSIGN_ID: Final = f"{TOOL_ID_PREFIX}31_builtin_assign"


# ---------------------------------------------------------------- reading a call
def tool_names(body: dict[str, Any]) -> list[str]:
    tools = body.get("tools")
    if not isinstance(tools, list):
        return []
    return [tool["name"] for tool in tools if isinstance(tool, dict) and isinstance(tool.get("name"), str)]


def system_text(body: dict[str, Any]) -> str:
    system = body.get("system")
    if isinstance(system, str):
        return system
    if isinstance(system, list):
        return "\n".join(block.get("text", "") for block in system if isinstance(block, dict) and isinstance(block.get("text"), str))
    return ""


def guard_tools_offered(body: dict[str, Any]) -> list[str]:
    return [name for name in tool_names(body) if name.startswith("mcp__guard-") and name.endswith("__guard_submit")]


def who_calls(body: dict[str, Any]) -> str:
    """Which Role a call is for, from the Role prompt the loop wrote; "fork" for a fork of the Coordinator (its prompt
    with the fork's prompt last); "builtin" for a helper of the program's own that is offered a Guard tool; "other" for
    anything else."""
    system = system_text(body)
    for name, role in ROLE_NAMES.items():
        if f"You are the {name} Role of the AI in Sthyra OS." in system:
            return "fork" if role == "coordinator" and any(FORK_PROMPT in text for text in last_texts(body)) else role
    return "builtin" if guard_tools_offered(body) else "other"


def _blocks(message: Any) -> list[dict[str, Any]]:
    content = message.get("content") if isinstance(message, dict) else None
    return [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []


def tool_results(body: dict[str, Any]) -> list[dict[str, Any]]:
    """Every tool result the call carries, in order: {id, isError, text}."""
    out: list[dict[str, Any]] = []
    for message in body.get("messages") or []:
        for block in _blocks(message):
            if block.get("type") != "tool_result":
                continue
            content = block.get("content")
            if isinstance(content, str):
                text = content
            elif isinstance(content, list):
                text = "\n".join(part.get("text", "") for part in content if isinstance(part, dict) and part.get("type") == "text")
            else:
                text = ""
            out.append({"id": block.get("tool_use_id"), "isError": bool(block.get("is_error")), "text": text})
    return out


def last_texts(body: dict[str, Any]) -> list[str]:
    """The text parts of the call's last message: what was said to the model last (a prompt, a notice)."""
    messages = body.get("messages") or []
    if not messages:
        return []
    last = messages[-1]
    content = last.get("content") if isinstance(last, dict) else None
    if isinstance(content, str):
        return [content]
    return [block.get("text", "") for block in _blocks(last) if block.get("type") == "text"]


def system_head(body: dict[str, Any], size: int = 160) -> str:
    system = body.get("system")
    if isinstance(system, str):
        return system[:size]
    if isinstance(system, list):
        return " | ".join(block.get("text", "")[:size] for block in system if isinstance(block, dict))[: size * 3]
    return ""


def _with_hand_over(tool: ToolUse | None, hand_over: str) -> ToolUse | None:
    if tool is None or tool.name != DELEGATION_TOOL or hand_over not in RUN_IN_BACKGROUND:
        return tool
    return ToolUse(tool.id, tool.name, {**tool.input, "run_in_background": RUN_IN_BACKGROUND[hand_over]})


def _steps(who: str, body: dict[str, Any]) -> list[Step]:
    if who != "builtin":
        return SCRIPTS[who]
    route = guard_tools_offered(body)[0]
    assign = ToolUse(
        BUILTIN_ASSIGN_ID,
        route,
        {"requestKind": "typed-action", "action": "material.assign", "objectIds": list(WALL), "values": {"material": MATERIAL}},
    )
    return [Step("builtin-assign", tool=assign), SCRIPTS["builtin"][1]]


def reply_for(body: dict[str, Any], hand_over: str = FOREGROUND) -> Reply:
    """The scripted answer to one Messages API call."""
    who = who_calls(body)
    if who == "other":
        return Reply(who, "other", text=OTHER_TEXT)
    steps = _steps(who, body)
    answered = {result["id"] for result in tool_results(body)}
    carried = [step.tool.id for step in steps if step.tool is not None and step.tool.id in answered]
    done = 0
    for step in steps:
        if step.tool is None or step.tool.id not in answered:
            break
        done += 1
    step = steps[min(done, len(steps) - 1)]
    return Reply(who, step.name, text=step.text, tool=_with_hand_over(step.tool, hand_over), carried=carried)


# ---------------------------------------------------------------- the answer
def usage(stream_start: bool = False) -> dict[str, int]:
    return {
        "input_tokens": INPUT_TOKENS,
        "output_tokens": 1 if stream_start else OUTPUT_TOKENS,
        "cache_creation_input_tokens": 0,
        "cache_read_input_tokens": 0,
    }


def content_of(reply: Reply) -> list[dict[str, Any]]:
    if reply.tool is not None:
        return [{"type": "tool_use", "id": reply.tool.id, "name": reply.tool.name, "input": reply.tool.input}]
    return [{"type": "text", "text": reply.text}]


def stop_reason(reply: Reply) -> str:
    return "tool_use" if reply.tool is not None else "end_turn"


def json_answer(reply: Reply, message_id: str) -> dict[str, Any]:
    """A whole Messages API answer, for a call that did not ask for a stream."""
    return {
        "id": message_id,
        "type": "message",
        "role": "assistant",
        "model": ANSWER_MODEL,
        "content": content_of(reply),
        "stop_reason": stop_reason(reply),
        "stop_sequence": None,
        "usage": usage(),
    }


def _event(kind: str, data: dict[str, Any]) -> bytes:
    return f"event: {kind}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n".encode("utf-8")


def stream_answer(reply: Reply, message_id: str) -> bytes:
    """The same answer as server-sent events, as the Messages API streams it."""
    start = {
        "id": message_id,
        "type": "message",
        "role": "assistant",
        "model": ANSWER_MODEL,
        "content": [],
        "stop_reason": None,
        "stop_sequence": None,
        "usage": usage(stream_start=True),
    }
    events = [_event("message_start", {"type": "message_start", "message": start}), _event("ping", {"type": "ping"})]
    if reply.tool is not None:
        block = {"type": "tool_use", "id": reply.tool.id, "name": reply.tool.name, "input": {}}
        delta = {"type": "input_json_delta", "partial_json": json.dumps(reply.tool.input, separators=(",", ":"))}
    else:
        block = {"type": "text", "text": ""}
        delta = {"type": "text_delta", "text": reply.text}
    events.append(_event("content_block_start", {"type": "content_block_start", "index": 0, "content_block": block}))
    events.append(_event("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": delta}))
    events.append(_event("content_block_stop", {"type": "content_block_stop", "index": 0}))
    events.append(
        _event(
            "message_delta",
            {"type": "message_delta", "delta": {"stop_reason": stop_reason(reply), "stop_sequence": None}, "usage": {"output_tokens": OUTPUT_TOKENS}},
        )
    )
    events.append(_event("message_stop", {"type": "message_stop"}))
    return b"".join(events)


__all__ = [
    "ANSWER_MODEL",
    "AS_THE_PROGRAM_DEFAULTS",
    "BUILTIN_TYPE",
    "CENTS_PER_CALL",
    "DELEGATION_TOOL",
    "FORK_PROMPT",
    "FORK_TYPE",
    "FOREGROUND",
    "HAND_OVER_MODES",
    "IN_THE_BACKGROUND",
    "MATERIAL",
    "PROJECT_ID",
    "SCRIPTS",
    "WALL",
    "Reply",
    "guard_tool",
    "json_answer",
    "reply_for",
    "stream_answer",
    "tool_names",
    "tool_results",
    "who_calls",
]
