"""The core's plainer members: Explorer, Tasks, Changes, History, Standing Rules and the session briefing, and the
existing methods of Shots, Pictures, Render, Library (with rule HF) and the Hub. The leaf areas add the rest.

A port of app/src/guard/sample/core/studio.ts, on the stores: the state is written back after every method and
History is appended to disk at once (state.py).

Departure from studio.ts, because the Guard runs with the carrier too: marking a picture as sent to the client
writes "Sample data:" in History only in stand-in and test modes.
"""

from __future__ import annotations

from typing import Any, Callable

from ..errors import UNDEFINED
from ..registry import rpc
from .rules import history_matches
from .settings import KEY_CONNECTORS
from .text import SETTING_LABELS, format_count, js_string, js_trim, js_truthy

CONCEPT_REASON = "A Concept can never be delivered to a client."


def _find(items: list[dict[str, Any]], match: Callable[[dict[str, Any]], bool]) -> dict[str, Any] | None:
    return next((item for item in items if match(item)), None)


def _of_project(k: Any, part: str, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return [item for item in k.state[part] if item["projectId"] == project_id]

    return k.reply(answer)


# ---------------------------------------------------------------- Explorer and Tasks
@rpc("explorer.list")
def explorer_list(k: Any, project_id: Any) -> Any:
    return _of_project(k, "explorer", project_id)


@rpc("tasks.list")
def tasks_list(k: Any, project_id: Any) -> Any:
    return _of_project(k, "tasks", project_id)


# ---------------------------------------------------------------- Changes and History
@rpc("changes.list")
def changes_list(k: Any, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        own = [c for c in k.state["changes"] if c["projectId"] == project_id]
        # Newest first, then by id, newest first.
        own.sort(key=lambda c: c["id"], reverse=True)
        own.sort(key=lambda c: c["createdAt"], reverse=True)
        return [k.change_view(c) for c in own]

    return k.reply(answer)


@rpc("changes.get")
def changes_get(k: Any, change_id: Any) -> Any:
    return k.reply(lambda: k.change_view(k.change(change_id)))


@rpc("changes.record")
def changes_record(k: Any, change_id: Any) -> Any:
    def answer() -> Any:
        k.change(change_id)
        return _find(k.state["records"], lambda r: r["changeId"] == change_id)

    return k.reply(answer)


@rpc("history.list")
def history_list(k: Any, project_id: Any, query: Any = None) -> Any:
    def answer() -> Any:
        k.project(project_id)
        entries = [e for e in k.store.read_history(project_id) if history_matches(e, query)]
        entries.reverse()
        return entries

    return k.reply(answer)


# ---------------------------------------------------------------- Standing Rules and the briefing
def _rule_or_throw(k: Any, id: Any) -> dict[str, Any]:
    rule = _find(k.state["rules"], lambda r: r["id"] == id)
    if rule is None:
        k.fail("not-found", f"There is no Standing Rule {js_string(id)}.")
    return rule


def briefing(k: Any, project_id: Any) -> dict[str, Any]:
    project = k.project(project_id)
    seats = k.state["seats"]
    seat = _find(seats, lambda s: bool(s.get("current"))) or seats[0]
    own = [c for c in k.state["changes"] if c["projectId"] == project_id]

    def newest(state: str) -> list[dict[str, Any]]:
        chosen = [c for c in own if c["state"] == state]
        chosen.sort(key=lambda c: c["id"], reverse=True)
        chosen.sort(key=lambda c: c.get("verdictAt") or "", reverse=True)
        return [{"changeId": c["id"], "text": c["title"]} for c in chosen[:5]]

    scene = project.get("attachedScene")
    summary = None
    if scene:
        objects = project.get("objectCount")
        summary = (
            f"{scene['fileName']}: {format_count(0 if objects is None else objects)} objects, "
            f"{format_count(k.locked_count(project_id))} in the Locked Set, rendered with {scene['renderer']}. "
            f"{SETTING_LABELS[project['setting']]} Project."
        )
    return {
        "projectId": project_id,
        "identity": f"You are working in {project['name']} for {seat['person']['name']} on {seat['workstation']}. Every action goes through the Guard.",
        "setting": project["setting"],
        "rules": [r["text"] for r in k.state["rules"] if r["projectId"] == project_id and r["state"] == "confirmed"],
        "sceneSummary": summary,
        "kept": newest("kept"),
        "reversed": newest("reversed"),
    }


@rpc("rules.list")
def rules_list(k: Any, project_id: Any) -> Any:
    return _of_project(k, "rules", project_id)


@rpc("rules.add")
def rules_add(k: Any, project_id: Any, text: Any) -> Any:
    def answer() -> Any:
        k.require_not_archived(project_id)
        clean = js_trim(text) if isinstance(text, str) else ""
        if not clean:
            k.fail("invalid-input", "A Standing Rule needs some text.")
        person = k.person()
        rule = {
            "id": k.store.next_id("other", "rule"),
            "projectId": project_id,
            "text": clean,
            "state": "confirmed",
            "proposedBy": None,
            "basis": None,
            "confirmedBy": person["name"],
            "at": k.now(),
        }
        k.state["rules"].append(rule)
        k.store.append_history({"projectId": project_id, "kind": "rule", "summary": f"Added a Standing Rule: {clean}", "person": person["name"]})
        k.store.emit(["rules", "history"], project_id)
        return rule

    return k.reply(answer)


@rpc("rules.confirm")
def rules_confirm(k: Any, id: Any) -> Any:
    def answer() -> Any:
        rule = _rule_or_throw(k, id)
        k.require_not_archived(rule["projectId"])
        if rule["state"] != "proposed":
            k.fail("invalid-state", "This Standing Rule is already confirmed.")
        person = k.person()
        rule["state"] = "confirmed"
        rule["confirmedBy"] = person["name"]
        rule["at"] = k.now()
        k.store.append_history(
            {
                "projectId": rule["projectId"],
                "kind": "rule",
                "summary": f"Confirmed a Standing Rule: {rule['text']}",
                "person": person["name"],
                "role": rule.get("proposedBy"),
            }
        )
        k.store.emit(["rules", "history"], rule["projectId"])
        return rule

    return k.reply(answer)


@rpc("rules.dismiss")
def rules_dismiss(k: Any, id: Any) -> Any:
    def answer() -> Any:
        rule = _rule_or_throw(k, id)
        k.require_not_archived(rule["projectId"])
        if rule["state"] != "proposed":
            k.fail("invalid-state", "Only a proposed Standing Rule can be dismissed.")
        k.state["rules"] = [r for r in k.state["rules"] if r["id"] != id]
        k.store.append_history(
            {
                "projectId": rule["projectId"],
                "kind": "rule",
                "summary": f"Dismissed a proposed Standing Rule: {rule['text']}",
                "person": k.person()["name"],
                "role": rule.get("proposedBy"),
            }
        )
        k.store.emit(["rules", "history"], rule["projectId"])
        return UNDEFINED

    return k.reply(answer)


@rpc("rules.retire")
def rules_retire(k: Any, id: Any) -> Any:
    def answer() -> Any:
        rule = _rule_or_throw(k, id)
        k.require_not_archived(rule["projectId"])
        if rule["state"] != "confirmed":
            k.fail("invalid-state", "Only a confirmed Standing Rule can be retired.")
        k.state["rules"] = [r for r in k.state["rules"] if r["id"] != id]
        k.store.append_history(
            {
                "projectId": rule["projectId"],
                "kind": "rule",
                "summary": f"Retired a Standing Rule: {rule['text']}",
                "person": k.person()["name"],
            }
        )
        k.store.emit(["rules", "history"], rule["projectId"])
        return UNDEFINED

    return k.reply(answer)


@rpc("rules.briefing")
def rules_briefing(k: Any, project_id: Any) -> Any:
    return k.reply(lambda: briefing(k, project_id))


# ---------------------------------------------------------------- Shots
def _shot_or_throw(k: Any, shot_id: Any) -> dict[str, Any]:
    shot = _find(k.state["shots"], lambda s: s["id"] == shot_id)
    if shot is None:
        k.fail("not-found", f"There is no shot {js_string(shot_id)}.")
    return shot


@rpc("shots.list")
def shots_list(k: Any, project_id: Any) -> Any:
    return _of_project(k, "shots", project_id)


@rpc("shots.setStatus")
def shots_set_status(k: Any, shot_id: Any, status: Any) -> Any:
    def answer() -> Any:
        shot = _shot_or_throw(k, shot_id)
        k.require_not_archived(shot["projectId"])
        shot["status"] = status
        k.store.emit(["shots"], shot["projectId"])
        return shot

    return k.reply(answer)


@rpc("shots.resolveNote")
def shots_resolve_note(k: Any, shot_id: Any, note_id: Any) -> Any:
    def answer() -> Any:
        shot = _find(k.state["shots"], lambda s: s["id"] == shot_id)
        note = _find(shot["notes"], lambda n: n["id"] == note_id) if shot is not None else None
        if shot is None or note is None:
            k.fail("not-found", f"There is no client note {js_string(note_id)}.")
        k.require_not_archived(shot["projectId"])
        note["state"] = "done"
        k.store.emit(["shots"], shot["projectId"])
        return shot

    return k.reply(answer)


# ---------------------------------------------------------------- Pictures
@rpc("pictures.list")
def pictures_list(k: Any, project_id: Any) -> Any:
    return _of_project(k, "pictures", project_id)


@rpc("pictures.sendToClient")
def pictures_send_to_client(k: Any, picture_id: Any) -> Any:
    def answer() -> Any:
        p = _find(k.state["pictures"], lambda x: x["id"] == picture_id)
        if p is None:
            k.fail("not-found", f"There is no picture {js_string(picture_id)}.")
        k.require_not_archived(p["projectId"])
        if p["label"] == "concept":
            k.fail("concept-not-deliverable", CONCEPT_REASON)
        # Already sent: nothing changes and nothing is written again.
        if js_truthy(p.get("sentToClientAt")):
            return p
        p["sentToClientAt"] = k.now()
        nothing_left = "Sample data: nothing left the studio." if k.config.uses_stand_in else "Nothing left the studio."
        k.store.append_history(
            {
                "projectId": p["projectId"],
                "kind": "request",
                "summary": f'Marked "{p["title"]}" as sent to the client. {nothing_left}',
                "person": k.person()["name"],
            }
        )
        k.store.emit(["pictures", "history"], p["projectId"])
        return p

    return k.reply(answer)


# ---------------------------------------------------------------- Render
def _job_or_throw(k: Any, job_id: Any) -> dict[str, Any]:
    job = _find(k.state["renderJobs"], lambda j: j["id"] == job_id)
    if job is None:
        k.fail("not-found", f"There is no render job {js_string(job_id)}.")
    return job


@rpc("render.jobs")
def render_jobs(k: Any, project_id: Any) -> Any:
    return _of_project(k, "renderJobs", project_id)


@rpc("render.pool")
def render_pool(k: Any) -> Any:
    return k.reply(lambda: k.state["pool"])


@rpc("render.retry")
def render_retry(k: Any, job_id: Any) -> Any:
    def answer() -> Any:
        j = _job_or_throw(k, job_id)
        k.require_not_archived(j["projectId"])
        if j["state"] not in ("failed", "cancelled"):
            k.fail("invalid-state", "Only a failed or cancelled job can be retried.")
        j["state"] = "queued"
        j["attempts"] += 1
        j["failure"] = None
        j["progress"] = 0
        j["workstationId"] = None
        j["etaMinutes"] = None
        j["submittedAt"] = k.now()
        k.store.emit(["render"], j["projectId"])
        return j

    return k.reply(answer)


@rpc("render.cancel")
def render_cancel(k: Any, job_id: Any) -> Any:
    def answer() -> Any:
        j = _job_or_throw(k, job_id)
        if j["state"] not in ("queued", "rendering"):
            k.fail("invalid-state", "Only a queued or rendering job can be cancelled.")
        ws = _find(k.state["pool"], lambda w: w.get("currentJobId") == j["id"])
        if ws is not None:
            ws["state"] = "free"
            ws["currentJobId"] = None
            ws["memoryUsedGb"] = None
        j["state"] = "cancelled"
        j["etaMinutes"] = None
        k.store.emit(["render"], j["projectId"])
        return j

    return k.reply(answer)


# ---------------------------------------------------------------- Library (rule HF)
def _joined(parts: list[Any]) -> str:
    """`[…].join(' ')`: null and undefined become nothing."""
    return " ".join("" if part is None else js_string(part) for part in parts)


@rpc("library.search")
def library_search(k: Any, query: Any) -> Any:
    def answer() -> Any:
        q = query if isinstance(query, dict) else {}
        given = q.get("text")
        text = js_trim(given).lower() if isinstance(given, str) else None
        connectors = k.state["connectors"]

        def keep(item: dict[str, Any], words: str | None) -> bool:
            if js_truthy(q.get("kind")) and item.get("kind") != q.get("kind"):
                return False
            if js_truthy(q.get("sourceUnknownOnly")) and ("licenceNote" not in item or item["licenceNote"] is not None):
                return False
            if js_truthy(q.get("sourceClass")):
                connector = _find(connectors, lambda c: c["id"] == item.get("sourceId"))
                cls = connector.get("sourceClass") if connector is not None else None
                if cls != q.get("sourceClass"):
                    return False
            if words:
                note = item.get("licenceNote")
                source = note.get("source") if isinstance(note, dict) else None
                haystack = _joined([item.get("name"), item.get("category"), *item.get("tags", []), "" if source is None else source]).lower()
                if words not in haystack:
                    return False
            return True

        found = [item for item in k.state["library"] if keep(item, text)]
        # The workstation's Library index holds the linked folders' files too; it has matched the words itself.
        from ..library.catalog_world import catalog_for

        catalog = catalog_for(k)
        if not catalog.world:
            have = {item["id"] for item in found}
            for item in catalog.search_items(k, text or None):
                if item["id"] not in have and keep(item, None):
                    have.add(item["id"])
                    found.append(item)
        return found

    return k.reply(answer)


@rpc("library.samplePictures")
def library_sample_pictures(k: Any) -> Any:
    return k.reply(lambda: k.state["samplePictures"])


@rpc("library.searchByPicture")
def library_search_by_picture(k: Any, sample_picture_id: Any) -> Any:
    def answer() -> Any:
        matches = k.state["pictureMatches"].get(sample_picture_id) if isinstance(sample_picture_id, str) else None
        if not matches:
            if matches is None:
                k.fail("not-found", f"There is no sample picture {js_string(sample_picture_id)}.")
            return []
        library = k.state["library"]
        found = []
        for m in matches:
            item = _find(library, lambda i: i["id"] == m["itemId"])
            if item is not None:
                found.append({"item": item, "similarity": m["similarity"]})
        return sorted(found, key=lambda m: m["similarity"], reverse=True)

    return k.reply(answer)


@rpc("library.sources")
def library_sources(k: Any) -> Any:
    def answer() -> Any:
        library = k.state["library"]
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "sourceClass": c["sourceClass"],
                "state": "signed-out" if c["state"] == "not-connected" else c["state"],
                "stateText": c["stateText"],
                "itemCount": sum(1 for i in library if i.get("sourceId") == c["id"]),
            }
            for c in k.state["connectors"]
            if c.get("sourceClass") is not None
        ]

    return k.reply(answer)


