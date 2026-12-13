"""The ceiling check of C7, made before the core submit path, and the AI's two calls as the MCP routes make them.

Who asks is a `Principal`: Claude Code on `/mcp` (no Role of its own: each request names the Role it asks as), or one
Role token on `/mcp/role/<roleId>` (the token's Role and Project, nothing else). In order, for `guard_submit`:

1. A token's session must still be open (checked again here, at the moment of the decision, P2).
2. On a Role route a request that leaves out its Role or Project gets the token's; then the shape is checked as
   `tools.submit` checks it.
3. A request naming another Role or another Project than its token's is refused (`role-ceiling`).
4. The Role must be one on the Guard's own list, and the action within that Role's ceiling: on its `calls` in the
   Guard's Role table (`k.state["roles"]`, read now), except a Free Script, which only `FREE_SCRIPT_ROLES` may send,
   whatever the Role's calls say. Refused with `role-ceiling`.
   A refusal of 3 or 4 is written to History as a `request` then a `refusal`, as a Locked Set refusal is.
5. Only then the registered `tools.submit` handler: the core's own checks follow there.

What a request is (Free Script or not, its level) comes from the Guard's tables (P1), never from the request.
`guard_check_decision` answers a Change of the token's Project only; any other answers as a Change that does not exist.

The picture rule: a Look that made a picture (`viewport.grab`, `region.render`) sends it back as a picture on a Cloud
Allowed Project; on an NDA Project never, and the answer says it was withheld. The file comes from `k.pictures`,
where the submit path keeps each picture it made; the Project's setting is read after the request ran.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Final

from ..errors import GuardError
from .rules import classify, is_known_role, request_shape_problem, unknown_role_reason
from .text import ROLE_LABELS, js_string

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The only Roles that may send a Free Script (C7), whatever their calls in the Role table say.
FREE_SCRIPT_ROLES: Final[frozenset[str]] = frozenset({"technical"})

# The Looks that make a picture, which the picture rule may send back.
PICTURE_ACTIONS: Final[tuple[str, ...]] = ("viewport.grab", "region.render")
PICTURE_TYPES: Final[dict[str, str]] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}

FREE_SCRIPT_TEXT: Final = "Run a Free Script"
NO_KNOWN_ROLE: Final = "A request with no known Role"
SESSION_ENDED: Final = "This conversation has ended, so the Guard no longer answers it. Nothing was sent."
PICTURE_UNREADABLE: Final = "The picture could not be read, so it was not sent."


def ceiling_reason(what: str, role: str) -> str:
    label = ROLE_LABELS[role]
    return f"{what} is above the {label} Role's ceiling. The {label} Role may call only what Settings lists for it."


def free_script_reason(role: str) -> str:
    allowed = " and ".join(f"the {ROLE_LABELS[r]} Role" for r in sorted(FREE_SCRIPT_ROLES))
    return f"A Free Script is above the {ROLE_LABELS[role]} Role's ceiling. Only {allowed} may propose one, and it waits for a person."


def another_role_reason(role: str) -> str:
    return f"The {ROLE_LABELS[role]} Role asked as another Role. In this conversation each Role asks the Guard only for itself."


def another_project_reason(role: str, project_name: str) -> str:
    return f"The {ROLE_LABELS[role]} Role asked about another Project. In this conversation the Guard answers only for {project_name}."


def withheld_reason(project_name: str) -> str:
    return f"The picture was withheld: {project_name} is an NDA Project, so no picture leaves the studio."


def _always() -> bool:
    return True


@dataclass(frozen=True)
class Principal:
    """Who asks through MCP. `role` and `project_id` are a Role token's; both None for Claude Code on `/mcp`."""

    role: str | None = None
    project_id: str | None = None
    # Whether the token is still issued, asked again at the moment of each decision.
    live: Callable[[], bool] = field(default=_always, compare=False)

    @property
    def route(self) -> str:
        """For the log: which route, never a token."""
        return "claude-code" if self.role is None else f"role {self.role}"


@dataclass(frozen=True)
class Picture:
    file_name: str
    mime_type: str
    data: bytes


@dataclass(frozen=True)
class SubmitAnswer:
    """The RequestOutcome, the pictures that go back with it, and the sentence saying a picture was withheld."""

    outcome: dict[str, Any]
    pictures: tuple[Picture, ...] = ()
    withheld: str | None = None


