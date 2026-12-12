"""The common result every Extension Command answers with (architecture 6), checked strictly and failing closed.

```
{ "succeeded": bool,
  "created": [{ "kind": "object" | "layer" | "material", "id": str, "name": str }],
  "changeRecord": [{ "object": str, "property": str, "before": str | null, "after": str | null }],
  "messages": [str],            for the artist
  "filesCreated": [str],        files written beside the scene (Appendix A, point 6)
  "value"?: any JSON }          the command's own answer, as its `returns` states (a Look's reading)
```

`object` is an object id, or `render-settings` for a render setting. A result that is not exactly this shape is read
as a failure that cannot say what it did: `read_result` answers it as not succeeded, with the reason, and the Guard
treats the step as one no Change Record can reverse (undo it, offer the Recovery Point).
"""

from __future__ import annotations

import json
from typing import Any, Literal, NotRequired, TypedDict

CREATED_KINDS = ("object", "layer", "material")
MOST_CREATED = 10_000
MOST_RECORD_ITEMS = 100_000
MOST_MESSAGES = 100
MOST_FILES = 1_000
LONGEST_MESSAGE = 4_000
LONGEST_VALUE = 10_000
NOT_UNDERSTOOD = "The Extension's answer was not in the common result shape, so the Guard cannot say what it did."


class Created(TypedDict):
    kind: Literal["object", "layer", "material"]
    id: str
    name: str


class RecordItem(TypedDict):
    object: str
    property: str
    before: str | None
    after: str | None


class ExtensionResult(TypedDict):
    succeeded: bool
    created: list[Created]
    changeRecord: list[RecordItem]
    messages: list[str]
    filesCreated: list[str]
    value: NotRequired[Any]


class ResultError(ValueError):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _exact(value: Any, where: str, keys: tuple[str, ...], optional: tuple[str, ...] = ()) -> dict[str, Any]:
    if type(value) is not dict:
        raise ResultError(f"{where} must be an object with named fields.")
    for key in value:
        if key not in keys and key not in optional:
            raise ResultError(f"{where} has a field the common result does not have: {key}.")
    for key in keys:
        if key not in value:
            raise ResultError(f"{where} needs {key}.")
    return value


def _items(value: Any, where: str, most: int) -> list[Any]:
    if type(value) is not list:
        raise ResultError(f"{where} must be a list.")
    if len(value) > most:
        raise ResultError(f"{where} holds more than {most} entries.")
    return value


def _text(value: Any, where: str, longest: int, *, empty: bool = False) -> str:
    if not isinstance(value, str) or (not empty and not value):
        raise ResultError(f"{where} must be some text.")
    if len(value) > longest:
        raise ResultError(f"{where} is longer than {longest} characters.")
    return value


def _value_text(value: Any, where: str) -> str | None:
    return None if value is None else _text(value, where, LONGEST_VALUE, empty=True)


def parse_result(raw: Any) -> ExtensionResult:
    """The result, checked; ResultError says what is wrong."""
    top = _exact(raw, "The result", ("succeeded", "created", "changeRecord", "messages", "filesCreated"), ("value",))
    if not isinstance(top["succeeded"], bool):
        raise ResultError("succeeded must be true or false.")
    created: list[Created] = []
    for i, item in enumerate(_items(top["created"], "created", MOST_CREATED)):
        entry = _exact(item, f"created[{i}]", ("kind", "id", "name"))
        if entry["kind"] not in CREATED_KINDS:
            raise ResultError(f"created[{i}].kind must be object, layer or material.")
        created.append({"kind": entry["kind"], "id": _text(entry["id"], f"created[{i}].id", LONGEST_VALUE),
                        "name": _text(entry["name"], f"created[{i}].name", LONGEST_VALUE, empty=True)})
    record: list[RecordItem] = []
    for i, item in enumerate(_items(top["changeRecord"], "changeRecord", MOST_RECORD_ITEMS)):
        entry = _exact(item, f"changeRecord[{i}]", ("object", "property", "before", "after"))
        record.append({
            "object": _text(entry["object"], f"changeRecord[{i}].object", LONGEST_VALUE),
            "property": _text(entry["property"], f"changeRecord[{i}].property", LONGEST_VALUE),
            "before": _value_text(entry["before"], f"changeRecord[{i}].before"),
            "after": _value_text(entry["after"], f"changeRecord[{i}].after"),
        })
    messages = [_text(m, f"messages[{i}]", LONGEST_MESSAGE, empty=True)
                for i, m in enumerate(_items(top["messages"], "messages", MOST_MESSAGES))]
    files = [_text(f, f"filesCreated[{i}]", LONGEST_VALUE) for i, f in enumerate(_items(top["filesCreated"], "filesCreated", MOST_FILES))]
    result: ExtensionResult = {"succeeded": top["succeeded"], "created": created, "changeRecord": record,
                               "messages": messages, "filesCreated": files}
    if "value" in top:
        try:
            result["value"] = json.loads(json.dumps(top["value"], allow_nan=False))
        except (TypeError, ValueError, RecursionError):
            raise ResultError("value must be JSON.") from None
    return result


def failed_result(message: str) -> ExtensionResult:
    """A command that did not succeed: nothing created, nothing recorded, the reason for the artist."""
    return {"succeeded": False, "created": [], "changeRecord": [], "messages": [message], "filesCreated": []}


def read_result(raw: Any) -> tuple[ExtensionResult, str | None]:
    """The result and None when it is well formed; otherwise a failed result and the reason. Never raises."""
    try:
        return parse_result(raw), None
    except ResultError as error:
        return failed_result(NOT_UNDERSTOOD), error.message