@rpc("library.holding")
def library_holding(k: Any) -> Any:
    return k.reply(lambda: k.state["holding"])


@rpc("library.fileIntoLibrary")
def library_file_into_library(k: Any, holding_id: Any) -> Any:
    # Rule HF and real filing (library/holding.py): copied from the Holding Folder into the first linked Library
    # folder under Incoming/<Source name>/, with its Licence Note beside it.
    from ..library.holding import file_into_library

    return k.reply(lambda: file_into_library(k, holding_id))


@rpc("library.discard")
def library_discard(k: Any, holding_id: Any) -> Any:
    def answer() -> Any:
        if not any(h["id"] == holding_id for h in k.state["holding"]):
            k.fail("not-found", f"There is no Holding Folder item {js_string(holding_id)}.")
        k.state["holding"] = [h for h in k.state["holding"] if h["id"] != holding_id]
        k.store.emit(["library"])
        return UNDEFINED

    return k.reply(answer)


# ---------------------------------------------------------------- the Hub
def _connector_or_throw(k: Any, id: Any) -> dict[str, Any]:
    connector = _find(k.state["connectors"], lambda c: c["id"] == id)
    if connector is None:
        k.fail("not-found", f"There is no Connector {js_string(id)}.")
    return connector


@rpc("hub.maxPlugins")
def hub_max_plugins(k: Any) -> Any:
    return k.reply(lambda: k.state["maxPlugins"])


