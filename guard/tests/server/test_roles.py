"""Role tokens (server/roles.py) and the ceiling check of C7 (core/ceilings.py), on a Guard over the sample world.

`tools.submit` and `tools.checkDecision` are stood in for with `registry.overriding`, so these tests prove only what
happens before the core submit path, and never depend on it.
"""

from __future__ import annotations

import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Iterator

import pytest
from PIL import Image

from sthyra_guard import registry
from sthyra_guard.core import ceilings
from sthyra_guard.core.ceilings import FREE_SCRIPT_ROLES, Principal
from sthyra_guard.core.text import ROLE_LABELS
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server.roles import RoleToken, RoleTokenRegistry, registry_for

CLAUDE_CODE = Principal()


class Stand:
    """Stands in for `tools.submit` and `tools.checkDecision`: records what reached them and answers as told."""

    def __init__(self) -> None:
        self.submitted: list[dict[str, Any]] = []
        self.checked: list[Any] = []
        self.answer: Any = {"status": "done", "level": "look", "rows": [{"label": "Objects", "value": "3"}]}

    def submit(self, k: GuardKernel, request: Any) -> Any:
        self.submitted.append(request)
        return self.answer(k, request) if callable(self.answer) else self.answer

    def check(self, k: GuardKernel, change_id: Any) -> Any:
        self.checked.append(change_id)
        change = k.change(change_id)
        return {"changeId": change["id"], "state": change["state"]}


@pytest.fixture
def stand() -> Iterator[Stand]:
    s = Stand()
    with registry.overriding("tools.submit", s.submit), registry.overriding("tools.checkDecision", s.check):
        yield s


def role_principal(k: GuardKernel, project_id: str, role: str, session: str = "sess-1") -> Principal:
    tokens = registry_for(k)
    entry = tokens.validate(tokens.issue(project_id, session, role))
    assert entry is not None
    return Principal(role=entry.role, project_id=entry.project_id, live=lambda: tokens.active(entry))


def ask(role: str, action: str, project: str = "veranza", kind: str = "typed-action", **more: Any) -> dict[str, Any]:
    return {"projectId": project, "role": role, "requestKind": kind, "action": action, **more}


