"""The AI's text values, read against the Guard's own property list (P1), and turned into what 3ds Max takes.

A request carries every value as text (`values: Record<string, string>`). What a value may be is decided here, from
the Guard's tables, never from the request: a position is three numbers "x, y, z", a listed property is a number in
its range, anything else the scene table holds is plain text. A value that cannot be read is a `ValueProblem` with a
sentence a person can read; the caller refuses the request with it.

Numbers are written back as C4 prints them (shortest decimals, no trailing zeros), so the value a Change records is
the value 3ds Max shows once it is written.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Callable, Final, Literal

from .rules import canonical_property
from .text import js_trim


class ValueProblem(Exception):
    """A value the Guard cannot read. `reason` is the sentence for the refusal."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


# ---------------------------------------------------------------- numbers and vectors
def fmt_num(value: float) -> str:
    """C4's number: shortest decimals, no trailing zeros, no exponent. 100.0 is "100", 0.30 is "0.3"."""
    text = format(Decimal(repr(float(value))), "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def fmt_vec(values: list[float]) -> str:
    """C4's vector: "x, y, z"."""
    return ", ".join(fmt_num(v) for v in values)


_NUMBER: Final = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")


def parse_number(text: str, what: str) -> float:
    """One finite number written as text. Thousands separators are not read: "96,480" is not a number."""
    clean = js_trim(text)
    if not _NUMBER.fullmatch(clean):
        raise ValueProblem(f"{what} must be a number.")
    number = float(clean)
    if not math.isfinite(number):
        raise ValueProblem(f"{what} must be a number of a size 3ds Max can hold.")
    return number


def parse_vector(text: str, what: str, count: int = 3) -> list[float]:
    """"x, y, z" (or `count` numbers), separated by commas."""
    parts = text.split(",")
    names = "x, y, z" if count == 3 else f"{count} numbers"
    if len(parts) != count or not all(js_trim(p) for p in parts):
        raise ValueProblem(f"{what} must be {names}, separated by commas.")
    try:
        return [parse_number(p, what) for p in parts]
    except ValueProblem:
        raise ValueProblem(f"{what} must be {names}, separated by commas.") from None


# ---------------------------------------------------------------- the Guard's property list
PropertyType = Literal["vector", "number", "whole", "text"]


@dataclass(frozen=True)
class PropertySpec:
    type: PropertyType
    low: float | None = None
    high: float | None = None
    # A value equal to `low` is refused (a scale of 0 flattens an object).
    above_low: bool = False


# The properties whose values the Guard reads, and their ranges. Any other property the scene table holds on the
# target is plain text; Material and Layer name a material and a layer.
# [box] Stage 0 C2: confirm these ranges against what 3ds Max and V-Ray accept on the workstation.
PROPERTY_VALUES: Final[dict[str, PropertySpec]] = {
    "Position": PropertySpec("vector"),
    "Rotation": PropertySpec("vector"),
    "Scale": PropertySpec("vector", low=0, above_low=True),
    "Pivot": PropertySpec("vector"),
    "Vertices": PropertySpec("whole", low=0),
    "Bump amount": PropertySpec("number", low=-10, high=10),
    "UV tiling": PropertySpec("number", low=0, high=1000, above_low=True),
    "Intensity": PropertySpec("number", low=0, high=1_000_000),
    "Material": PropertySpec("text"),
    "Layer": PropertySpec("text"),
    "Name": PropertySpec("text"),
}


def _in_range(number: float, spec: PropertySpec, what: str) -> None:
    if spec.low is not None and (number < spec.low or (spec.above_low and number == spec.low)):
        bound = f"above {fmt_num(spec.low)}" if spec.above_low else f"at least {fmt_num(spec.low)}"
        raise ValueProblem(f"{what} must be {bound}.")
    if spec.high is not None and number > spec.high:
        raise ValueProblem(f"{what} must be at most {fmt_num(spec.high)}.")


def property_value(property: str, text: str) -> str:
    """The value `text` for `property`, read and written back as C4 prints it."""
    name = canonical_property(property)
    spec = PROPERTY_VALUES.get(name)
    if spec is None or spec.type == "text":
        if not js_trim(text):
            raise ValueProblem(f"{name} needs a value, and none was given.")
        return text
    if spec.type == "vector":
        vector = parse_vector(text, name)
        if spec.low is not None:
            for number in vector:
                _in_range(number, spec, f"Each number of {name}")
        return fmt_vec(vector)
    number = parse_number(text, name)
    if spec.type == "whole" and not number.is_integer():
        raise ValueProblem(f"{name} must be a whole number.")
    _in_range(number, spec, name)
    return fmt_num(number)


# The value keys a transform reads, and the property each one writes.
TRANSFORM_KEYS: Final[dict[str, str]] = {"position": "Position", "rotation": "Rotation", "scale": "Scale"}


def change_values(
    action_kind: str | None, named: str | None, values: Mapping[str, str] | None
) -> dict[str, str] | None:
    """The values of a Change with every value the Guard reads checked and written as C4 prints it.

    `named` is the property the request writes by name (property.set, a plain value, a render setting); its
    `value` is read against that property. A transform's position, rotation and scale are read as vectors. Other
    values are left as given. Render settings are the scene's, not objects', so their values stay text.
    """
    if values is None:
        return None
    out = dict(values)
    if named is not None and "value" in out and action_kind != "render-settings":
        out["value"] = property_value(named, out["value"])
    if action_kind == "transform":
        for field, prop in TRANSFORM_KEYS.items():
            if field in out:
                out[field] = property_value(prop, out[field])
    return out


# ---------------------------------------------------------------- Look and Add values for 3ds Max (C4)
OBJECTS_LIMIT: Final = 100
REGION_TIME_LIMIT_S: Final = 60.0
REGION_TIME_LIMIT_MAX_S: Final = 600.0
# The layer an asset is merged onto when the request names none: always a Sthyra layer.
ASSET_LAYER: Final = "Sthyra_Assets"


def _text(values: Mapping[str, str], key: str) -> str | None:
    value = values.get(key)
    return value if isinstance(value, str) and js_trim(value) else None


def _whole(values: Mapping[str, str], key: str, default: int, low: int, high: int, what: str) -> int:
    given = _text(values, key)
    if given is None:
        return default
    number = parse_number(given, what)
    if not number.is_integer() or not low <= number <= high:
        raise ValueProblem(f"{what} must be a whole number from {low} to {high}.")
    return int(number)


def _vector(values: Mapping[str, str], key: str, what: str) -> list[float] | None:
    given = _text(values, key)
    return None if given is None else parse_vector(given, what)


def _look_objects_list(values: Mapping[str, str]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "offset": _whole(values, "offset", 0, 0, 10_000_000, "The offset"),
        "limit": _whole(values, "limit", OBJECTS_LIMIT, 1, 500, "The limit"),
    }
    for field in ("search", "layer"):
        given = _text(values, field)
        if given is not None:
            out[field] = given
    return out


def _look_material_details(values: Mapping[str, str]) -> dict[str, Any]:
    name = _text(values, "name") or _text(values, "material")
    if name is None:
        raise ValueProblem("This request needs the name of a material, and it names none.")
    return {"name": js_trim(name)}


def _look_region_render(values: Mapping[str, str]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    camera = _text(values, "camera")
    if camera is not None:
        out["camera"] = js_trim(camera)
    region = _text(values, "region")
    if region is not None:
        corners = parse_vector(region, "The region", count=4)
        if not all(0 <= n <= 1 for n in corners) or not (corners[0] < corners[2] and corners[1] < corners[3]):
            raise ValueProblem(
                "The region must be four numbers from 0 to 1, x0, y0, x1, y1, from its top left corner to its bottom right."
            )
        out["region"] = corners
    limit = _text(values, "timeLimitS")
    seconds = REGION_TIME_LIMIT_S if limit is None else parse_number(limit, "The time limit")
    if not 0 < seconds <= REGION_TIME_LIMIT_MAX_S:
        raise ValueProblem(f"The time limit must be above 0 and at most {fmt_num(REGION_TIME_LIMIT_MAX_S)} seconds.")
    out["timeLimitS"] = seconds
    return out


LOOK_VALUES: Final[dict[str, Callable[[Mapping[str, str]], dict[str, Any]]]] = {
    "scene.summary": lambda values: {},
    "objects.list": _look_objects_list,
    "selection.read": lambda values: {},
    "material.details": _look_material_details,
    "cameras.list": lambda values: {},
    "lights.list": lambda values: {},
    "render-settings.read": lambda values: {},
    "scene.dependencies": lambda values: {},
    "viewport.grab": lambda values: {},
    "region.render": _look_region_render,
}


def look_values(action: str, values: Mapping[str, str] | None) -> dict[str, Any]:
    """The C4 values of a Look, from the request's text. `dest` and `ids` are the Guard's to add."""
    read = LOOK_VALUES.get(action)
    return {} if read is None else read(values or {})


# What 3ds Max makes for an Add (C4), by the Guard's own lists. A request that names none gets the first.
LIGHT_TYPES: Final = ("Omni", "Free Area", "Target Area", "Spot", "Direct", "Sun", "Dome", "IES")
CAMERA_TYPES: Final = ("Physical", "Target", "Free")
SHAPES: Final = ("Box", "Sphere", "Cylinder", "Cone", "Plane", "Torus")


def _name(values: Mapping[str, str], fallback: str) -> str:
    """The name of what an Add makes; with none given, the name the Guard's answer shows ("New light")."""
    given = _text(values, "name")
    return js_trim(given) if given is not None else fallback


def _one_of(values: Mapping[str, str], key: str, allowed: tuple[str, ...], what: str) -> str:
    given = _text(values, key)
    if given is None:
        return allowed[0]
    found = next((a for a in allowed if a.lower() == js_trim(given).lower()), None)
    if found is None:
        raise ValueProblem(f"{what} must be one of {', '.join(allowed[:-1])} or {allowed[-1]}.")
    return found


def _position(values: Mapping[str, str]) -> list[float]:
    return _vector(values, "position", "Position") or [0.0, 0.0, 0.0]


def _add_material(values: Mapping[str, str]) -> dict[str, Any]:
    out: dict[str, Any] = {"name": _name(values, "New material")}
    given = _text(values, "class")
    if given is not None:
        out["class"] = js_trim(given)
    return out


def _add_light(values: Mapping[str, str]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "name": _name(values, "New light"),
        "type": _one_of(values, "type", LIGHT_TYPES, "The type of light"),
        "position": _position(values),
    }
    intensity = _text(values, "intensity")
    if intensity is not None:
        out["props"] = {"Intensity": property_value("Intensity", intensity)}
    return out


def _add_camera(values: Mapping[str, str]) -> dict[str, Any]:
    return {
        "name": _name(values, "New camera"),
        "type": _one_of(values, "type", CAMERA_TYPES, "The type of camera"),
        "position": _position(values),
    }


def _add_object(values: Mapping[str, str]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "name": _name(values, "New object"),
        "shape": _one_of(values, "shape", SHAPES, "The shape"),
        "position": _position(values),
    }
    size = _vector(values, "size", "The size")
    if size is not None:
        if any(n <= 0 for n in size):
            raise ValueProblem("Each number of the size must be above 0.")
        out["size"] = size
    layer = _text(values, "layer")
    if layer is not None:
        out["layer"] = js_trim(layer)
    return out


def _add_layer(values: Mapping[str, str]) -> dict[str, Any]:
    return {"name": _name(values, "New layer")}


def asset_layer(values: Mapping[str, str]) -> str:
    """The layer an asset is merged onto: the one named, which must be a Sthyra layer, else Sthyra_Assets."""
    layer = _text(values, "layer")
    if layer is None:
        return ASSET_LAYER
    layer = js_trim(layer)
    if not layer.startswith("Sthyra_"):
        raise ValueProblem("An asset is merged onto a Sthyra layer only, and the layer named is not one.")
    return layer


ADD_VALUES: Final[dict[str, Callable[[Mapping[str, str]], dict[str, Any]]]] = {
    "material.create": _add_material,
    "light.create": _add_light,
    "camera.create": _add_camera,
    "object.create": _add_object,
    "layer.create": _add_layer,
}


def add_values(action: str, values: Mapping[str, str] | None) -> dict[str, Any]:
    """The C4 values of an Add made from the request's text. Asset merges and versions are read by the caller."""
    read = ADD_VALUES.get(action)
    if read is None:
        raise ValueProblem(f"The Guard does not make {action} from a request's values.")
    return read(values or {})


__all__ = [
    "ADD_VALUES",
    "ASSET_LAYER",
    "CAMERA_TYPES",
    "LIGHT_TYPES",
    "SHAPES",
    "LOOK_VALUES",
    "PROPERTY_VALUES",
    "TRANSFORM_KEYS",
    "PropertySpec",
    "ValueProblem",
    "add_values",
    "asset_layer",
    "change_values",
    "fmt_num",
    "fmt_vec",
    "look_values",
    "parse_number",
    "parse_vector",
    "property_value",
]