@rpc("hub.extensions")
def hub_extensions(k: Any) -> Any:
    return k.reply(lambda: k.state["extensions"])


@rpc("hub.setExtensionEnabled")
def hub_set_extension_enabled(k: Any, id: Any, enabled: Any) -> Any:
    def answer() -> Any:
        extension = _find(k.state["extensions"], lambda e: e["id"] == id)
        if extension is None:
            k.fail("not-found", f"There is no Extension {js_string(id)}.")
        extension["enabled"] = enabled
        k.store.emit(["hub"])
        return extension

    return k.reply(answer)


@rpc("hub.connectors")
def hub_connectors(k: Any) -> Any:
    return k.reply(lambda: k.state["connectors"])


@rpc("hub.signIn")
def hub_sign_in(k: Any, id: Any) -> Any:
    def answer() -> Any:
        connector = _connector_or_throw(k, id)
        if not connector.get("canSignIn"):
            k.fail("sign-in-unavailable", f"{connector['name']} has no sign-in.")
        # A Connector that needs a key signs in only once its key is stored (rule KY).
        key_id = next((name for name, connector_id in KEY_CONNECTORS.items() if connector_id == id), None)
        key = _find(k.state["keys"], lambda x: x["id"] == key_id) if key_id else None
        if key is not None and not key.get("present"):
            k.fail("sign-in-unavailable", f"{connector['name']} has no key stored. Store its key in Settings first, then sign in.")
        connector["state"] = "signed-in"
        connector["stateText"] = "Signed in"
        k.store.emit(["hub", "library"])
        return connector

    return k.reply(answer)


@rpc("hub.signOut")
def hub_sign_out(k: Any, id: Any) -> Any:
    def answer() -> Any:
        connector = _connector_or_throw(k, id)
        if not connector.get("canSignIn"):
            k.fail("sign-in-unavailable", f"{connector['name']} has no sign-in.")
        connector["state"] = "signed-out"
        connector["stateText"] = "Not signed in"
        k.store.emit(["hub", "library"])
        return connector

    return k.reply(answer)
