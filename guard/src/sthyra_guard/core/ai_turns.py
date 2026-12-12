"""The AI turns (C7, C8): the app-internal methods around one turn of the conversation loop, and the spend meter.

One message from the person is one turn. The Electron main process opens it (`ai.openTurn`), runs the SDK with what
it answers, writes the stream into the chat (`conversation.appendMessage`) and always closes it (`ai.closeTurn`).
These methods are app-internal (`contract/guard-app-internal.methods.json`): the app secret reaches them, the
renderer's bridge refuses them, and no MCP route has them.

`ai.openTurn(projectId)` answers, for one Project:
- `turnId`, and `proxyToken`: a random token for this turn only, which the SDK sends as its key to the Anthropic proxy
  (`proxyBaseUrl`, `<guard>/anthropic/<turnId>`). It is never the studio key, which never leaves the Guard.
- `roleTokens`: one Role token each for the Coordinator, Material and Technical, issued by the MCP routes' registry
  (`registry_for(k)`) for this Project and this turn, and revoked when the turn closes; `mcpUrl`, the MCP base.
- `headroomCents`: what the Project may still spend this month: its cap, less its spend, less what its other open
  turns have spent so far.

The spend meter. Each turn is kept in memory (`TurnRegistry`, one per Guard in `k.runtime`). The proxy adds each call's
price to its turn as the usage arrives (core/model_prices.py), and asks before each call whether it may go out
(`check_call`): not when the Project is archived, and not when its spend and what its open turns have spent reach
its cap, since any call would then pass the cap. `ai.closeTurn` revokes the proxy token and the Role tokens, then
writes the turn's cost once: one History `spend` entry ("Conversation: <n> calls") and the Project's spend line for
Claude, so the spend lines and `spendCents` rise together. A turn that is never closed ends by itself after
`TURN_IDLE_S` without a call or `TURN_LIFETIME_S` in all: the proxy refuses its token at once (and revokes its Role
tokens), and it is written the same way at the next app-internal call. Its spend counts against the cap until then.
Closing a turn already written answers its cost again and writes nothing. A call still running when its turn closes
adds what it spent after (`settle_late`). Turns are kept in memory only: a Guard that stops mid-turn loses what that
turn spent and has not written.

The SDK session of each Project (`conversation.sdkSession`, `setSdkSession`) is kept in the workstation's own area
(the SDK's files are this workstation's, under `<data>/conversation/`); `null` clears it.

Nothing here logs, writes or answers a key or a token, other than the tokens `ai.openTurn` hands to the main process.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Callable, Final

from ..errors import UNDEFINED
from ..registry import rpc
from ..server.roles import registry_for
from .model_prices import whole_cents
from .projects import refresh_month_spend
from .rules import is_known_role, project_archived_reason
from .text import format_usd, js_string, plural

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# Where a Guard keeps its turns, and the address of its Anthropic proxy, among its per-Guard values (`k.runtime`).
RUNTIME_KEY: Final = "aiTurns"
PROXY_URL_KEY: Final = "anthropicProxyUrl"

# The Roles of one turn: the Coordinator, and the two it hands work to.
LOOP_ROLES: Final = ("coordinator", "material", "technical")
# The spend line the conversation's cost goes to (data/projects.ts).
CLAUDE_LINE: Final = "Claude, for the Roles"
CONVERSATION_KEY: Final = "key-anthropic"
SDK_SESSIONS_AREA: Final = "aiSessions"

TURN_IDLE_S: Final = 30 * 60
TURN_LIFETIME_S: Final = 2 * 60 * 60
SETTLED_KEPT: Final = 200

NOT_SERVED: Final = "This Guard does not serve the conversation. The app starts the Guard that does."
UNREADABLE_MESSAGE: Final = "The Guard could not read this message."
UNREADABLE_SESSION: Final = "The Guard could not read this conversation's session."

AUTHOR_KINDS: Final = ("person", "role", "guard")
BLOCK_TYPES: Final = (
    "text",
    "attachment",
    "plan",
    "quote",
    "change",
    "look-result",
    "refusal",
    "outcome",
    "picture",
    "notice",
    "proposal",
    "workflow-run",
    "review",
)
_SDK_SESSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$")


def cap_reached_reason(project_name: str, spent_cents: int, cap_cents: int) -> str:
    return (
        f"{project_name} has spent {format_usd(spent_cents)} of its {format_usd(cap_cents)} monthly cap, so the "
        "conversation stops here. Raise the cap in Settings to go on."
    )


def _digest(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


# ---------------------------------------------------------------- the turns, in memory
@dataclass(eq=False)
class Turn:
    """One open turn. Its proxy token is kept only as a SHA-256 digest; its cost is exact cents until it is written."""

    id: str
    project_id: str
    digest: bytes
    opened: float
    last_used: float
    calls: int = 0
    cost: Decimal = Decimal(0)
    in_flight: int = 0
    settled: bool = False

    @property
    def cents(self) -> int:
        return whole_cents(self.cost)


class TurnRegistry:
    """The open turns of one Guard. Its own lock, never the kernel's, so the proxy can check a token at once."""

    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        *,
        idle_s: float = TURN_IDLE_S,
        lifetime_s: float = TURN_LIFETIME_S,
    ) -> None:
        self.clock = clock
        self.idle_s = idle_s
        self.lifetime_s = lifetime_s
        self._lock = threading.Lock()
        self._open: dict[str, Turn] = {}
        self._settled: OrderedDict[str, int] = OrderedDict()

    def open(self, project_id: str) -> tuple[Turn, str]:
        """A new turn for the Project, and its proxy token (answered once, kept only as a digest)."""
        token = secrets.token_urlsafe(32)
        now = self.clock()
        with self._lock:
            turn_id = "turn-" + secrets.token_hex(8)
            while turn_id in self._open or turn_id in self._settled:
                turn_id = "turn-" + secrets.token_hex(8)
            turn = Turn(turn_id, project_id, _digest(token), now, now)
            self._open[turn_id] = turn
        return turn, token

    def get(self, turn_id: object) -> Turn | None:
        """An open turn (not written yet), ended by time or not."""
        if not isinstance(turn_id, str):
            return None
        with self._lock:
            return self._open.get(turn_id)

    def _ended(self, turn: Turn, now: float) -> bool:
        if now - turn.opened > self.lifetime_s:
            return True
        return turn.in_flight == 0 and now - turn.last_used > self.idle_s

    def admit(self, turn_id: object, token: object) -> Turn | None:
        """The turn a call names, when its token is this turn's and the turn has not ended. Else None."""
        if not isinstance(turn_id, str) or not isinstance(token, str) or not token:
            return None
        given = _digest(token)
        now = self.clock()
        with self._lock:
            turn = self._open.get(turn_id)
            if turn is None or turn.settled or not hmac.compare_digest(given, turn.digest) or self._ended(turn, now):
                return None
            turn.last_used = now
            return turn

    def due(self) -> list[Turn]:
        """Turns that ended by time and are not written yet."""
        now = self.clock()
        with self._lock:
            return [t for t in self._open.values() if not t.settled and self._ended(t, now)]

    def open_cents(self, project_id: str) -> int:
        """What the Project's turns not written yet have spent, each in whole cents as it will be written."""
        with self._lock:
            return sum(t.cents for t in self._open.values() if t.project_id == project_id and not t.settled)

    def begin(self, turn: Turn) -> None:
        with self._lock:
            turn.in_flight += 1
            turn.last_used = self.clock()

    def end(self, turn: Turn) -> None:
        with self._lock:
            turn.in_flight = max(0, turn.in_flight - 1)
            turn.last_used = self.clock()

    def add_call(self, turn: Turn) -> bool:
        """Counts one priced call. False when the turn was written already."""
        with self._lock:
            if turn.settled:
                return False
            turn.calls += 1
            return True

    def add_cost(self, turn: Turn, cents: Decimal) -> bool:
        """Adds what a call spent. False when the turn was written already: the caller writes it with `settle_late`."""
        with self._lock:
            if turn.settled:
                return False
            turn.cost += cents
            return True

    def settle(self, turn: Turn) -> tuple[int, int] | None:
        """Ends the turn for good (its token no longer admits a call): its calls and its cost in whole cents, once."""
        with self._lock:
            if turn.settled:
                return None
            turn.settled = True
            self._open.pop(turn.id, None)
            cents = turn.cents
            self._settled[turn.id] = cents
            while len(self._settled) > SETTLED_KEPT:
                self._settled.popitem(last=False)
            return turn.calls, cents

    def settled_cents(self, turn_id: object) -> int | None:
        if not isinstance(turn_id, str):
            return None
        with self._lock:
            return self._settled.get(turn_id)

    def __len__(self) -> int:
        with self._lock:
            return len(self._open)


