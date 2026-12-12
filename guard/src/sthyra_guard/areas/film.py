"""Film, on member `film`: the four separate apps, clips, the storyboard and camera path checks. A Concept clip is
never sent to a client.

A port of app/src/guard/sample/areas/film.ts. The rules, order of operations and sentences are the sample's.

What real infrastructure changes:
- The four apps are found and opened through `FilmApps` (adapters/film_apps.py): on the stand-in, the world's apps; with
  the carrier, none is found until finding and opening them on the workstation is written. Opening an app hands it
  the Project's real folder; the app list, the time it was last opened and History stay the Guard's.
- With the carrier the area starts with the apps the adapter reports and no clips, storyboards or path checks; in
  stand-in and test modes with the world's.
- Marking a clip as sent writes "Sample data:" in History only in stand-in and test modes, as core/studio.py does for
  a picture.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..adapters.film_apps import film_apps_for
from ..core.studio import CONCEPT_REASON
from ..core.text import js_string, js_truthy
from ..registry import rpc

if TYPE_CHECKING:
    from ..kernel import GuardKernel


def _area(k: GuardKernel) -> dict[str, Any]:
    def seed() -> dict[str, Any]:
        if k.config.uses_stand_in:
            from ..standin.film_apps import world_area

            film = world_area(k, "film")
            if film is not None:
                return film
        return {"apps": film_apps_for(k).apps(), "clips": [], "storyboards": [], "pathChecks": {}}

    return k.area("film", seed)


def _clip_of(k: GuardKernel, clip_id: Any) -> dict[str, Any]:
    clip = next((c for c in _area(k)["clips"] if c["id"] == clip_id), None)
    if clip is None:
        k.fail("not-found", f"There is no clip {js_string(clip_id)}.")
    return clip


@rpc("film.apps")
def film_apps(k: GuardKernel) -> Any:
    return k.reply(lambda: _area(k)["apps"])


@rpc("film.open")
def film_open(k: GuardKernel, app_id: Any, project_id: Any) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        found = next((a for a in _area(k)["apps"] if a["id"] == app_id), None)
        if found is None:
            k.fail("not-found", f"There is no separate app {js_string(app_id)}.")
        if found["state"] == "not-found":
            k.fail("app-not-found", f"{found['name']} was not found on this workstation.")
        film_apps_for(k).open(found, project, k.stores.folder_of(project["id"]))
        found["lastOpenedAt"] = k.now()
        k.store.append_history(
            {"projectId": project_id, "kind": "request", "summary": f"Opened {found['name']} with {project['name']} loaded.", "person": k.person()["name"]}
        )
        k.store.emit(["film", "history"], project_id)
        return found

    return k.reply(answer)


@rpc("film.clips")
def film_clips(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return [c for c in _area(k)["clips"] if c["projectId"] == project_id]

    return k.reply(answer)


@rpc("film.sendClipToClient")
def film_send_clip_to_client(k: GuardKernel, clip_id: Any) -> Any:
    def answer() -> Any:
        clip = _clip_of(k, clip_id)
        k.require_not_archived(clip["projectId"])
        if clip["label"] == "concept":
            k.fail("concept-not-deliverable", CONCEPT_REASON)
        # Already sent: nothing changes and nothing is written again.
        if js_truthy(clip.get("sentToClientAt")):
            return clip
        clip["sentToClientAt"] = k.now()
        nothing_left = "Sample data: nothing left the studio." if k.config.uses_stand_in else "Nothing left the studio."
        k.store.append_history(
            {
                "projectId": clip["projectId"],
                "kind": "request",
                "summary": f'Marked the clip "{clip["title"]}" as sent to the client. {nothing_left}',
                "person": k.person()["name"],
            }
        )
        k.store.emit(["film", "history"], clip["projectId"])
        return clip

    return k.reply(answer)


@rpc("film.storyboard")
def film_storyboard(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return next((s for s in _area(k)["storyboards"] if s["projectId"] == project_id), None)

    return k.reply(answer)


@rpc("film.moveStoryboardShot")
def film_move_storyboard_shot(k: GuardKernel, project_id: Any, shot_id: Any, direction: Any) -> Any:
    def answer() -> Any:
        project = k.require_not_archived(project_id)
        board = next((s for s in _area(k)["storyboards"] if s["projectId"] == project_id), None)
        if board is None:
            k.fail("not-found", f"{project['name']} has no storyboard.")
        shots = board["shots"]
        start = next((i for i, s in enumerate(shots) if s["id"] == shot_id), -1)
        if start < 0:
            k.fail("not-found", f"There is no storyboard shot {js_string(shot_id)}.")
        to = start - 1 if direction == "up" else start + 1
        # At an end nothing changes.
        if to < 0 or to >= len(shots):
            return board
        shot = shots.pop(start)
        shots.insert(to, shot)
        for i, s in enumerate(shots):
            s["n"] = i + 1
        board["updatedAt"] = k.now()
        k.store.emit(["film"], project_id)
        return board

    return k.reply(answer)


@rpc("film.pathChecks")
def film_path_checks(k: GuardKernel, project_id: Any) -> Any:
    def answer() -> Any:
        k.project(project_id)
        return _area(k)["pathChecks"].get(project_id) or []

    return k.reply(answer)
