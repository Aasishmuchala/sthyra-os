"""A person's decisions: approve, reject, keep, reverse, and Quotes. A port of app/src/guard/sample/core/decisions.ts.

Every check that guards a decision is made again on live state at the moment of the decision (P2): 3ds Max, the
Attached Scene, the session, the Extension, the Locked Set, eligibility. Approving checks at the request, again after
the apply steps waited, and again when the write comes back from 3ds Max (core/apply.py).

Departures from the sample:
- A Recovery Point that 3ds Max cannot make at approval puts the Change back, as any other failure before the write.
- A write 3ds Max went away during stays `applying` until 3ds Max is back (core/apply.py): it is not put back.
- "Applied ... Change Record ... is written. Keep or Reverse?" is said only when a Change Record was written: an
  Extension Command undone by its after-check, or one whose host could not say what it did, has none.
- Listeners called after a decision cannot make it fail: an error in one is logged (its kind only) and the others
  are still called.
- Accepting a Quote counts this month's spend first, as every other spend check does.
- (T29 review) Approve and Reverse claim the Change (`applying`) before the kernel lock is first let go, so a second
  decision on it meets a refusal; a Reverse that fails partway is judged by reading its targets again; a Change a
  stopped Guard left `applying` is settled when the Guard starts (core/apply.py).
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

from ..errors import GuardError
from ..kernel import locked_targets
from ..registry import LOAD_ORDER, on_load, rpc
from .apply import (
    _call,
    _extension_usable,
    apply_change,
    back_state,
    claim,
    gone_reason,
    mark_sent,
    missing_targets,
    release,
    resolve_unconfirmed,
    same_value,
    settle_left_applying,
    value_of,
    write_back,
)
from .freescript import KEEP_DIFFERS_REASON, run_free_script
from .projects import refresh_month_spend
from .recovery import drop_point, prune_points, require_same_scene, take_point
from .rules import (
    cap_reason,
    change_activity_text,
    connector_unavailable_reason,
    connector_usable,
    exceeds_cap,
    extension_off_reason,
    fingerprint_difference,
    locked_set_reason,
    nda_reason,
    project_archived_reason,
    put_back_text,
    scope_property,
    standing_approval_eligibility,
)
from .text import APPLY_STEP_LABELS, CHANGE_KIND_LABELS, STRICT_APPLY_STEP_LABELS, format_usd, js_string, js_truthy

if TYPE_CHECKING:
    from ..kernel import GuardKernel

log = logging.getLogger("sthyra_guard")
NOT_WRITTEN = "The Change could not be written, so nothing was changed."


# ---------------------------------------------------------------- listeners
def notify_safely(k: GuardKernel, change: dict[str, Any]) -> None:
    """Tells every Change listener; one that fails cannot undo the decision or stop the others."""
    for listener in list(getattr(k, "_change_listeners", [])):
        try:
            listener(change)
        except Exception as error:  # noqa: BLE001 - a listener never decides
            log.warning("A Change listener failed after a decision (%s).", type(error).__name__)


def notify_quote_safely(k: GuardKernel, quote: dict[str, Any]) -> None:
    for listener in list(getattr(k, "_quote_listeners", [])):
        try:
            listener(quote)
        except Exception as error:  # noqa: BLE001 - a listener never decides
            log.warning("A Quote listener failed after a decision (%s).", type(error).__name__)


# ---------------------------------------------------------------- the checks
def _outcome_block(k: GuardKernel, change: dict[str, Any], verdict: str, text: str) -> None:
    k.say(change["projectId"], {"kind": "guard"}, [{"type": "outcome", "changeId": change["id"], "verdict": verdict, "text": text}])


def _refuse_decision(k: GuardKernel, change: dict[str, Any], person: dict[str, Any], code: str, reason: str, object_names: list[str] | None = None) -> None:
    """Records a refusal of a decision on a Change and raises it."""
    names = list(object_names or [])
    refusal = {"code": code, "reason": reason, "objectNames": names}
    k.record_refusal(change["projectId"], refusal, {"person": person, "role": change["role"], "level": "change", "changeId": change["id"]}, change["title"])
    k.store.emit(["changes", "conversation"], change["projectId"])
    raise GuardError(code, reason, {"objectNames": names} if names else None)


def check_before_write(k: GuardKernel, change: dict[str, Any], person: dict[str, Any], session_id: str) -> None:
    """What must hold to write a Change, on live state: the Project is not archived, 3ds Max is free, the Change's
    scene is the Attached Scene, the session is the one it was approved in and not interrupted, its Extension is
    switched on, and no target is locked against what it writes."""
    project_id = change["projectId"]
    project = k.require_not_archived(project_id)
    k.require_max(project_id)
    require_same_scene(k, project_id, change["id"], change["sceneFileName"])
    gone = missing_targets(k, project_id, change["kind"], change["items"])
    if gone:
        raise GuardError("invalid-state", gone_reason(gone), {"objectNames": gone})
    session = k.session(project_id)
    if session["id"] != session_id:
        raise GuardError(
            "invalid-state", f"The session on {project['name']} ended before {change['id']} was written. Nothing was changed; decide on it again."
        )
    if session["state"] != "active":
        raise GuardError(
            "invalid-state", f"The session on {project['name']} was interrupted. Resume it in the Max panel, then decide on {change['id']}."
        )
    if change["requestKind"] == "extension-command":
        extension, usable = _extension_usable(k, change["action"])
        if not usable:
            _refuse_decision(k, change, person, "extension-off", extension_off_reason(extension["name"] if extension else change["action"]))
    locked = locked_targets(k, change)
    if locked:
        _refuse_decision(k, change, person, "locked-set", locked_set_reason(locked), locked)


def _put_back(k: GuardKernel, change: dict[str, Any], reason: str) -> None:
    """A Change stopped before its write goes back to waiting for a decision: the Recovery Point its approval took is
    removed, so the list is as it was, and History says it was not applied and why."""
    if change.get("recoveryPointId"):
        drop_point(k, change["recoveryPointId"])
    change["state"] = "awaiting-approval"
    change["applyProgress"] = None
    change["approvalVia"] = None
    change["decidedBy"] = None
    change["decidedAt"] = None
    change["recoveryPointId"] = None
    k.store.append_history(
        {
            "projectId": change["projectId"],
            "kind": "refusal",
            "summary": put_back_text(change["id"], reason),
            "person": k.person()["name"],
            "role": change["role"],
            "level": "change",
            "changeId": change["id"],
        }
    )
    k.sync_tasks(change)
    k.touch(change["projectId"], change_activity_text(change))
    k.store.emit(["changes", "conversation", "tasks", "history"], change["projectId"])
    notify_safely(k, change)


def _option(opts: Any, name: str) -> Any:
    return opts.get(name) if isinstance(opts, dict) else None


# ---------------------------------------------------------------- approve
@rpc("decisions.approve")
def decisions_approve(k: GuardKernel, change_id: Any, opts: Any = None) -> Any:
    def run() -> Any:
        resolve_unconfirmed(k)
        change = k.change(change_id)
        if change["state"] != "awaiting-approval":
            k.fail("invalid-state", f"{change['id']} is not waiting for a decision.")
        standing = js_truthy(_option(opts, "standingApproval"))
        person = k.person()
        project_id = change["projectId"]
        session_id = k.session(project_id)["id"]

        # Every check is made again on live state, now, and again just before the write.
        check_before_write(k, change, person, session_id)
        live = k.live_items(change)
        eligibility = standing_approval_eligibility(change["kind"], live)
        if standing and not eligibility["eligible"]:
            k.fail("standing-approval-unavailable", eligibility["reason"] or "A Standing Approval is not available for this Change.")

        # Re-read the before values from the scene, as they are now.
        change["items"] = live
        change["standingApproval"] = eligibility
        change["decidedBy"] = person
        change["decidedAt"] = k.now()
        change["approvalVia"] = "person"
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "approval",
                "summary": f"Approved {change['id']}: {change['title']}.",
                "person": person["name"],
                "role": change["role"],
                "level": "change",
                "changeId": change["id"],
            }
        )

        # A Free Script: a Recovery Point first, taken now, at approval. It costs none of the five until the script runs.
        if change["strictest"]:
            try:
                point = take_point(k, project_id, "before-free-script", change["id"], None, prune=False)
            except GuardError as error:
                _put_back(k, change, error.message)
                raise
            change["recoveryPointId"] = point["id"]
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "recovery-point",
                    "summary": f"Took Recovery Point {point['fileName']} before the Free Script {change['id']}.",
                    "person": person["name"],
                    "role": change["role"],
                    "level": "change",
                    "changeId": change["id"],
                }
            )

        steps = STRICT_APPLY_STEP_LABELS if change["strictest"] else APPLY_STEP_LABELS
        # Claimed before the first wait lets the lock go: a second Approve or a Reject meets a refusal from here on.
        claim(k, change)
        try:
            for step, label in enumerate(steps):
                change["state"] = "applying"
                change["applyProgress"] = {"step": step + 1, "of": len(steps), "label": label}
                k.sync_tasks(change)
                if step == 0:
                    k.touch(project_id, change_activity_text(change))
                    notify_safely(k, change)
                k.store.emit(["changes", "conversation", "tasks", "history"], project_id)
                k.wait(k.apply_step_ms)

            # The apply waited: everything checked at approval is checked again on live state before anything is
            # written. On failure the Change goes back to waiting for a decision and nothing is written.
            try:
                check_before_write(k, change, person, session_id)
                # The before values the Change Record keeps are the ones in the scene just before the write.
                change["items"] = k.live_items(change)
                if change["strictest"]:
                    # A Free Script reads the scene itself: from here on it may have run if the Guard stops.
                    mark_sent(k, change, None)
                    run_free_script(k, change, session_id=session_id)
                else:
                    apply_change(k, change, session_id=session_id)
            except Exception as error:
                guard_error = error if isinstance(error, GuardError) else GuardError("invalid-state", NOT_WRITTEN)
                if not isinstance(error, GuardError):
                    log.warning("A write failed in the Guard (%s).", type(error).__name__)
                details = guard_error.details if isinstance(guard_error.details, dict) else {}
                if details.get("unconfirmed") and change["state"] == "applying":
                    # 3ds Max went away mid-write: whether it was written is settled when it is back.
                    k.store.emit(["changes", "conversation", "tasks", "history", "session", "max"], project_id)
                    notify_safely(k, change)
                    raise guard_error from None
                if details.get("written") and change["state"] == "awaiting-verdict":
                    # A re-check failed after the write and undo did not take it back: the write stands, so the
                    # Change is not put back; it waits for Keep or Reverse, or the Recovery Point the error offers.
                    if change.get("recordId"):
                        k.store.append_history(
                            {
                                "projectId": project_id,
                                "kind": "change-record",
                                "summary": f"Change Record {change['recordId']} written: {change['title']}.",
                                "person": person["name"],
                                "role": change["role"],
                                "level": "change",
                                "changeId": change["id"],
                            }
                        )
                    k.sync_tasks(change)
                    k.touch(project_id, change_activity_text(change))
                    k.store.emit(["changes", "conversation", "history", "tasks", "max", "recovery", "locked-set", "scene"], project_id)
                    notify_safely(k, change)
                    raise guard_error from None
                if change["state"] != "applying":
                    # Decided on while it was written, which the claim does not allow: that decision stands.
                    raise guard_error from None
                _put_back(k, change, guard_error.message)
                raise guard_error from None
        finally:
            release(k, change)

        if change["strictest"]:
            prune_points(k, project_id)
        elif change.get("recordId"):
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "change-record",
                    "summary": f"Change Record {change['recordId']} written: {change['title']}.",
                    "person": person["name"],
                    "role": change["role"],
                    "level": "change",
                    "changeId": change["id"],
                }
            )

        # The Standing Approval exists only once its Change has finished applying, and only in the session it was given in.
        session = k.session(project_id)
        if standing and session["id"] == session_id and change["state"] == "awaiting-verdict":
            approval = {
                "id": k.store.next_id("other", "sa"),
                "projectId": project_id,
                "sessionId": session_id,
                "kind": change["kind"],
                "requestKind": change["requestKind"],
                "action": change["action"],
                "property": scope_property(change["items"]),
                "group": {"name": change["group"]["name"], "objectIds": list(change["group"]["objectIds"])},
                "grantedBy": person,
                "grantedAt": k.now(),
            }
            session["standingApprovals"].append(approval)
            k.store.append_history(
                {
                    "projectId": project_id,
                    "kind": "standing-approval",
                    "summary": f"Standing Approval for {CHANGE_KIND_LABELS[change['kind']]} on {change['group']['name']} "
                    f"({len(change['group']['objectIds'])} objects), until this session ends.",
                    "person": person["name"],
                    "role": change["role"],
                    "level": "change",
                    "changeId": change["id"],
                }
            )
        k.sync_tasks(change)
        if not change["strictest"] and change.get("recordId") and change["state"] == "awaiting-verdict":
            k.say(
                project_id,
                {"kind": "guard"},
                [
                    {
                        "type": "text",
                        "text": f"Applied in {change['sceneFileName']} as one undo step. Change Record {change['recordId']} is written. Keep or Reverse?",
                    }
                ],
            )
        k.touch(project_id, change_activity_text(change))
        k.store.emit(["changes", "conversation", "history", "tasks", "session", "max", "recovery", "locked-set", "scene"], project_id)
        notify_safely(k, change)
        return k.change_view(change)

    return k.reply(run)


# ---------------------------------------------------------------- reject, keep, reverse
@rpc("decisions.reject")
def decisions_reject(k: GuardKernel, change_id: Any, note: Any = None) -> Any:
    def run() -> Any:
        # A Change a stopped Guard left applying is settled first, once 3ds Max answers.
        resolve_unconfirmed(k)
        change = k.change(change_id)
        if change["state"] != "awaiting-approval":
            k.fail("invalid-state", f"{change['id']} is not waiting for a decision.")
        person = k.person()
        change["state"] = "rejected"
        change["decidedBy"] = person
        change["decidedAt"] = k.now()
        noted = f" Note: {js_string(note)}" if js_truthy(note) else ""
        k.store.append_history(
            {
                "projectId": change["projectId"],
                "kind": "rejection",
                "summary": f"Rejected {change['id']}: {change['title']}.{noted}",
                "person": person["name"],
                "role": change["role"],
                "level": "change",
                "changeId": change["id"],
            }
        )
        k.sync_tasks(change)
        k.touch(change["projectId"], change_activity_text(change))
        _outcome_block(k, change, "rejected", f"Rejected. Nothing changed in {change['sceneFileName']}.")
        k.store.emit(["changes", "conversation", "history", "tasks"], change["projectId"])
        notify_safely(k, change)
        return k.change_view(change)

    return k.reply(run)


@rpc("decisions.keep")
def decisions_keep(k: GuardKernel, change_id: Any) -> Any:
    def run() -> Any:
        resolve_unconfirmed(k)
        change = k.change(change_id)
        if change["state"] != "awaiting-verdict":
            k.fail("invalid-state", f"{change['id']} is not waiting for Keep or Reverse.")
        k.require_not_archived(change["projectId"])
        # A Free Script is kept only while the locked objects it touched match their fingerprints now: a fresh check,
        # not the stored after-check, so taking the present state as the locked state lets it be kept.
        if change["strictest"]:
            touched = {d["objectId"] for d in ((change.get("afterCheck") or {}).get("differing") or [])}
            touched |= {e["objectId"] for e in k.state["scriptEffects"].get(change["id"]) or []}
            differing = [
                o["name"]
                for o in k.objects(change["projectId"])
                if o["locked"] and o["id"] in touched and fingerprint_difference(o) is not None
            ]
            if differing:
                k.fail("locked-set", KEEP_DIFFERS_REASON, {"objectNames": differing})
        person = k.person()
        change["state"] = "kept"
        change["verdictAt"] = k.now()
        k.store.append_history(
            {
                "projectId": change["projectId"],
                "kind": "kept",
                "summary": f"Kept {change['id']}: {change['title']}.",
                "person": person["name"],
                "role": change["role"],
                "level": "change",
                "changeId": change["id"],
            }
        )
        k.sync_tasks(change)
        k.touch(change["projectId"], change_activity_text(change))
        _outcome_block(
            k,
            change,
            "kept",
            f"Kept. Change Record {change['recordId']} is in History." if change.get("recordId") else f"Kept. {change['id']} is in History.",
        )
        k.store.emit(["changes", "conversation", "history", "tasks"], change["projectId"])
        notify_safely(k, change)
        return k.change_view(change)

    return k.reply(run)


def _changed_again(k: GuardKernel, change: dict[str, Any], record: dict[str, Any]) -> list[str]:
    """The targets whose value now is not the one the Change wrote, read from 3ds Max."""
    project_id = change["projectId"]
    items = record["items"]
    kind = change["kind"]
    if kind == "render-settings" and change["requestKind"] != "extension-command":
        result = _call(k, project_id, "render-settings.read", {})
        values = ((result or {}).get("value") or {}).get("values") or {} if result is not None and result.get("ok") else None
        if values is None:
            return []
        return [i["objectName"] for i in items if not same_value(i["property"], values.get(i["property"]), i["after"])]
    if kind == "relink-paths" and change["requestKind"] != "extension-command":
        result = _call(k, project_id, "scene.dependencies", {})
        if result is None or not result.get("ok"):
            return []
        paths = {str(f.get("path")) for f in (result.get("value") or {}).get("files") or []}
        return [i["objectName"] for i in items if i["after"] not in paths]
    if kind == "reshape" and change["requestKind"] != "extension-command":
        # A reshape wrote a modifier: it changed again when that modifier is no longer on the object.
        added = (record.get("restore") or {}).get("addedModifiers") or {}
        result = _call(k, project_id, "object.details", {"ids": list(dict.fromkeys(i["objectId"] for i in items))})
        if result is None or not result.get("ok"):
            return []
        rows = {r["id"]: r for r in (result.get("value") or {}).get("rows") or []}
        return [
            i["objectName"]
            for i in items
            if i["objectId"] in rows and added.get(i["objectId"]) not in (rows[i["objectId"]].get("modifiers") or [])
        ]
    objects = k._objects_by_id(project_id, [i["objectId"] for i in items])
    return [
        i["objectName"]
        for i in items
        if i["objectId"] in objects and not same_value(i["property"], value_of(objects[i["objectId"]], i["property"]), i["after"])
    ]


@rpc("decisions.reverse")
def decisions_reverse(k: GuardKernel, change_id: Any, opts: Any = None) -> Any:
    def run() -> Any:
        resolve_unconfirmed(k)
        change = k.change(change_id)
        if change["state"] not in ("awaiting-verdict", "kept") or not change.get("reversible"):
            k.fail("invalid-state", change.get("notReversibleReason") or f"{change['id']} cannot be reversed from its current state.")
        record = next((r for r in k.state["records"] if r["changeId"] == change["id"]), None)
        if record is None:
            k.fail("invalid-state", f"{change['id']} has no Change Record.")
        assert record is not None
        project_id = change["projectId"]
        k.require_not_archived(project_id)
        k.require_max(project_id)
        require_same_scene(k, project_id, change["id"], change["sceneFileName"])
        gone = missing_targets(k, project_id, change["kind"], record["items"])
        if gone:
            k.fail("invalid-state", gone_reason(gone), {"objectNames": gone})
        # Reversing writes too: it may not move, reshape or bring back an object that is in the Locked Set now.
        locked = locked_targets(k, change)
        if locked:
            k.fail("locked-set", locked_set_reason(locked), {"objectNames": locked})
        # Claimed before the lock is first let go: Keep, another Reverse or a restore meets a refusal until it is done.
        was_state, was_progress = change["state"], change.get("applyProgress")
        claim(k, change, reverse=True)
        try:
            differing = list(dict.fromkeys(_changed_again(k, change, record)))
            if differing and _option(opts, "confirmDiffering") is not True:
                k.fail("objects-differ", f"{', '.join(differing)} changed again since this Change.", {"objectNames": differing})
            # What the targets hold before the first write: a Reverse that fails partway is judged against it.
            before = back_state(k, change, record)
            if before is None:
                k.fail("max-unavailable", "3ds Max did not answer when the targets were read. Nothing was sent.")
            mark_sent(k, change, before)
            write_back(k, change, record, before)
        except BaseException as error:
            change["state"], change["applyProgress"] = was_state, was_progress
            release(k, change)
            if isinstance(error, GuardError) and isinstance(error.details, dict) and error.details.get("differs"):
                # Undo did not put the scene back: what differs goes into History, and the person is told.
                k.store.append_history(
                    {
                        "projectId": project_id,
                        "kind": "refusal",
                        "summary": error.message,
                        "person": k.person()["name"],
                        "role": change["role"],
                        "level": "change",
                        "changeId": change["id"],
                    }
                )
                k.say(project_id, {"kind": "guard"}, [{"type": "notice", "tone": "warning", "text": error.message}])
                k.store.emit(["changes", "conversation", "history", "max", "scene"], project_id)
            raise
        person = k.person()
        change["state"] = "reversed"
        change["applyProgress"] = was_progress
        change["reversedVia"] = "change-record"
        change["verdictAt"] = k.now()
        release(k, change)
        k.store.append_history(
            {
                "projectId": project_id,
                "kind": "reversed",
                "summary": f"Reversed {change['id']}: {change['title']}.",
                "person": person["name"],
                "role": change["role"],
                "level": "change",
                "changeId": change["id"],
            }
        )
        k.sync_tasks(change)
        k.touch(project_id, change_activity_text(change))
        _outcome_block(k, change, "reversed", f"Reversed. The previous values are back in {change['sceneFileName']}.")
        k.store.emit(["changes", "conversation", "history", "tasks", "max", "scene"], project_id)
        notify_safely(k, change)
        return k.change_view(change)

    return k.reply(run)


# ---------------------------------------------------------------- Quotes
@rpc("decisions.acceptQuote")
def decisions_accept_quote(k: GuardKernel, quote_id: Any) -> Any:
    def run() -> Any:
        state = k.state
        quote = k.quote_of(quote_id)
        if quote["state"] != "awaiting":
            k.fail("invalid-state", f"{quote['id']} is not waiting.")
        refresh_month_spend(k)
        project = k.project(quote["projectId"])
        connector = next((c for c in state["connectors"] if c["id"] == quote["connectorId"]), None)
        if connector is None:
            k.fail("connector-unavailable", f"{quote['connectorName']} is not a Connector in the Hub any more. Nothing was spent.")
        assert connector is not None
        if not connector_usable(connector):
            k.fail("connector-unavailable", connector_unavailable_reason(connector))
        # The Extension Command the Quote was made for, as the Hub has it now: switched off, nothing runs or is spent.
        action = k.quote_action.get(quote["id"])
        if action:
            extension, usable = _extension_usable(k, action)
            if not usable:
                k.fail("extension-off", extension_off_reason(extension["name"] if extension else action))
        # The Project as it stands now: nothing is spent in an archived Project, and nothing leaves an NDA Project.
        if project.get("archived"):
            k.fail("project-archived", project_archived_reason(project["name"]))
        if project.get("setting") == "nda" and (not connector.get("availableOnNda") or k.quote_sends_picture.get(quote["id"])):
            k.fail("nda", nda_reason(project["name"], connector["name"]))
        if exceeds_cap(project["spendCents"], quote["amountCents"], project["capCents"]):
            k.fail("cap-exceeded", cap_reason(quote["amountCents"], project["name"], project["spendCents"], project["capCents"]))
        person = k.person()
        # The spend and the step are one: if the step cannot be made, nothing is spent and the Quote still waits.
        lines = state["spendLines"].setdefault(project["id"], [])
        saved = {
            "spend": project["spendCents"],
            "lines": [dict(line) for line in lines],
            "connector": connector.get("spendCents", 0),
            "quote": dict(quote),
        }
        project["spendCents"] += quote["amountCents"]
        line = next((x for x in lines if x.get("label") == quote["connectorName"]), None)
        if line is not None:
            line["cents"] += quote["amountCents"]
        else:
            lines.append({"label": quote["connectorName"], "cents": quote["amountCents"]})
        connector["spendCents"] = connector.get("spendCents", 0) + quote["amountCents"]
        quote["state"] = "ran"
        quote["decidedAt"] = k.now()
        quote["decidedBy"] = person
        quote["spendAfterCents"] = project["spendCents"]
        quote["capCents"] = project["capCents"]
        ran = k.quote_ran.get(quote["id"])
        try:
            if ran is not None:
                ran(quote)
        except Exception as error:
            log.warning("The step of a Quote failed (%s).", type(error).__name__)
            project["spendCents"] = saved["spend"]
            state["spendLines"][project["id"]] = saved["lines"]
            connector["spendCents"] = saved["connector"]
            quote.clear()
            quote.update(saved["quote"])
            k.fail("invalid-state", f"The step for Quote {quote['id']} could not be made, so nothing was spent. The Quote still waits.")
        k.store.append_history(
            {
                "projectId": project["id"],
                "kind": "spend",
                "summary": f"Accepted {quote['id']}: {quote['label']}, {format_usd(quote['amountCents'])} through {quote['connectorName']}.",
                "person": person["name"],
                "role": quote.get("role"),
                "level": "add",
                "costCents": quote["amountCents"],
            }
        )
        k.quote_ran.pop(quote["id"], None)
        k.quote_sends_picture.pop(quote["id"], None)
        k.quote_action.pop(quote["id"], None)
        k.touch(project["id"], f"{quote['label']} ran for {format_usd(quote['amountCents'])} through {quote['connectorName']}")
        k.store.emit(["conversation", "history", "projects", "hub", "pictures", "settings"], project["id"])
        notify_quote_safely(k, quote)
        return quote

    return k.reply(run)


@rpc("decisions.declineQuote")
def decisions_decline_quote(k: GuardKernel, quote_id: Any) -> Any:
    def run() -> Any:
        quote = k.quote_of(quote_id)
        if quote["state"] != "awaiting":
            k.fail("invalid-state", f"{quote['id']} is not waiting.")
        person = k.person()
        quote["state"] = "declined"
        quote["decidedAt"] = k.now()
        quote["decidedBy"] = person
        k.quote_ran.pop(quote["id"], None)
        k.quote_sends_picture.pop(quote["id"], None)
        k.quote_action.pop(quote["id"], None)
        k.store.append_history(
            {
                "projectId": quote["projectId"],
                "kind": "quote",
                "summary": f"Declined Quote {quote['id']}: {quote['label']}. Nothing was spent.",
                "person": person["name"],
                "role": quote.get("role"),
                "level": "add",
            }
        )
        k.touch(quote["projectId"], f"Quote {quote['id']} declined. Nothing was spent")
        k.store.emit(["conversation", "history"], quote["projectId"])
        notify_quote_safely(k, quote)
        return quote

    return k.reply(run)


# ---------------------------------------------------------------- at load
@on_load(max(LOAD_ORDER.values()) + 10)
def settle_on_load(k: GuardKernel) -> None:
    """A Change a Guard that stopped left `applying` is settled when this one starts, once every area and listener is
    loaded (core/apply.py `settle_left_applying`)."""
    settle_left_applying(k)


__all__ = ["check_before_write", "notify_quote_safely", "notify_safely"]
