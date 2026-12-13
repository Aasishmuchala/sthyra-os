"""Internal actions: reached only from Guard code, never from the AI."""

from __future__ import annotations

import os
from typing import Any

from ..registry import action
from ..scene_api import SceneApi
from ._args import req_ids, req_str


@action("scene.fingerprints", "internal", internal=True)
def scene_fingerprints(scene: SceneApi, values: dict[str, Any]) -> Any:
    ids = values.get("ids")
    return scene.fingerprints(None if ids is None else req_ids(values, "ids", limit=100_000))


@action("scene.dirty", "internal", internal=True)
def scene_dirty(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"dirty": scene.dirty()}


@action("scene.save-copy", "internal", internal=True)
def scene_save_copy(scene: SceneApi, values: dict[str, Any]) -> Any:
    return scene.save_copy(req_str(values, "dest"))


@action("scene.open", "internal", internal=True)
def scene_open(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"fileName": scene.open(req_str(values, "path"))}


@action("material.save-to-file", "internal", internal=True)
def material_save_to_file(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"file": scene.save_material_to_file(req_str(values, "name"), req_str(values, "dest"))}


@action("material.load-from-file", "add", internal=True)
def material_load_from_file(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"name": scene.load_material_from_file(req_str(values, "file"))}


@action("undo.last", "internal", internal=True)
def undo_last(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"undone": scene.undo_last()}


@action("max.info", "internal", internal=True)
def max_info(scene: SceneApi, values: dict[str, Any]) -> Any:
    summary = scene.summary()
    return {"version": summary["maxVersion"], "renderer": summary["renderer"],
            "pid": getattr(scene, "pid", os.getpid()), "file": summary["path"]}