# ---------------------------------------------------------------- the checks
def _require_live(principal: Principal) -> None:
    if not principal.live():
        raise GuardError("invalid-state", SESSION_ENDED)


def with_identity(given: Any, principal: Principal) -> Any:
    """On a Role route, a request that leaves out its Role or Project gets the token's. Anything else is unchanged."""
    if principal.role is None or not isinstance(given, dict):
        return given
    request = dict(given)
    if request.get("role") is None:
        request["role"] = principal.role
    if request.get("projectId") is None:
        request["projectId"] = principal.project_id
    return request


def is_free_script(k: GuardKernel, request: dict[str, Any]) -> bool:
    """A Free Script by the Guard's tables: its request kind, the Typed Action that proposes one, or an Extension
    Command whose Change kind the Hub gives as a Free Script."""
    if request.get("requestKind") == "free-script" or request.get("action") == "free-script.propose":
        return True
    classified = classify(request, k.state.get("extensions") or [])
    return bool(classified["ok"] and classified["classification"]["kind"] == "free-script")  # type: ignore[typeddict-item]


def role_calls(k: GuardKernel, role: str) -> list[dict[str, Any]]:
    """The Role's calls in the Guard's Role table, as it stands now."""
    setting = next((r for r in k.state.get("roles") or [] if isinstance(r, dict) and r.get("role") == role), None)
    calls = setting.get("calls") if setting else None
    return [c for c in calls or [] if isinstance(c, dict)]


def within_ceiling(k: GuardKernel, role: str, request: dict[str, Any]) -> bool:
    """The C7 check: the action is on the Role's calls; a Free Script only from `FREE_SCRIPT_ROLES`."""
    if not is_known_role(role):
        return False
    if is_free_script(k, request):
        return role in FREE_SCRIPT_ROLES
    return any(c.get("action") == request.get("action") for c in role_calls(k, role))


def _describe(k: GuardKernel, request: dict[str, Any]) -> str:
    """The request in plain words for History: the Guard's own label for the action, from its Role table."""
    if is_free_script(k, request):
        return FREE_SCRIPT_TEXT
    action = request.get("action")
    for setting in k.state.get("roles") or []:
        for call in (setting.get("calls") or []) if isinstance(setting, dict) else []:
            if isinstance(call, dict) and call.get("action") == action and isinstance(call.get("label"), str):
                return call["label"]
    return action if isinstance(action, str) else js_string(action)


def _level(k: GuardKernel, request: dict[str, Any]) -> str | None:
    classified = classify(request, k.state.get("extensions") or [])
    return classified["classification"]["level"] if classified["ok"] else None  # type: ignore[typeddict-item]


def _refuse(k: GuardKernel, project_id: str, role: str | None, request: dict[str, Any], code: str, reason: str) -> dict[str, Any]:
    """Writes the request and its refusal to History, as the core writes a Locked Set refusal, and answers it."""
    known = role if is_known_role(role) else None
    describe = _describe(k, request)
    level = _level(k, request)
    person = k.person()
    k.store.append_history(
        {
            "projectId": project_id,
            "kind": "request",
            "summary": f"{ROLE_LABELS[known] if known else NO_KNOWN_ROLE} asked: {describe}.",
            "person": person["name"],
            "role": known,
            "level": level,
        }
    )
    k.store.emit(["history"], project_id)
    refusal = {"code": code, "reason": reason, "objectNames": []}
    k.record_refusal(project_id, refusal, {"person": person, "role": known, "level": level}, describe)
    return {"status": "refused", "refusal": refusal}


def _identity_refusal(k: GuardKernel, principal: Principal, request: dict[str, Any]) -> dict[str, Any] | None:
    """A Role token speaks for its own Role in its own Project only. Written to the token's Project's History."""
    if principal.role is None or principal.project_id is None:
        return None
    if request["role"] == principal.role and request["projectId"] == principal.project_id:
        return None
    own = k.project(principal.project_id)
    if request["projectId"] != principal.project_id:
        reason = another_project_reason(principal.role, own["name"])
    else:
        reason = another_role_reason(principal.role)
    return _refuse(k, own["id"], principal.role, request, "role-ceiling", reason)


