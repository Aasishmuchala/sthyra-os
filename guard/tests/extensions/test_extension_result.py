"""The common result: checked strictly, and a result off the shape is read as a failure that cannot say what it did."""

from __future__ import annotations

import copy
from typing import Any, Callable

import pytest

from sthyra_guard.extensions.result import NOT_UNDERSTOOD, ResultError, failed_result, parse_result, read_result

GOOD: dict[str, Any] = {
    "succeeded": True,
    "created": [{"kind": "object", "id": "obj-new-0001", "name": "Sthyra_Marker"}, {"kind": "layer", "id": "Sthyra_Markers", "name": "Sthyra_Markers"}],
    "changeRecord": [
        {"object": "a1", "property": "Name", "before": "Wall_01", "after": "X_Wall_01"},
        {"object": "a2", "property": "Bump amount", "before": None, "after": "0.4"},
        {"object": "render-settings", "property": "Noise limit", "before": "0.01", "after": ""},
    ],
    "messages": ["Renamed 2 objects.", ""],
    "filesCreated": ["C:/Projects/Test/marker.json"],
    "value": {"renamed": 2, "nested": [1, 2.5, None, True, "x"]},
}


def test_a_well_formed_result_comes_through_unchanged() -> None:
    assert parse_result(copy.deepcopy(GOOD)) == GOOD
    plain = {k: v for k, v in GOOD.items() if k != "value"}
    assert parse_result(plain) == plain
    assert read_result(copy.deepcopy(GOOD)) == (GOOD, None)


def test_the_hosts_answer_for_a_failed_command_is_well_formed() -> None:
    failed = failed_result("The photo was too small.")
    assert parse_result(failed) == failed and failed["succeeded"] is False


def edit(change: Callable[[dict[str, Any]], None]) -> dict[str, Any]:
    raw = copy.deepcopy(GOOD)
    change(raw)
    return raw


@pytest.mark.parametrize(
    ("raw", "words"),
    [
        (None, "The result must be an object"),
        ([], "The result must be an object"),
        ("ok", "The result must be an object"),
        (edit(lambda r: r.pop("succeeded")), "The result needs succeeded."),
        (edit(lambda r: r.pop("changeRecord")), "The result needs changeRecord."),
        (edit(lambda r: r.update(rows=[])), "a field the common result does not have: rows."),
        (edit(lambda r: r.update(succeeded=1)), "succeeded must be true or false."),
        (edit(lambda r: r.update(succeeded="true")), "succeeded must be true or false."),
        (edit(lambda r: r.update(created={})), "created must be a list."),
        (edit(lambda r: r["created"].append({"kind": "light", "id": "x", "name": "x"})), "created[2].kind must be object, layer or material."),
        (edit(lambda r: r["created"].append({"kind": "object", "id": "", "name": "x"})), "created[2].id must be some text."),
        (edit(lambda r: r["created"].append({"kind": "object", "id": 7, "name": "x"})), "created[2].id must be some text."),
        (edit(lambda r: r["changeRecord"].append({"object": "a1", "property": "Name", "before": "x"})), "changeRecord[3] needs after."),
        (edit(lambda r: r["changeRecord"].append({"object": "a1", "property": "", "before": "x", "after": "y"})), "changeRecord[3].property must be some text."),
        (edit(lambda r: r["changeRecord"].append({"object": "a1", "property": "P", "before": 1, "after": "y"})), "changeRecord[3].before must be some text."),
        (edit(lambda r: r["changeRecord"].append({"object": "a1", "property": "P", "before": "x", "after": False})), "changeRecord[3].after must be some text."),
        (edit(lambda r: r["changeRecord"].append({"object": "a1", "property": "P", "before": "x", "after": "y", "why": "z"})), "a field the common result does not have: why."),
        (edit(lambda r: r["changeRecord"].append({"object": None, "property": "P", "before": "x", "after": "y"})), "changeRecord[3].object must be some text."),
        (edit(lambda r: r.update(messages="Done")), "messages must be a list."),
        (edit(lambda r: r["messages"].append(3)), "messages[2] must be some text."),
        (edit(lambda r: r["messages"].append("x" * 4001)), "messages[2] is longer than 4000 characters."),
        (edit(lambda r: r.update(messages=["m"] * 101)), "messages holds more than 100 entries."),
        (edit(lambda r: r["filesCreated"].append("")), "filesCreated[1] must be some text."),
        (edit(lambda r: r.update(value=float("nan"))), "value must be JSON."),
        (edit(lambda r: r.update(value={1, 2})), "value must be JSON."),
    ],
)
def test_a_result_off_the_shape_fails_closed(raw: Any, words: str) -> None:
    with pytest.raises(ResultError) as caught:
        parse_result(raw)
    assert words in caught.value.message
    result, problem = read_result(raw)
    assert problem is not None and words in problem
    assert result == {"succeeded": False, "created": [], "changeRecord": [], "messages": [NOT_UNDERSTOOD], "filesCreated": []}
