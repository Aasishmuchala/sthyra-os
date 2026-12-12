"""Look actions: they read the scene and never change it."""

from __future__ import annotations

from typing import Any

from ..registry import action
from ..scene_api import SceneApi
from ._args import bad, is_number, opt_int, opt_str, req_ids, req_str


@action("scene.summary", "look")
def scene_summary(scene: SceneApi, values: dict[str, Any]) -> Any:
    return scene.summary()


@action("objects.list", "look")
def objects_list(scene: SceneApi, values: dict[str, Any]) -> Any:
    offset = opt_int(values, "offset", 0, 0, 10_000_000)
    limit = opt_int(values, "limit", 100, 1, 500)
    return scene.list_objects(offset, limit, opt_str(values, "search"), opt_str(values, "layer"))


@action("selection.read", "look")
def selection_read(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"ids": scene.selection()}


@action("object.details", "look")
def object_details(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"rows": scene.get_objects(req_ids(values))}


@action("material.details", "look")
def material_details(scene: SceneApi, values: dict[str, Any]) -> Any:
    return scene.material_details(req_str(values, "name"))


@action("cameras.list", "look")
def cameras_list(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"cameras": scene.cameras()}


@action("lights.list", "look")
def lights_list(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"lights": scene.lights()}


@action("render-settings.read", "look")
def render_settings_read(scene: SceneApi, values: dict[str, Any]) -> Any:
    return scene.render_settings()


@action("scene.dependencies", "look")
def scene_dependencies(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"files": scene.dependencies()}


@action("viewport.grab", "look")
def viewport_grab(scene: SceneApi, values: dict[str, Any]) -> Any:
    return scene.viewport_grab(req_str(values, "dest"))


@action("region.render", "look")
def region_render(scene: SceneApi, values: dict[str, Any]) -> Any:
    dest = req_str(values, "dest")
    limit = values.get("timeLimitS")
    if not is_number(limit) or limit <= 0:
        raise bad("timeLimitS must be a number of seconds above zero.")
    region = values.get("region")
    if region is not None:
        if not isinstance(region, list) or len(region) != 4 or not all(is_number(v) and 0 <= v <= 1 for v in region):
            raise bad("region must be four numbers from 0 to 1: x0, y0, x1, y1.")
        if not (region[0] < region[2] and region[1] < region[3]):
            raise bad("region must run from its top left corner to a bottom right corner that lies further on.")
        region = [float(v) for v in region]
    return scene.region_render(dest, opt_str(values, "camera"), region, float(limit))
