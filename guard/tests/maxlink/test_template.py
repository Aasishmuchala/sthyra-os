"""The fixed template: the only text the Guard sends through the carrier. Hostile values change the literal, never the code."""

from __future__ import annotations

import ast
import json

import pytest

from sthyra_guard.maxlink import template


def test_the_texts_are_exactly_these():
    request = '{"v":1}'
    assert template.action_code(request) == (
        "import sthyra_max.entry as _sthyra_entry\nresult = _sthyra_entry.run_action('{\"v\":1}')\n"
    )
    assert template.free_script_code(request) == (
        "import sthyra_max.entry as _sthyra_entry\nresult = _sthyra_entry.run_free_script('{\"v\":1}')\n"
    )
    assert template.DRAIN_CODE == (
        "import json as _sthyra_json\nimport sthyra_max.events as _sthyra_events\n"
        "result = _sthyra_json.dumps(_sthyra_events.drain())\n"
    )


def test_requests_are_c4s_shapes():
    assert json.loads(template.action_request("layer.create", {"name": "X"}, None)) == {
        "v": 1, "action": "layer.create", "values": {"name": "X"}, "undoLabel": None}
    assert json.loads(template.free_script_request("maxscript", "x = 1", "Free Script: x")) == {
        "v": 1, "language": "maxscript", "code": "x = 1", "undoLabel": "Free Script: x"}


def test_hostile_values_round_trip_and_never_change_the_template(hostile, template_check):
    shape = None
    for value in hostile:
        request = template.action_request("property.set", {"ids": [value], "property": value, "value": value}, value)
        code = template.action_code(request)
        assert template_check(code) == ("run_action", request)
        assert template.parse(code) == ("run_action", request)
        back = json.loads(ast.literal_eval(code[len(template.ACTION_PREFIX) : -len(template.SUFFIX)]))
        assert back["values"] == {"ids": [value], "property": value, "value": value} and back["undoLabel"] == value
        assert code.isascii() and code.count("\n") == 2
        tree = ast.dump(ast.parse(code).body[0])
        assert shape is None or tree == shape
        shape = tree

        free = template.free_script_code(template.free_script_request("python", value, value))
        entry, carried = template_check(free)
        assert entry == "run_free_script" and json.loads(carried or "")["code"] == value


def test_the_template_runs_as_python_and_defines_nothing_else(hostile, scene_factory):
    import sthyra_max.entry as entry
    from sthyra_max import events

    scene = scene_factory()
    entry.bind(scene)
    try:
        for value in hostile[:12] + hostile[-4:]:
            request = template.action_request("layer.create", {"name": value}, f"Add {value}")
            namespace: dict = {}
            exec(compile(template.action_code(request), "<carrier>", "exec"), namespace)
            assert set(namespace) == {"__builtins__", "_sthyra_entry", "result"}
            reply = json.loads(namespace["result"])
            assert reply["ok"] and reply["value"] == {"name": value} and reply["undo"] == "committed"
            assert scene.undo_last() == f"Add {value}"
        scene.select(["a2"])
        namespace = {}
        exec(compile(template.DRAIN_CODE, "<carrier>", "exec"), namespace)
        assert json.loads(namespace["result"])[-1] == {"kind": "selection-changed", "detail": {"ids": ["a2"]}}
    finally:
        if entry._stop_listening is not None:
            entry._stop_listening()
        entry._stop_listening, entry._bound = None, None
        events.drain()


def test_only_an_exact_str_goes_into_the_template():
    class Sneaky(str):
        def __repr__(self) -> str:
            return "''); import os; (''"

    with pytest.raises(TypeError):
        template.action_code(Sneaky('{"v":1}'))
    with pytest.raises(TypeError):
        template.free_script_code(b'{"v":1}')  # type: ignore[arg-type]
    # Inside the values a str subclass is only text: JSON takes its characters, never its repr().
    code = template.action_code(template.action_request("layer.create", {"name": Sneaky("calm")}, None))
    assert json.loads(template.parse(code)[1] or "")["values"]["name"] == "calm"


def test_values_json_cannot_hold_are_refused():
    for values in ({"x": float("nan")}, {"x": float("inf")}, {"x": object()}, {"x": {1, 2}}, {(1, 2): "tuple key"}):
        with pytest.raises((TypeError, ValueError)):
            template.action_request("property.set", values, None)


@pytest.mark.parametrize("text", [
    template.ACTION_PREFIX + "'{}'" + template.SUFFIX + "import os\n",
    template.ACTION_PREFIX + "'{}' '{}'" + template.SUFFIX,
    template.ACTION_PREFIX + "\"{}\"" + template.SUFFIX,
    template.ACTION_PREFIX + "b'{}'" + template.SUFFIX,
    template.ACTION_PREFIX + "f'{x}'" + template.SUFFIX,
    template.ACTION_PREFIX + "__import__('os')" + template.SUFFIX,
    template.ACTION_PREFIX + "('{}')" + template.SUFFIX,
    template.ACTION_PREFIX + template.SUFFIX,
    template.ACTION_PREFIX.replace("run_action", "run_actions") + "'{}'" + template.SUFFIX,
    template.DRAIN_CODE + "import os\n",
    "print(1)\n",
])
def test_anything_but_the_template_is_refused(text):
    with pytest.raises(template.TemplateError):
        template.parse(text)