_made = threading.Lock()


def turns_for(k: GuardKernel) -> TurnRegistry:
    """The Guard's one registry of turns, made on first use."""
    with _made:
        found = k.runtime.get(RUNTIME_KEY)
        if not isinstance(found, TurnRegistry):
            found = TurnRegistry()
            k.runtime[RUNTIME_KEY] = found
        return found


def proxy_base(k: GuardKernel) -> str | None:
    """`<guard>/anthropic`, while the Anthropic proxy serves this Guard (server/anthropic_proxy.py). Else None."""
    served = k.runtime.get(PROXY_URL_KEY)
    return served() if callable(served) else None


def _mcp_base(k: GuardKernel) -> str | None:
    from ..server.mcp import mcp_url

    return mcp_url(k)


# ---------------------------------------------------------------- writing spend (under the kernel's lock)
def record_spend(k: GuardKernel, project_id: str, summary: str, cents: int) -> None:
    """One History `spend` entry and the Project's spend line for Claude, which rise with `spendCents`."""
    refresh_month_spend(k)
    project = k.project(project_id)
    if cents > 0:
        lines = k.state["spendLines"].setdefault(project_id, [])
        line = next((entry for entry in lines if entry.get("label") == CLAUDE_LINE), None)
        if line is not None:
            line["cents"] += cents
        else:
            lines.append({"label": CLAUDE_LINE, "cents": cents})
        project["spendCents"] += cents
    k.store.append_history(
        {
            "projectId": project_id,
            "kind": "spend",
            "summary": summary,
            "person": k.person()["name"],
            "role": "coordinator",
            "costCents": cents,
        }
    )
    key = next((x for x in k.state["keys"] if x.get("id") == CONVERSATION_KEY), None)
    if key is not None:
        key["lastUsedAt"] = k.now()
    k.store.emit(["history", "projects", "settings"], project_id)


