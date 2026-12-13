"""Free Scripts (rule FS): a port of app/src/guard/sample/core/freeScript.ts.

A Free Script cannot say what it will do before it runs. Its Recovery Point is taken at approval (core/decisions.py),
never at request. It runs in 3ds Max in one undo group (`run_free_script` on the Max link) with the kernel lock let
go; the whole scene is read just before and just after it (core/after_check.py), and only the Locked Set is judged:
it declares nothing. When the Locked Set differs the step is undone (`undo.last`) and the scene read again; undo is
trusted only when the scene is as it was before, else the Recovery Point taken before the script is offered.

What a script does to the world's scene comes from the world's table of scripts, keyed by the exact text, which the
stand-in reads; any other text touches nothing. What it wrote (its script effects) is read from the scene, before and
after, not from that table.

Gap worked around: the stand-in's undo puts back every write, and it has no way to imitate a step 3ds Max cannot
undo (collapsing a modifier stack). On the stand-in only, the canopy collapse is written again after its undo, as
3ds Max leaves it (`_LASTING_ON_STAND_IN`), so the Recovery Point path is the one taken, as in the sample.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

from ..errors import GuardError
from ..registry import LOAD_ORDER, on_load
from .after_check import compare, locked_prints, prints_digest, same_scene, scene_prints, written_values
from .apply import _cancelled, _not_free, _pending, mark_sent, outcome_of, recheck, settle
from .max_area import error_code, interrupt

if TYPE_CHECKING:
    from ..kernel import GuardKernel

log = logging.getLogger("sthyra_guard")

SCRIPT_RENAME = "\n".join(
    [
        "-- Rename the west facade objects by level",
        'for obj in (getNodeByName "Facade_Cladding_West_T1" all:true) + (getNodeByName "Facade_Cladding_West_T2" all:true) do (',
        '  local level = formattedPrint (floor (obj.pos.z / 3150) + 1) format:"02d"',
        '  obj.name = "Facade_West_L" + level + "_" + obj.name',
        ")",
    ]
)

SCRIPT_PIVOT = "\n".join(
    [
        "-- Reset the podium wall's pivot to the base of its east face",
        'local wall = getNodeByName "Podium_Wall_East"',
        "wall.pivot = [wall.max.x, wall.center.y, wall.min.z]",
        "resetXForm wall",
    ]
)

SCRIPT_COLLAPSE = "\n".join(
    [
        "-- Collapse the canopy modifier stacks",
        'for obj in geometry where matchPattern obj.name pattern:"Canopy_*" do (',
        "  collapseStack obj",
        ")",
        "-- The canopy shares an instanced modifier with the tower mullions",
        'collapseStack (getNodeByName "Mullion_Grid_Tower_A")',
    ]
)

# The scripts whose writes 3ds Max's undo does not put back, imitated on the stand-in only (see the module note).
_LASTING_ON_STAND_IN = frozenset({SCRIPT_COLLAPSE})

KEEP_DIFFERS_REASON = "The Locked Set differs. Restore the Recovery Point taken before this Free Script."
RUN_FAILED = "3ds Max did not answer when the scene was read. Nothing was sent."


def _run(k: GuardKernel, project_id: str, script: dict[str, Any], label: str) -> dict[str, Any] | None:
    instance = k._reachable_instance(project_id)
    link = k.max_link
    if instance is None or link is None:
        return None
    with k.unlocked():
        return dict(link.run_free_script(instance, script.get("language") or "maxscript", script.get("code") or "", undo_label=label))


def _lasting_on_stand_in(k: GuardKernel, project_id: str, code: str, effects: list[dict[str, str]]) -> None:
    """On the stand-in, writes again what 3ds Max's undo would not have put back, outside any undo step."""
    link = k.max_link
    standin = getattr(link, "standin", None)
    instance = k._reachable_instance(project_id)
    if code not in _LASTING_ON_STAND_IN or standin is None or instance is None or not hasattr(link, "standin_id"):
        return
    scene = standin.scene(link.standin_id(instance))  # type: ignore[union-attr]
    for effect in effects:
        if effect["property"] == "Name":
            continue
        scene.set_property([effect["objectId"]], effect["property"], effect["after"])