def last_two(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    return k.store.read_history(project_id)[-2:]


# ---------------------------------------------------------------- tokens
def test_a_token_is_random_url_safe_text_issued_for_one_project_session_and_role() -> None:
    tokens = RoleTokenRegistry()
    a = tokens.issue("veranza", "sess-1", "material")
    b = tokens.issue("veranza", "sess-1", "material")
    assert a != b
    assert re.fullmatch(r"[A-Za-z0-9_-]{43,}", a)
    entry = tokens.validate(a)
    assert entry == entry and isinstance(entry, RoleToken)
    assert (entry.project_id, entry.session_id, entry.role) == ("veranza", "sess-1", "material")
    assert tokens.active(entry)


def test_only_tokens_the_guard_issued_validate() -> None:
    tokens = RoleTokenRegistry()
    token = tokens.issue("veranza", "sess-1", "technical")
    for wrong in (None, "", 42, token[:-1], token + "x", token.upper(), b"bytes"):
        assert tokens.validate(wrong) is None, wrong


def test_the_registry_keeps_no_token_only_its_digest() -> None:
    tokens = RoleTokenRegistry()
    token = tokens.issue("veranza", "sess-1", "coordinator")
    held = repr(vars(tokens)) + repr(list(vars(tokens)["_by_digest"].values()))
    assert token not in held


def test_revoking_a_session_ends_its_tokens_and_no_others() -> None:
    tokens = RoleTokenRegistry()
    ending = [tokens.issue("veranza", "sess-1", role) for role in ("coordinator", "material", "technical")]
    other = tokens.issue("alder", "sess-2", "material")
    entries = [tokens.validate(t) for t in ending]
    assert tokens.revoke_session("sess-1") == 3
    assert all(tokens.validate(t) is None for t in ending)
    assert not any(tokens.active(e) for e in entries if e is not None)
    assert tokens.validate(other) is not None
    assert tokens.revoke_session("sess-1") == 0 and len(tokens) == 1


@pytest.mark.parametrize(("project", "session", "role"), [("veranza", "sess-1", "admin"), ("veranza", "sess-1", "__proto__"), ("", "s", "material"), ("veranza", "", "material"), ("veranza", "s", None)])
def test_a_token_is_issued_only_for_a_known_role_project_and_session(project: str, session: str, role: Any) -> None:
    with pytest.raises(ValueError):
        RoleTokenRegistry().issue(project, session, role)


def test_one_registry_per_guard(world: GuardKernel) -> None:
    assert registry_for(world) is registry_for(world)
    other = SimpleNamespace(runtime={})
    assert registry_for(other) is registry_for(other) is not registry_for(world)  # type: ignore[arg-type]


# ---------------------------------------------------------------- the ceiling
def test_every_call_in_the_role_table_is_within_its_ceiling(world: GuardKernel) -> None:
    for setting in world.state["roles"]:
        for call in setting["calls"]:
            kind = "extension-command" if call["action"].split(".")[0] in {e["id"] for e in world.state["extensions"]} else "typed-action"
            assert ceilings.within_ceiling(world, setting["role"], ask(setting["role"], call["action"], kind=kind)), call


@pytest.mark.parametrize(
    ("role", "action"),
    [
        ("coordinator", "material.assign"),
        ("coordinator", "object.transform"),
        ("material", "paths.relink"),
        ("material", "object.set-aside"),
        ("technical", "material.assign"),
        ("visualisation", "scene.summary"),
        ("material", "nothing.known"),
    ],
)
def test_an_action_off_the_roles_calls_is_refused_with_history(world: GuardKernel, stand: Stand, role: str, action: str) -> None:
    answer = ceilings.submit(world, CLAUDE_CODE, ask(role, action))
    assert answer.outcome["status"] == "refused"
    assert answer.outcome["refusal"]["code"] == "role-ceiling"
    assert "ceiling" in answer.outcome["refusal"]["reason"]
    assert stand.submitted == [], "the core submit path is never reached"
    request, refusal = last_two(world, "veranza")
    assert (request["kind"], refusal["kind"]) == ("request", "refusal")
    assert request["role"] == role and refusal["role"] == role and request["person"] == "Meera"
    assert request["summary"].startswith(f"{ROLE_LABELS[role]} asked: ")
    assert refusal["summary"] == answer.outcome["refusal"]["reason"]


def test_the_history_reads_in_the_guards_own_words(world: GuardKernel, stand: Stand) -> None:
    answer = ceilings.submit(world, CLAUDE_CODE, ask("material", "paths.relink"))
    request, refusal = last_two(world, "veranza")
    assert request["summary"] == "Material asked: Relink file paths."
    assert request["level"] == "change"
    assert refusal["summary"] == "Relink file paths is above the Material Role's ceiling. The Material Role may call only what Settings lists for it."
    assert answer.outcome == {"status": "refused", "refusal": {"code": "role-ceiling", "reason": refusal["summary"], "objectNames": []}}
    assert world.project("veranza")["lastActivityText"] == "Refused by the Guard: Relink file paths"


def test_a_call_within_the_ceiling_goes_on_to_tools_submit(world: GuardKernel, stand: Stand) -> None:
    before = len(world.store.read_history("veranza"))
    answer = ceilings.submit(world, CLAUDE_CODE, ask("coordinator", "scene.summary", objectIds=["obj-1"]))
    assert answer.outcome == stand.answer and answer.pictures == () and answer.withheld is None
    assert stand.submitted == [ask("coordinator", "scene.summary", objectIds=["obj-1"])]
    assert len(world.store.read_history("veranza")) == before, "the ceiling check writes nothing when it passes"


def test_the_role_table_is_read_live(world: GuardKernel, stand: Stand) -> None:
    material = next(r for r in world.state["roles"] if r["role"] == "material")
    assert not ceilings.within_ceiling(world, "material", ask("material", "lights.list"))
    material["calls"].append({"action": "lights.list", "label": "List the lights", "level": "look"})
    assert ceilings.within_ceiling(world, "material", ask("material", "lights.list"))
    material["calls"].pop()
    assert ceilings.submit(world, CLAUDE_CODE, ask("material", "lights.list")).outcome["status"] == "refused"


def test_only_technical_may_send_a_free_script(world: GuardKernel, stand: Stand) -> None:
    assert FREE_SCRIPT_ROLES == frozenset({"technical"})
    script = {"script": "print(1)", "language": "python", "purpose": "Count"}
    material = ceilings.submit(world, CLAUDE_CODE, ask("material", "free-script.propose", kind="free-script", values=script))
    assert material.outcome["refusal"]["code"] == "role-ceiling"
    assert material.outcome["refusal"]["reason"] == (
        "A Free Script is above the Material Role's ceiling. Only the Technical Role may propose one, and it waits for a person."
    )
    assert last_two(world, "veranza")[0]["summary"] == "Material asked: Run a Free Script."
    assert stand.submitted == []
    technical = ceilings.submit(world, CLAUDE_CODE, ask("technical", "free-script.propose", kind="free-script", values=script))
    assert technical.outcome == stand.answer
    assert stand.submitted[-1]["requestKind"] == "free-script"


@pytest.mark.parametrize(
    "request_",
    [
        # The request kind makes it a Free Script whatever the action says, so an allowed action does not open it.
        ask("coordinator", "scene.summary", kind="free-script", values={"script": "x"}),
        ask("material", "material.assign", kind="free-script", values={"script": "x"}),
        # The Typed Action that proposes one.
        ask("material", "free-script.propose"),
    ],
)
def test_every_way_of_sending_a_free_script_is_held_to_the_free_script_roles(world: GuardKernel, stand: Stand, request_: dict[str, Any]) -> None:
    assert ceilings.is_free_script(world, request_)
    answer = ceilings.submit(world, CLAUDE_CODE, request_)
    assert answer.outcome["refusal"]["code"] == "role-ceiling" and stand.submitted == []


def test_an_extension_command_the_hub_makes_a_free_script_is_one(world: GuardKernel, stand: Stand) -> None:
    command = next(c for e in world.state["extensions"] if e["id"] == "matforge" for c in e["commands"] if c["id"] == "assign")
    command["changeKind"] = "free-script"
    try:
        assert ceilings.is_free_script(world, ask("material", "matforge.assign", kind="extension-command"))
        assert not ceilings.within_ceiling(world, "material", ask("material", "matforge.assign", kind="extension-command"))
    finally:
        command["changeKind"] = "assign-material"
    assert ceilings.within_ceiling(world, "material", ask("material", "matforge.assign", kind="extension-command"))


def test_an_unknown_role_is_refused_as_the_core_refuses_it(world: GuardKernel, stand: Stand) -> None:
    answer = ceilings.submit(world, CLAUDE_CODE, ask("admin", "scene.summary"))
    assert answer.outcome["refusal"] == {
        "code": "unknown-action",
        "reason": "admin is not one of the ten Roles. The Guard answers only the Roles on its own list.",
        "objectNames": [],
    }
    request, _ = last_two(world, "veranza")
    assert request["summary"] == "A request with no known Role asked: Summarise the scene." and request["role"] is None
    assert stand.submitted == []


def test_the_shape_is_checked_first_and_nothing_is_written(world: GuardKernel, stand: Stand) -> None:
    before = len(world.store.read_history("veranza"))
    for wrong in (None, [], ask("material", "material.details", objectIds="obj-1"), {"projectId": "veranza", "role": "material"}):
        with pytest.raises(GuardError) as caught:
            ceilings.submit(world, CLAUDE_CODE, wrong)
        assert caught.value.code == "invalid-input"
    assert len(world.store.read_history("veranza")) == before and stand.submitted == []


def test_a_project_that_does_not_exist_is_not_found(world: GuardKernel, stand: Stand) -> None:
    with pytest.raises(GuardError) as caught:
        ceilings.submit(world, CLAUDE_CODE, ask("coordinator", "scene.summary", project="nowhere"))
    assert caught.value.code == "not-found" and stand.submitted == []


# ---------------------------------------------------------------- a Role token's identity
def test_a_token_fills_in_its_own_role_and_project(world: GuardKernel, stand: Stand) -> None:
    principal = role_principal(world, "alder", "material")
    ceilings.submit(world, principal, {"requestKind": "typed-action", "action": "material.details", "values": {"name": "Oak"}})
    assert stand.submitted[-1]["role"] == "material" and stand.submitted[-1]["projectId"] == "alder"


def test_a_token_naming_another_role_is_refused(world: GuardKernel, stand: Stand) -> None:
    principal = role_principal(world, "veranza", "material")
    answer = ceilings.submit(world, principal, ask("technical", "scene.dependencies"))
    assert answer.outcome["refusal"]["code"] == "role-ceiling"
    assert answer.outcome["refusal"]["reason"] == "The Material Role asked as another Role. In this conversation each Role asks the Guard only for itself."
    request, refusal = last_two(world, "veranza")
    assert (request["kind"], refusal["kind"], request["role"]) == ("request", "refusal", "material")
    assert stand.submitted == []


def test_a_token_naming_another_project_is_refused_in_its_own_projects_history(world: GuardKernel, stand: Stand) -> None:
    principal = role_principal(world, "veranza", "coordinator")
    alder_before = len(world.store.read_history("alder"))
    answer = ceilings.submit(world, principal, ask("coordinator", "scene.summary", project="alder"))
    assert answer.outcome["refusal"] == {
        "code": "role-ceiling",
        "reason": "The Coordinator Role asked about another Project. In this conversation the Guard answers only for Trifecta Veranza.",
        "objectNames": [],
    }
    assert [e["kind"] for e in last_two(world, "veranza")] == ["request", "refusal"]
    assert len(world.store.read_history("alder")) == alder_before
    # Even a Project that does not exist is answered as a refusal, never as a lookup of it.
    assert ceilings.submit(world, principal, ask("coordinator", "scene.summary", project="nowhere")).outcome["status"] == "refused"
    assert stand.submitted == []


def test_a_token_is_held_to_its_roles_ceiling_too(world: GuardKernel, stand: Stand) -> None:
    principal = role_principal(world, "veranza", "coordinator")
    answer = ceilings.submit(world, principal, {"requestKind": "typed-action", "action": "material.assign", "objectIds": ["x"], "values": {"material": "Oak"}})
    assert answer.outcome["refusal"]["code"] == "role-ceiling" and stand.submitted == []


def test_a_session_that_ended_is_refused_at_the_moment_of_the_decision(world: GuardKernel, stand: Stand) -> None:
    tokens = registry_for(world)
    principal = role_principal(world, "veranza", "technical", session="sess-ending")
    assert tokens.revoke_session("sess-ending") == 1
    with pytest.raises(GuardError) as caught:
        ceilings.submit(world, principal, {"requestKind": "typed-action", "action": "objects.list"})
    assert caught.value.code == "invalid-state" and "ended" in caught.value.message
    with pytest.raises(GuardError):
        ceilings.check_decision(world, principal, "chg-0147")
    assert stand.submitted == [] and stand.checked == []


# ---------------------------------------------------------------- check_decision
def test_check_decision_answers_a_change_of_the_tokens_project(world: GuardKernel, stand: Stand) -> None:
    principal = role_principal(world, "veranza", "material")
    assert ceilings.check_decision(world, principal, "chg-0147") == {"changeId": "chg-0147", "state": "awaiting-approval"}
    assert stand.checked == ["chg-0147"]


def test_check_decision_answers_another_projects_change_as_one_that_does_not_exist(world: GuardKernel, stand: Stand) -> None:
    principal = role_principal(world, "veranza", "material")
    with pytest.raises(GuardError) as other:
        ceilings.check_decision(world, principal, "chg-0061")
    with pytest.raises(GuardError) as missing:
        ceilings.check_decision(world, principal, "chg-9999")
    assert other.value.code == missing.value.code == "not-found"
    assert other.value.message == 'There is no Change chg-0061.'
    assert stand.checked == []
    # Claude Code on /mcp is bound to no Project.
    assert ceilings.check_decision(world, CLAUDE_CODE, "chg-0061")["changeId"] == "chg-0061"


# ---------------------------------------------------------------- the picture rule
def _grab(tmp: Path, name: str = "grab-0001.png") -> Any:
    def answer(k: GuardKernel, request: dict[str, Any]) -> dict[str, Any]:
        path = tmp / name
        Image.new("RGB", (4, 3), (200, 120, 90)).save(path)
        k.pictures[(request["projectId"], name)] = path
        return {"status": "done", "level": "look", "rows": [{"label": "Picture", "value": name}, {"label": "Size", "value": "4 x 3"}]}

    return answer


def test_a_picture_goes_back_from_a_cloud_allowed_project(world: GuardKernel, stand: Stand, tmp_path: Path) -> None:
    stand.answer = _grab(tmp_path)
    answer = ceilings.submit(world, CLAUDE_CODE, ask("creative-director", "viewport.grab"))
    assert answer.withheld is None and len(answer.pictures) == 1
    picture = answer.pictures[0]
    assert picture.mime_type == "image/png" and picture.data == (tmp_path / "grab-0001.png").read_bytes()


def test_a_picture_never_leaves_an_nda_project(world: GuardKernel, stand: Stand, tmp_path: Path) -> None:
    stand.answer = _grab(tmp_path)
    answer = ceilings.submit(world, CLAUDE_CODE, ask("creative-director", "region.render", project="birchfield"))
    assert answer.pictures == ()
    assert answer.withheld is not None and "withheld" in answer.withheld and "NDA" in answer.withheld
    assert answer.outcome["rows"][0] == {"label": "Picture", "value": "grab-0001.png"}


def test_the_setting_is_read_after_the_request_ran(world: GuardKernel, stand: Stand, tmp_path: Path) -> None:
    grab = _grab(tmp_path)

    def made_nda_meanwhile(k: GuardKernel, request: dict[str, Any]) -> dict[str, Any]:
        k.project("veranza")["setting"] = "nda"
        return grab(k, request)

    stand.answer = made_nda_meanwhile
    try:
        answer = ceilings.submit(world, CLAUDE_CODE, ask("creative-director", "viewport.grab"))
    finally:
        world.project("veranza")["setting"] = "cloud-allowed"
    assert answer.pictures == () and answer.withheld


def test_only_a_look_that_makes_a_picture_sends_one(world: GuardKernel, stand: Stand, tmp_path: Path) -> None:
    stand.answer = _grab(tmp_path)
    answer = ceilings.submit(world, CLAUDE_CODE, ask("creative-director", "cameras.list"))
    assert answer.pictures == () and answer.withheld is None


def test_a_picture_that_cannot_be_read_is_not_sent(world: GuardKernel, stand: Stand, tmp_path: Path) -> None:
    stand.answer = {"status": "done", "level": "look", "rows": [{"label": "Picture", "value": "gone.png"}]}
    answer = ceilings.submit(world, CLAUDE_CODE, ask("creative-director", "viewport.grab"))
    assert answer.pictures == () and answer.withheld == ceilings.PICTURE_UNREADABLE
