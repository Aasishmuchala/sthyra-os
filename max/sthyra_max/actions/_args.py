"""Checks on the values an action receives. Each refusal says in plain words what was wrong."""

from __future__ import annotations

import math
from typing import Any

from ..memory_scene import fmt_num
from ..scene_api import ActionError


def bad(message: str) -> ActionError:
    return ActionError("bad-values", message)


def is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def req_str(values: dict[str, Any], key: str) -> str:
    value = values.get(key)
    if not isinstance(value, str) or not value.strip():
        raise bad(f"{key} must be some text.")
    return value


def opt_str(values: dict[str, Any], key: str) -> str | None:
    if values.get(key) is None:
        return None
    return req_str(values, key)


def opt_int(values: dict[str, Any], key: str, default: int, low: int, high: int) -> int:
    value = values.get(key, default)
    if value is None:
        value = default
    if isinstance(value, bool) or not isinstance(value, int):
        raise bad(f"{key} must be a whole number.")
    if not low <= value <= high:
        raise bad(f"{key} must be between {low} and {high}.")
    return value


def req_ids(values: dict[str, Any], key: str = "ids", limit: int = 500) -> list[str]:
    value = values.get(key)
    if not isinstance(value, list) or not value:
        raise bad(f"{key} must be a list with at least one object id.")
    if len(value) > limit:
        raise bad(f"{key} may hold at most {limit} ids.")
    if not all(isinstance(i, str) and i for i in value):
        raise bad(f"{key} must hold object ids as text.")
    return list(dict.fromkeys(value))


def vec3(values: dict[str, Any], key: str, required: bool = True) -> list[float] | None:
    value = values.get(key)
    if value is None:
        if required:
            raise bad(f"{key} must be three numbers: x, y, z.")
        return None
    if not isinstance(value, list) or len(value) != 3 or not all(is_number(v) for v in value):
        raise bad(f"{key} must be three numbers: x, y, z.")
    return [float(v) for v in value]


def text_map(values: dict[str, Any], key: str) -> dict[str, str]:
    value = values.get(key)
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise bad(f"{key} must be a list of names with values.")
    return {str(k): as_text(v, key) for k, v in value.items()}


def as_text(value: Any, key: str = "value") -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return "true" if value else "false"
    if is_number(value):
        return fmt_num(value)
    raise bad(f"{key} must be text, a number or true or false.")


def one_of(value: str, allowed: tuple[str, ...], key: str) -> str:
    if value not in allowed:
        raise bad(f"{key} must be one of: {', '.join(allowed)}.")
    return value
