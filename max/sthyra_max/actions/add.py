"""Add actions: they put something new in the scene and touch nothing that was there."""

from __future__ import annotations

from typing import Any

from ..memory_scene import PRIMITIVES
from ..registry import action
from ..scene_api import SceneApi
from ._args import bad, is_number, one_of, opt_str, req_str, text_map, vec3

LIGHT_TYPES = ("Free Area", "Target Area", "Omni", "Spot", "Direct", "Sun", "Dome", "IES")
CAMERA_TYPES = ("Physical", "Target", "Free")


@action("material.create", "add")
def material_create(scene: SceneApi, values: dict[str, Any]) -> Any:
    name = req_str(values, "name")
    return {"name": scene.create_material(name, opt_str(values, "class") or "Physical Material", text_map(values, "values"))}


@action("light.create", "add")
def light_create(scene: SceneApi, values: dict[str, Any]) -> Any:
    name = req_str(values, "name")
    kind = one_of(req_str(values, "type"), LIGHT_TYPES, "type")
    return {"id": scene.create_light(name, kind, vec3(values, "position") or [0.0] * 3, text_map(values, "props"))}


@action("camera.create", "add")
def camera_create(scene: SceneApi, values: dict[str, Any]) -> Any:
    name = req_str(values, "name")
    kind = one_of(req_str(values, "type"), CAMERA_TYPES, "type")
    return {"id": scene.create_camera(name, kind, vec3(values, "position") or [0.0] * 3, text_map(values, "props"))}


@action("object.create", "add")
def object_create(scene: SceneApi, values: dict[str, Any]) -> Any:
    name = req_str(values, "name")
    shape = one_of(req_str(values, "shape"), tuple(PRIMITIVES), "shape")
    size = vec3(values, "size", required=False) or [100.0, 100.0, 100.0]
    if any(s <= 0 for s in size):
        raise bad("size must be three numbers above zero.")
    return {"id": scene.create_object(name, shape, vec3(values, "position") or [0.0] * 3, size, opt_str(values, "layer"))}


@action("asset.merge", "add")
def asset_merge(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"ids": scene.merge_asset(req_str(values, "path"), req_str(values, "layer"))}


@action("layer.create", "add")
def layer_create(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"name": scene.create_layer(req_str(values, "name"))}


@action("scene.save-as-version", "add")
def scene_save_as_version(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"file": scene.save_as(req_str(values, "path"))}
