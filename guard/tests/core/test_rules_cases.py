"""Every case in `contract/rules-cases.json` gives the same result in Python as in the TypeScript rules.

The file is written by `app/src/guard/contract/rules-cases.test.ts`, which calls the sample Guard's `rules.ts` (and what
it uses from `money.ts`, `labels.ts` and `lib/format.ts`) on fixed inputs. Results are compared as JSON: a bool is
never a number, 5 and 5.0 are the same number, and the AI-side copy of a request must keep its keys in the same order.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from sthyra_guard.core import rules, text

CASES_FILE = Path(__file__).resolve().parents[3] / 'contract' / 'rules-cases.json'
MODULES: dict[str, ModuleType] = {'rules': rules, 'money': text, 'labels': text, 'format': text}


def _refuse_constant(name: str) -> Any:
    raise ValueError(f'{name} is not JSON')


def _load(raw: str) -> Any:
    return json.loads(raw, parse_constant=_refuse_constant)


CASES: list[dict[str, Any]] = _load(CASES_FILE.read_text(encoding='utf-8'))['cases']


def _is_undefined(value: Any) -> bool:
    return isinstance(value, dict) and value == {'$undefined': True} and value['$undefined'] is True


def _python_name(name: str, is_call: bool) -> str:
    """`aiSideCopy` is `ai_side_copy`; a constant `roleLabels` is `ROLE_LABELS`; `TYPED_ACTIONS` stays."""
    if name.upper() == name:
        return name
    snake = re.sub(r'(?<=[a-z0-9])(?=[A-Z])', '_', name).lower()
    return snake if is_call else snake.upper()


def _same(actual: Any, expected: Any, *, ordered: bool, path: str = '$') -> str | None:
    """None when the two JSON values are the same, else where they first differ."""
    if isinstance(expected, bool) or isinstance(actual, bool):
        ok = isinstance(expected, bool) and isinstance(actual, bool) and actual == expected
        return None if ok else f'{path}: {actual!r} is not {expected!r}'
    if isinstance(expected, (int, float)):
        ok = isinstance(actual, (int, float)) and actual == expected
        return None if ok else f'{path}: {actual!r} is not {expected!r}'
    if isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            return f'{path}: {actual!r} is not {expected!r}'
        for i, (a, e) in enumerate(zip(actual, expected)):
            problem = _same(a, e, ordered=ordered, path=f'{path}[{i}]')
            if problem:
                return problem
        return None
    if isinstance(expected, dict):
        if not isinstance(actual, dict) or set(actual) != set(expected):
            return f'{path}: keys {list(actual) if isinstance(actual, dict) else actual!r} are not {list(expected)}'
        if ordered and list(actual) != list(expected):
            return f'{path}: keys in the order {list(actual)}, not {list(expected)}'
        for key in expected:
            problem = _same(actual[key], expected[key], ordered=ordered, path=f'{path}.{key}')
            if problem:
                return problem
        return None
    return None if type(actual) is type(expected) and actual == expected else f'{path}: {actual!r} is not {expected!r}'


def _case_id(index: int) -> str:
    return f'{index:03d}-{CASES[index]["module"]}.{CASES[index]["export"]}'


@pytest.mark.parametrize('index', range(len(CASES)), ids=_case_id)
def test_case(index: int) -> None:
    case = CASES[index]
    is_call = 'args' in case or 'argsJson' in case
    target = getattr(MODULES[case['module']], _python_name(case['export'], is_call))
    if is_call:
        given = case['args'] if 'args' in case else _load(case['argsJson'])
        args = [text.ABSENT if _is_undefined(a) else a for a in given]
        result = target(*args)
    else:
        result = target
    expected = None if _is_undefined(case['result']) else case['result']
    actual = json.loads(json.dumps(result, allow_nan=False))
    problem = _same(actual, expected, ordered=case['export'] == 'aiSideCopy')
    assert problem is None, f'{case}: {problem}'


def test_the_file_has_at_least_120_calls() -> None:
    assert sum(1 for c in CASES if 'args' in c or 'argsJson' in c) >= 120


def test_every_case_names_something_python_has() -> None:
    missing = [
        f'{c["module"]}.{c["export"]}'
        for c in CASES
        if not hasattr(MODULES[c['module']], _python_name(c['export'], 'args' in c or 'argsJson' in c))
    ]
    assert missing == []