def settle(k: GuardKernel, turn: Turn) -> int:
    """Closes one turn: its tokens end, and its cost is written once. Answers its cost in whole cents."""
    turns = turns_for(k)
    settled = turns.settle(turn)
    registry_for(k).revoke_session(turn.id)
    if settled is None:
        return turns.settled_cents(turn.id) or 0
    calls, cents = settled
    if calls > 0:
        record_spend(k, turn.project_id, f"Conversation: {plural(calls, 'call')}", cents)
    return cents


def settle_due(k: GuardKernel) -> None:
    """Writes every turn that ended by time without being closed."""
    for turn in turns_for(k).due():
        settle(k, turn)


def check_call(k: GuardKernel, turn: Turn) -> tuple[str, str] | None:
    """Why the turn's next call may not go out, as (refusal code, sentence), or None when it may. Read on live state,
    at the moment of the call (P2). Takes the kernel's lock and writes the state back."""
    with k.lock:
        try:
            refresh_month_spend(k)
            project = k.project(turn.project_id)
            if project.get("archived"):
                return "project-archived", project_archived_reason(project["name"])
            spent = project["spendCents"] + turns_for(k).open_cents(turn.project_id)
            if spent >= project["capCents"]:
                return "cap-exceeded", cap_reached_reason(project["name"], spent, project["capCents"])
            return None
        finally:
            k.persist()


def settle_late(k: GuardKernel, project_id: str, cost: Decimal) -> None:
    """What a call spent after its turn was written. Takes the kernel's lock and writes the state back."""
    cents = whole_cents(cost)
    if cents <= 0:
        return
    with k.lock:
        try:
            record_spend(k, project_id, "Conversation: a call that finished after its turn closed", cents)
        finally:
            k.persist()