def run_free_script(k: GuardKernel, change: dict[str, Any], *, session_id: str | None = None) -> None:
    """Runs an approved Free Script in 3ds Max and compares the Locked Set before and after."""
    state = k.state
    project_id = change["projectId"]
    if session_id is None:
        session_id = k.session(project_id)["id"]
    script = change.get("script") or {}
    before = scene_prints(k, project_id)
    if before is None:
        raise GuardError("max-unavailable", RUN_FAILED)
    was_state, was_progress = change["state"], change.get("applyProgress")
    change["state"] = "applying"
    # The read before is the whole scene: it is kept as a digest and the locked objects' fingerprints, on disk before
    # the script is sent, so a Guard that stops mid-script settles it exactly when it starts again.
    kept = {"digest": prints_digest(before), "locked": locked_prints(k, project_id, before)}
    mark_sent(k, change, kept, media=change.get("afterMedia"))
    result = _run(k, project_id, script, f"Sthyra OS: {change['id']}")
    if result is None or not result.get("ok"):
        change["state"], change["applyProgress"] = was_state, was_progress
        free = _not_free(k, project_id, result)
        if free is not None:
            raise free
        code = error_code(result)
        if code not in ("outcome-unknown", "gone", "not-responding"):
            raise _cancelled(change, result)
        if code != "outcome-unknown":
            interrupt(k, [project_id], "3ds Max stopped answering while a Free Script ran.")
        outcome = outcome_of(k, change, kept)
        if outcome is None:
            change["state"] = "applying"
            change["applyProgress"] = {"step": 1, "of": 1, "label": "Waiting for 3ds Max to say whether it was written"}
            _pending(k)[change["id"]] = {"before": kept, "restore": {}, "media": change.get("afterMedia"), "wasState": was_state}
            k.sync_tasks(change)
            raise GuardError(
                "max-unavailable",
                f"3ds Max stopped answering while {change['id']} ran, so it is not known yet whether it did anything. "
                "The Guard compares the scene when 3ds Max is back.",
                {"changeId": change["id"], "unconfirmed": True},
            )
        if outcome == "before":
            settle(k, change, outcome, kept, {}, change.get("afterMedia"))
        # It ran, or part of it did: the after-check below judges what is there now.
    after = scene_prints(k, project_id)
    if after is None:
        raise GuardError("max-unavailable", RUN_FAILED)
    problem = recheck(k, change, session_id)
    if problem is not None and result is not None and result.get("undo") == "committed":
        _call_undo(k, project_id)
        again = scene_prints(k, project_id)
        if again is not None and same_scene(again, before):
            change["state"], change["applyProgress"] = was_state, was_progress
            raise problem
        log.warning("A Free Script a re-check no longer allowed was not undone: %s", change["id"])
    elif problem is not None and same_scene(after, before):
        change["state"], change["applyProgress"] = was_state, was_progress
        raise problem

    effects = written_values(before, after)
    state["scriptEffects"][change["id"]] = effects
    check = compare(k, project_id, before, after, None)
    differing = check["differing"]
    names = ", ".join(d["objectName"] for d in differing)
    meta = state["lockedSets"].get(project_id)
    person = k.person()

    if not differing:
        change["state"] = "awaiting-verdict"
        k.say(
            project_id,
            {"kind": "guard"},
            [
                {
                    "type": "text",
                    "text": f"Applied in {change['sceneFileName']} as one undo step. The Locked Set is unchanged. A Free Script has "
                    "no Change Record; the Recovery Point taken before it stands in.",
                }
            ],
        )
    else:
        _call_undo(k, project_id)
        _lasting_on_stand_in(k, project_id, script.get("code") or "", effects)
        again = scene_prints(k, project_id)
        if again is not None and same_scene(again, before):
            check["action"] = "undone"
            change["state"] = "reversed"
            change["reversedVia"] = "after-check"
            change["verdictAt"] = k.now()
            text = f"{change['id']} changed the Locked Set ({names}). The step was undone. Nothing is different in {change['sceneFileName']}."
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "refusal",
                    "summary": text,
                    "person": person["name"],
                    "role": change["role"],
                    "level": "change",
                    "changeId": change["id"],
                }
            )
            k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": text}])
        else:
            check["action"] = "recovery-point-offered"
            change["state"] = "awaiting-verdict"
            k.say(
                project_id,
                {"kind": "guard"},
                [
                    {
                        "type": "notice",
                        "tone": "warning",
                        "text": f"{change['id']} changed the Locked Set ({names}) and undo did not put it back. Restore the Recovery "
                        "Point taken before this Free Script.",
                    }
                ],
            )
    if meta:
        meta["lastCheckedAt"] = k.now()
        meta["lastCheckResult"] = "differs" if differing and check["action"] != "undone" else "unchanged"
    change["afterCheck"] = check
    change["applyProgress"] = None
    k.mark(change["id"])


def _call_undo(k: GuardKernel, project_id: str) -> None:
    instance = k._reachable_instance(project_id)
    if instance is None or k.max_link is None:
        return
    with k.unlocked():
        k.max_link.call(instance, "undo.last", {})


# ---------------------------------------------------------------- the three sample requests
def register_free_scripts(k: GuardKernel) -> None:
    """The three seeded Free Scripts, as sample requests for Veranza."""

    def request(id: str, label: str, script: str, purpose: str) -> dict[str, Any]:
        def run() -> list[dict[str, Any]]:
            outcome = k.submit(
                {
                    "projectId": "veranza",
                    "role": "technical",
                    "requestKind": "free-script",
                    "action": "free-script.propose",
                    "values": {"script": script, "purpose": purpose, "title": label},
                }
            )
            if outcome["status"] == "refused":
                return [{"type": "refusal", "refusal": outcome["refusal"]}]
            if outcome["status"] != "awaiting-decision":
                return [{"type": "text", "text": "The Guard answered without a Change."}]
            return [
                {
                    "type": "text",
                    "text": "No Typed Action or Extension Command does this, so it is a Free Script. Read it before you decide: a "
                    "Recovery Point is taken first and the Locked Set is compared before and after.",
                },
                {"type": "change", "changeId": outcome["changeId"]},
            ]

        return {"id": id, "projectId": "veranza", "label": label, "role": "technical", "run": run}

    k.register_requests(
        "Free Script",
        [
            request("veranza-fs-rename", "Rename the facade objects by level", SCRIPT_RENAME, "Put the level number in the name of each west facade object."),
            request("veranza-fs-pivot", "Reset the podium wall's pivot", SCRIPT_PIVOT, "Move the podium wall's pivot to the base of its east face."),
            request("veranza-fs-collapse", "Collapse the canopy modifier stacks", SCRIPT_COLLAPSE, "Collapse the canopy modifier stacks to lighten the scene."),
        ],
    )


@on_load(LOAD_ORDER["freeScript"])
def free_script_on_load(k: GuardKernel) -> None:
    register_free_scripts(k)


__all__ = [
    "KEEP_DIFFERS_REASON",
    "SCRIPT_COLLAPSE",
    "SCRIPT_PIVOT",
    "SCRIPT_RENAME",
    "register_free_scripts",
    "run_free_script",
]
