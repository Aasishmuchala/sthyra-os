"""The film area (areas/film.py): the four separate apps through the film apps adapter, clips that a Concept never
leaves as, the storyboard and camera path checks; the carrier's apps while finding them is not written; and that what
the area writes is on disk after a restart."""

from __future__ import annotations

from typing import Any

import pytest

from sthyra_guard.adapters import film_apps as apps_module
from sthyra_guard.adapters.film_apps import NOT_LOOKED_FOR, WorkstationFilmApps
from sthyra_guard.clock import FixedClock
from sthyra_guard.errors import GuardError
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.standin.film_apps import StandInFilmApps
from sthyra_guard.world import load_guard

NOW = "2026-12-09T10:00:00.000Z"


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


def restart(k: GuardKernel) -> GuardKernel:
    k.persist()
    return load_guard(k.config, clock=FixedClock.at(NOW), options={"now": NOW})


def test_the_four_apps_of_the_world(world: GuardKernel) -> None:
    apps = call(world, "film.apps")
    assert [a["id"] for a in apps] == ["render-to-film", "maxfarm", "plate", "staffage"]
    for app in apps:
        if app["id"] in ("maxfarm", "staffage"):
            assert (app["state"], app["note"]) == ("not-found", "Its code is not yet recovered.")


def test_opening_an_app_hands_it_the_project_and_is_written_down(world: GuardKernel) -> None:
    error = refused(world, "film.open", "maxfarm", "veranza")
    assert (error.code, error.message) == ("app-not-found", "MaxFarm was not found on this workstation.")
    assert refused(world, "film.open", "nowhere-app", "veranza").message == "There is no separate app nowhere-app."
    assert refused(world, "film.open", "plate", "nowhere").code == "not-found"
    history = len(call(world, "history.list", "veranza"))
    plate = call(world, "film.open", "plate", "veranza")
    assert plate["lastOpenedAt"] == NOW
    entries = call(world, "history.list", "veranza")
    assert len(entries) == history + 1
    assert entries[0]["summary"] == "Opened PLATE with Trifecta Veranza loaded."
    apps = apps_module.film_apps_for(world)
    assert isinstance(apps, StandInFilmApps)
    assert apps.opened == [("plate", "veranza", world.stores.folder_of("veranza"))]
    again = restart(world)
    assert next(a for a in call(again, "film.apps") if a["id"] == "plate")["lastOpenedAt"] == NOW


def test_with_the_carrier_no_app_is_found_or_opened_yet(world: GuardKernel) -> None:
    world.runtime[apps_module.RUNTIME_KEY] = WorkstationFilmApps()
    error = refused(world, "film.open", "plate", "veranza")
    assert (error.code, error.message) == ("app-not-found", "Sthyra OS cannot open PLATE on this workstation yet.")
    assert next(a for a in call(world, "film.apps") if a["id"] == "plate")["lastOpenedAt"] != NOW

    # A Guard with no film data of its own (the carrier's first start) lists the four apps as the adapter finds them.
    del world.state["areas"]["film"]
    world.config.mode = "carrier"
    apps = call(world, "film.apps")
    assert [a["id"] for a in apps] == ["render-to-film", "maxfarm", "plate", "staffage"]
    assert all(a["state"] == "not-found" and a["note"] == NOT_LOOKED_FOR and a["version"] is None for a in apps)
    assert call(world, "film.clips", "veranza") == []
    assert call(world, "film.storyboard", "veranza") is None
    assert call(world, "film.pathChecks", "veranza") == []


def test_a_concept_clip_is_never_sent_and_a_finish_is_sent_once(world: GuardKernel) -> None:
    clips = call(world, "film.clips", "veranza")
    concept = next(c for c in clips if c["label"] == "concept")
    assert (concept["watermarked"], concept["canSendToClient"]) == (True, False)
    error = refused(world, "film.sendClipToClient", concept["id"])
    assert (error.code, error.message) == ("concept-not-deliverable", "A Concept can never be delivered to a client.")
    finish = next(c for c in clips if c["label"] == "finish" and not c["sentToClientAt"])
    history = len(call(world, "history.list", "veranza"))
    sent = call(world, "film.sendClipToClient", finish["id"])
    assert sent["sentToClientAt"] == NOW
    entry = call(world, "history.list", "veranza")[0]
    assert entry["summary"] == f'Marked the clip "{finish["title"]}" as sent to the client. Sample data: nothing left the studio.'
    assert call(world, "film.sendClipToClient", finish["id"]) == sent
    assert len(call(world, "history.list", "veranza")) == history + 1
    assert refused(world, "film.sendClipToClient", "clip-none").code == "not-found"
    assert call(world, "film.clips", "birchfield") == []


def test_storyboard_moves_keep_the_numbers_whole(world: GuardKernel) -> None:
    board = call(world, "film.storyboard", "veranza")
    ids = [s["id"] for s in board["shots"]]
    moved = call(world, "film.moveStoryboardShot", "veranza", ids[1], "up")
    assert [s["id"] for s in moved["shots"]] == [ids[1], ids[0], *ids[2:]]
    assert [s["n"] for s in moved["shots"]] == list(range(1, len(ids) + 1))
    assert moved["updatedAt"] == NOW
    order = [s["id"] for s in moved["shots"]]
    assert [s["id"] for s in call(world, "film.moveStoryboardShot", "veranza", order[0], "up")["shots"]] == order
    assert [s["id"] for s in call(world, "film.moveStoryboardShot", "veranza", order[-1], "down")["shots"]] == order
    assert refused(world, "film.moveStoryboardShot", "veranza", "sb-none", "up").message == "There is no storyboard shot sb-none."
    assert refused(world, "film.moveStoryboardShot", "cedar", ids[0], "up").message == "Cedar Row has no storyboard."
    assert [s["id"] for s in call(restart(world), "film.storyboard", "veranza")["shots"]] == order


def test_path_checks(world: GuardKernel) -> None:
    checks = call(world, "film.pathChecks", "veranza")
    assert len(checks) > 1 and any(c["findings"] for c in checks)
    assert call(world, "film.pathChecks", "cedar") == []
    assert call(world, "film.storyboard", "cedar") is None
    assert refused(world, "film.pathChecks", "nowhere").code == "not-found"


def test_an_archived_project_takes_no_film_work(world: GuardKernel) -> None:
    world.project("veranza")["archived"] = True
    assert refused(world, "film.open", "plate", "veranza").code == "project-archived"
    clip = next(c for c in call(world, "film.clips", "veranza") if c["label"] == "finish")
    assert refused(world, "film.sendClipToClient", clip["id"]).code == "project-archived"
    board = call(world, "film.storyboard", "veranza")
    assert refused(world, "film.moveStoryboardShot", "veranza", board["shots"][0]["id"], "down").code == "project-archived"