# ---------------------------------------------------------------- the app-internal methods
@rpc("ai.openTurn")
def open_turn(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        settle_due(k)
        project = k.require_not_archived(project_id)
        mcp, proxy = _mcp_base(k), proxy_base(k)
        if mcp is None or proxy is None:
            k.fail("invalid-state", NOT_SERVED)
        refresh_month_spend(k)
        turns = turns_for(k)
        headroom = max(0, project["capCents"] - project["spendCents"] - turns.open_cents(project["id"]))
        turn, proxy_token = turns.open(project["id"])
        roles = registry_for(k)
        return {
            "turnId": turn.id,
            "roleTokens": {role: roles.issue(project["id"], turn.id, role) for role in LOOP_ROLES},
            "mcpUrl": mcp,
            "proxyBaseUrl": f"{proxy}/{turn.id}",
            "proxyToken": proxy_token,
            "headroomCents": headroom,
        }

    return k.reply(answer)


@rpc("ai.closeTurn")
def close_turn(k: Any, turn_id: Any) -> Any:
    def answer() -> Any:
        turns = turns_for(k)
        turn = turns.get(turn_id)
        if turn is not None:
            cents = settle(k, turn)
        else:
            known = turns.settled_cents(turn_id)
            if known is None:
                k.fail("not-found", f"There is no turn {js_string(turn_id)}.")
            cents = known
        settle_due(k)
        return {"costCents": cents}

    return k.reply(answer)


def _author(k: Any, author: Any) -> dict[str, Any]:
    """Who wrote a message. A person is always this Seat's person, as the Guard records it."""
    kind = author.get("kind") if isinstance(author, dict) else None
    if kind not in AUTHOR_KINDS:
        k.fail("invalid-input", UNREADABLE_MESSAGE)
    if kind == "person":
        return {"kind": "person", "person": k.person()}
    if kind == "role":
        role = author.get("role")
        if not is_known_role(role):
            k.fail("invalid-input", UNREADABLE_MESSAGE)
        return {"kind": "role", "role": role}
    return {"kind": "guard"}


def _blocks(k: Any, blocks: Any) -> list[dict[str, Any]]:
    if not isinstance(blocks, list) or not blocks:
        k.fail("invalid-input", UNREADABLE_MESSAGE)
    for block in blocks:
        if not isinstance(block, dict) or block.get("type") not in BLOCK_TYPES:
            k.fail("invalid-input", UNREADABLE_MESSAGE)
    return blocks


@rpc("conversation.appendMessage")
def append_message(k: Any, project_id: Any, author: Any, blocks: Any) -> Any:
    def answer() -> Any:
        settle_due(k)
        k.project(project_id)
        return k.say(project_id, _author(k, author), _blocks(k, blocks))

    return k.reply(answer)


@rpc("conversation.sdkSession")
def sdk_session(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        settle_due(k)
        k.project(project_id)
        found = k.area(SDK_SESSIONS_AREA, dict).get(project_id)
        return found if isinstance(found, str) else None

    return k.reply(answer)


@rpc("conversation.setSdkSession")
def set_sdk_session(k: Any, project_id: Any, sdk_session_id: Any) -> Any:
    def answer() -> Any:
        settle_due(k)
        k.project(project_id)
        sessions = k.area(SDK_SESSIONS_AREA, dict)
        if sdk_session_id is None:
            sessions.pop(project_id, None)
        elif isinstance(sdk_session_id, str) and _SDK_SESSION.match(sdk_session_id):
            sessions[project_id] = sdk_session_id
        else:
            k.fail("invalid-input", UNREADABLE_SESSION)
        return UNDEFINED

    return k.reply(answer)


__all__ = [
    "CLAUDE_LINE",
    "LOOP_ROLES",
    "PROXY_URL_KEY",
    "Turn",
    "TurnRegistry",
    "cap_reached_reason",
    "check_call",
    "proxy_base",
    "record_spend",
    "settle",
    "settle_due",
    "settle_late",
    "turns_for",
]