def _ceiling_refusal(k: GuardKernel, request: dict[str, Any]) -> dict[str, Any] | None:
    role = request["role"]
    project_id = request["projectId"]
    if not is_known_role(role):
        # The core would refuse it the same way; it never gets that far.
        return _refuse(k, project_id, None, request, "unknown-action", unknown_role_reason(role))
    if within_ceiling(k, role, request):
        return None
    if is_free_script(k, request):
        return _refuse(k, project_id, role, request, "role-ceiling", free_script_reason(role))
    return _refuse(k, project_id, role, request, "role-ceiling", ceiling_reason(_describe(k, request), role))


# ---------------------------------------------------------------- the picture rule
def _picture_files(request: dict[str, Any], outcome: Any) -> list[str]:
    if request.get("requestKind") != "typed-action" or request.get("action") not in PICTURE_ACTIONS:
        return []
    if not isinstance(outcome, dict) or outcome.get("status") != "done" or outcome.get("level") != "look":
        return []
    rows = outcome.get("rows")
    if not isinstance(rows, list):
        return []
    return [r["value"] for r in rows if isinstance(r, dict) and r.get("label") == "Picture" and isinstance(r.get("value"), str)]


def _read_picture(path: Path | None, file_name: str) -> Picture | None:
    if path is None:
        return None
    mime_type = PICTURE_TYPES.get(Path(path).suffix.lower())
    if mime_type is None:
        return None
    try:
        data = Path(path).read_bytes()
    except OSError:
        return None
    if not data:
        return None
    # A large render or viewport grab is shrunk to what the model takes before it is sent (Cloud Allowed only).
    from ..areas.pictures import fit_for_model

    fitted = fit_for_model(data, mime_type)
    if fitted is None:
        return None
    data, mime_type = fitted
    return Picture(file_name, mime_type, data)


def picture_rule(k: GuardKernel, request: dict[str, Any], outcome: Any) -> SubmitAnswer:
    """The answer with the pictures a Look made: sent on a Cloud Allowed Project, withheld on any other."""
    files = _picture_files(request, outcome)
    if not files:
        return SubmitAnswer(outcome)
    project = k.project(request["projectId"])
    if project.get("setting") != "cloud-allowed":
        return SubmitAnswer(outcome, (), withheld_reason(project["name"]))
    pictures = [_read_picture(k.pictures.get((project["id"], name)), name) for name in files]
    sent = tuple(p for p in pictures if p is not None)
    return SubmitAnswer(outcome, sent, None if len(sent) == len(files) else PICTURE_UNREADABLE)


# ---------------------------------------------------------------- the two calls
def submit(k: GuardKernel, principal: Principal, given: Any) -> SubmitAnswer:
    """`guard_submit`: the ceiling check, then the registered `tools.submit` handler, then the picture rule."""
    with k.lock:
        _require_live(principal)
        request = with_identity(given, principal)
        problem = request_shape_problem(request)
        if problem:
            raise GuardError("invalid-input", problem)
        refused = _identity_refusal(k, principal, request)
        if refused is not None:
            return SubmitAnswer(refused)
        k.project(request["projectId"])
        refused = _ceiling_refusal(k, request)
        if refused is not None:
            return SubmitAnswer(refused)
        outcome = k.call("tools.submit", [request])
        return picture_rule(k, request, outcome)


def check_decision(k: GuardKernel, principal: Principal, change_id: Any) -> Any:
    """`guard_check_decision`: a Change of the token's Project only, then the registered `tools.checkDecision`."""
    with k.lock:
        _require_live(principal)
        if principal.project_id is not None:
            change = next((c for c in k.state["changes"] if c.get("id") == change_id), None)
            if change is None or change.get("projectId") != principal.project_id:
                # The same answer as a Change that does not exist: another Project's Changes are not this caller's.
                raise GuardError("not-found", f"There is no Change {js_string(change_id)}.")
        return k.call("tools.checkDecision", [change_id])


__all__ = [
    "FREE_SCRIPT_ROLES",
    "PICTURE_ACTIONS",
    "Picture",
    "Principal",
    "SubmitAnswer",
    "check_decision",
    "is_free_script",
    "picture_rule",
    "submit",
    "with_identity",
    "within_ceiling",
]
