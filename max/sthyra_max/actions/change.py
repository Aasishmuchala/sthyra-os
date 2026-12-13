"""Change actions: they alter what is already in the scene, and each returns what it replaced."""

from __future__ import annotations

from typing import Any

from ..memory_scene import CORE_PROPS, SET_ASIDE_LAYER
from ..registry import action
from ..scene_api import SceneApi
from ._args import as_text, bad, req_ids, req_str, text_map, vec3


@action("material.assign", "change")
def material_assign(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"before": scene.assign_material(req_ids(values), req_str(values, "material"))}


@action("property.set", "change")
def property_set(scene: SceneApi, values: dict[str, Any]) -> Any:
    ids = req_ids(values)
    prop = req_str(values, "property")
    if prop in CORE_PROPS:
        raise bad(f"{prop} has its own action; property.set does not change it.")
    if "value" not in values:
        raise bad("value is missing.")
    value = as_text(values["value"])
    missing = [row["name"] for row in scene.get_objects(ids) if prop not in row["props"]]
    if missing:
        raise bad(f"{missing[0]} has no property called {prop}.")
    return {"before": scene.set_property(ids, prop, value)}


@action("object.transform", "change")
def object_transform(scene: SceneApi, values: dict[str, Any]) -> Any:
    ids = req_ids(values)
    position, rotation, scale = (vec3(values, k, required=False) for k in ("position", "rotation", "scale"))
    if position is None and rotation is None and scale is None:
        raise bad("Give position, rotation or scale.")
    return {"before": scene.set_transform(ids, position, rotation, scale)}


@action("object.reshape", "change")
def object_reshape(scene: SceneApi, values: dict[str, Any]) -> Any:
    ids = req_ids(values)
    modifier = values.get("modifier")
    if not isinstance(modifier, dict):
        raise bad("modifier must give a class and its values.")
    # A modifier goes on top of the stack. The shape underneath is never collapsed.
    return {"added": scene.add_modifier(ids, req_str(modifier, "class"), text_map(modifier, "values"))}


@action("object.set-aside", "change")
def object_set_aside(scene: SceneApi, values: dict[str, Any]) -> Any:
    return {"before": scene.set_layer(req_ids(values), SET_ASIDE_LAYER)}


@action("render-settings.change", "change")
def render_settings_change(scene: SceneApi, values: dict[str, Any]) -> Any:
    if "value" not in values:
        raise bad("value is missing.")
    return {"before": scene.set_render_setting(req_str(values, "property"), as_text(values["value"]))}


@action("paths.relink", "change")
def paths_relink(scene: SceneApi, values: dict[str, Any]) -> Any:
    items = values.get("items")
    if not isinstance(items, list) or not items:
        raise bad("items must list at least one path to change.")
    clean = []
    for item in items:
        if not isinstance(item, dict):
            raise bad("Each item needs a from path and a to path.")
        clean.append({"from": req_str(item, "from"), "to": req_str(item, "to")})
    return {"changed": scene.relink(clean)}


@action("object.return", "change", internal=True)
def object_return(scene: SceneApi, values: dict[str, Any]) -> Any:
    layers = values.get("layers")
    if not isinstance(layers, dict) or not layers:
        raise bad("layers must map object ids to layer names.")
    if not all(isinstance(k, str) and isinstance(v, str) and v for k, v in layers.items()):
        raise bad("layers must map object ids to layer names.")
    scene.get_objects(list(layers))
    for layer in dict.fromkeys(layers.values()):
        scene.set_layer([i for i, name in layers.items() if name == layer], layer)
    return {}


@action("object.remove-modifier", "change", internal=True)
def object_remove_modifier(scene: SceneApi, values: dict[str, Any]) -> Any:
    scene.remove_modifier(req_str(values, "id"), req_str(values, "modifierName"))
    return {}
