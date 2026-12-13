"""The rules port on what JSON cannot carry: Python values the wire never makes, copies, and the module's own imports.

The cross-language cases (`test_rules_cases.py`) cover every export on JSON input; these cover the Python side of the
same checks: tuples, subclasses, bools as numbers, keys that are not text, NaN, and that nothing given is changed.
"""

from __future__ import annotations

import ast
import copy
import math
import sys
from collections import OrderedDict
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard.core import rules, text
from sthyra_guard.core.rules import (
    ai_side_copy,
    classify,
    is_valid_amount,
    request_shape_problem,
    unknown_request_kind_reason,
)
from sthyra_guard.core.text import ABSENT

CORE = Path(rules.__file__).resolve().parent


def _request(**extra: Any) -> dict[str, Any]:
    return {'projectId': 'veranza', 'role': 'material', 'requestKind': 'typed-action', 'action': 'material.assign', **extra}


def _imports(path: Path) -> list[tuple[int, str]]:
    found: list[tuple[int, str]] = []
    for node in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
        if isinstance(node, ast.Import):
            found.extend((0, alias.name) for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            found.append((node.level, node.module or ''))
    return found


@pytest.mark.parametrize('name', ['rules.py', 'text.py'])
def test_only_the_standard_library_and_text_are_imported(name: str) -> None:
    for level, module in _imports(CORE / name):
        if level == 0:
            assert module.split('.')[0] in sys.stdlib_module_names or module == '__future__', module
        else:
            assert name == 'rules.py' and (level, module) == (1, 'text'), module


# ---------- request shapes ----------


def test_a_well_formed_request_has_no_problem() -> None:
    assert request_shape_problem(_request(objectIds=['obj-0001'], values={'material': 'Oak'})) is None


@pytest.mark.parametrize('value', [OrderedDict(_request()), ('a',), 'text', 5, None, ABSENT])
def test_only_a_plain_dict_is_a_request(value: Any) -> None:
    assert request_shape_problem(value) == 'The Guard could not read this request: it is not a request.'


class _ListLike(list):  # type: ignore[type-arg]
    pass


@pytest.mark.parametrize('object_ids', [('obj-0001',), _ListLike(['obj-0001']), {'obj-0001'}])
def test_object_ids_must_be_a_plain_list(object_ids: Any) -> None:
    assert request_shape_problem(_request(objectIds=object_ids)) == (
        'The Guard could not read this request: its list of objects must be a list of objects. Nothing was made.'
    )


@pytest.mark.parametrize('values', [{1: 'Oak'}, {('a',): 'Oak'}, OrderedDict(material='Oak'), {'material': b'Oak'}])
def test_values_are_a_plain_dict_of_text_by_text(values: Any) -> None:
    assert request_shape_problem(_request(values=values)) == (
        'The Guard could not read this request: its values must be named values, each as text. Nothing was made.'
    )


@pytest.mark.parametrize('amount', [True, False, '35', None, [35]])
def test_a_bool_is_never_an_amount(amount: Any) -> None:
    paid = {'connectorId': 'higgsfield', 'amountCents': amount, 'label': 'One picture'}
    assert request_shape_problem(_request(paid=paid)) == (
        'The Guard could not read this request: its paid step must give a Connector and a label as text, and an amount '
        'as a number. Nothing was made.'
    )


def test_nan_has_the_shape_of_a_number_but_is_no_amount() -> None:
    paid = {'connectorId': 'higgsfield', 'amountCents': math.nan, 'label': 'One picture'}
    assert request_shape_problem(_request(paid=paid)) is None
    assert is_valid_amount(math.nan) is False


@pytest.mark.parametrize(
    ('amount', 'valid'),
    [
        (1, True),
        (5.0, True),
        (2**53 - 1, True),
        (2**53, False),
        (-5, False),
        (0, False),
        (0.5, False),
        (math.inf, False),
        (True, False),
        (False, False),
        ('5', False),
        (None, False),
        (ABSENT, False),
    ],
)
def test_valid_amounts(amount: Any, valid: bool) -> None:
    assert is_valid_amount(amount) is valid


# ---------- the AI-side copy ----------


def test_the_copy_is_fresh_and_drops_what_the_ai_side_does_not_say() -> None:
    given = _request(
        objectIds=['obj-0001'],
        values={'title': 'Mine', 'material': 'Oak', '__proto__': 'x'},
        paid={'connectorId': 'higgsfield', 'amountCents': 35, 'label': 'One picture', 'extra': 1},
        sendsPicture={'connectorId': 'higgsfield', 'extra': 1},
        requestedBy={'name': 'Someone'},
        somethingElse=True,
    )
    before = copy.deepcopy(given)
    out = ai_side_copy(given)
    assert given == before
    assert out == {
        'projectId': 'veranza',
        'role': 'material',
        'requestKind': 'typed-action',
        'action': 'material.assign',
        'objectIds': ['obj-0001'],
        'values': {'material': 'Oak'},
        'paid': {'connectorId': 'higgsfield', 'amountCents': 35, 'label': 'One picture'},
        'sendsPicture': {'connectorId': 'higgsfield'},
    }
    out['objectIds'].append('obj-0002')
    out['values']['material'] = 'Pine'
    assert given['objectIds'] == ['obj-0001']
    assert given['values']['material'] == 'Oak'


def test_whole_number_keys_come_first_as_javascript_lists_them() -> None:
    out = ai_side_copy(_request(values={'b': '1', '10': '2', '2': '3', '02': '4', '٣': '5'}))
    assert list(out['values']) == ['2', '10', 'b', '02', '٣']


def test_a_paid_step_without_an_amount_stays_without_one() -> None:
    out = ai_side_copy(_request(paid={'connectorId': 'runway', 'label': 'A film'}))
    assert out['paid'] == {'connectorId': 'runway', 'label': 'A film'}


# ---------- classification (P1: the Guard's own tables decide) ----------


def test_what_a_request_says_about_itself_is_not_read() -> None:
    claimed = _request(declaredLevel='look', paid={'connectorId': 'x', 'amountCents': 1, 'label': 'x'})
    result = classify(claimed, [])
    assert result['ok'] is True
    assert result['classification']['level'] == 'change'
    assert result['classification']['kind'] == 'assign-material'
    assert result['classification']['paid'] is False
    picture = classify(_request(action='picture.generate'), [])
    assert picture['ok'] is True and picture['classification']['sendsPicture'] is True


def test_an_extension_command_takes_the_hubs_own_entry() -> None:
    command = {'id': 'build', 'level': 'add', 'paid': True, 'connectorId': 'higgsfield', 'priceCents': 35}
    extension = {'id': 'matforge', 'name': 'MatForge', 'enabled': True, 'commands': [command]}
    result = classify(_request(requestKind='extension-command', action='matforge.build'), [extension])
    assert result['ok'] is True
    assert result['classification']['command'] is command
    assert result['classification']['extension'] is extension
    assert result['classification']['priceCents'] == 35


def test_an_unhashable_action_is_refused_not_raised() -> None:
    result = classify(_request(action=['material.assign']), [])
    assert result == {
        'ok': False,
        'code': 'unknown-action',
        'reason': 'This request names no action as text. The Guard runs only the actions on its fixed list.',
    }
    assert rules.needs_scene(_request(action=['files.list'])) is True


def test_absent_and_none_read_as_undefined_and_null() -> None:
    assert not ABSENT
    assert ABSENT is not None
    assert unknown_request_kind_reason(ABSENT).startswith('undefined is not a kind of request')
    assert unknown_request_kind_reason(None).startswith('null is not a kind of request')
    without_kind = {'projectId': 'veranza', 'role': 'material', 'action': 'scene.summary'}
    assert classify(without_kind, [])['reason'].startswith('undefined is not')  # type: ignore[typeddict-item]


# ---------- the JavaScript conversions the sentences rely on ----------


@pytest.mark.parametrize(
    ('value', 'shown'),
    [
        (5, '5'),
        (5.0, '5'),
        (-0.0, '0'),
        (0.1, '0.1'),
        (1.5e-7, '1.5e-7'),
        (0.000001, '0.000001'),
        (1e21, '1e+21'),
        (1.5e300, '1.5e+300'),
        (123456789012345680000.0, '123456789012345680000'),
        (2**60, '1152921504606847000'),
        (2**53 + 1, '9007199254740992'),
        (math.inf, 'Infinity'),
        (-math.inf, '-Infinity'),
        (math.nan, 'NaN'),
    ],
)
def test_number_text(value: float, shown: str) -> None:
    assert text.js_number_string(value) == shown


def test_rounding_and_trimming_follow_javascript() -> None:
    assert text.js_round(-2.5) == -2
    assert text.js_round(2.5) == 3
    assert text.js_round(0.49999999999999994) == 0
    assert text.js_to_fixed(1.25, 1) == '1.3'
    assert text.js_to_fixed(-0.04, 1) == '-0.0'
    assert text.js_trim('﻿  Position 　') == 'Position'
    assert text.js_trim('\x1cPosition\x85') == '\x1cPosition\x85'
    assert text.js_string([1, None, [2.0, ABSENT], 'a']) == '1,,2,,a'
    assert text.js_string({'a': 1}) == '[object Object]'


def test_money_text() -> None:
    assert text.format_usd(3840) == '$38.40'
    assert text.format_usd(-0.4) == '-$0.00'
    assert text.format_usd(123456789) == '$1,234,567.89'
    assert text.plural(1, 'object') == '1 object'
    assert text.plural(4812, 'object') == '4,812 objects'
    assert text.percent_of_cap(1, 3) == 33


# ---------- the tables ----------


def test_every_change_level_typed_action_names_its_kind() -> None:
    for name, entry in rules.TYPED_ACTIONS.items():
        if entry['level'] == 'change':
            assert entry.get('kind') in text.CHANGE_KIND_LABELS, name
        else:
            assert 'kind' not in entry, name
    for kind in rules.PROPERTY_KINDS.values():
        assert kind in text.CHANGE_KIND_LABELS
    assert set(text.ROLE_ORDER) == set(text.ROLE_LABELS)
