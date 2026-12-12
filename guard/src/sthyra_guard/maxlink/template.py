"""The only Python text the Guard ever sends through the carrier.

The carrier runs any Python it is given inside Max (ADR-0001), so the Guard never builds code from values. Every request
is one of three fixed texts. Two call a Max-side entry point (C4) with the JSON request as a single string literal made
by `repr()` of an exact `str`; the third collects the queued scene events and has nothing in it at all. A value can
change what the literal says, never the shape of the code around it.

The request JSON is made with every non-ASCII character escaped, so the literal is plain ASCII whatever the values are.
"""

from __future__ import annotations

import ast
import json
from typing import Any, Literal

PROTOCOL = 1

# [box] Stage 0 C2: the carrier hands back the text's `result` variable (CHANGELOG 2.0 names it), a str, unchanged; and
# Max's startup file has put `sthyra_max` on the path of Max's own Python.
_IMPORT = "import sthyra_max.entry as _sthyra_entry\n"
ACTION_PREFIX = _IMPORT + "result = _sthyra_entry.run_action("
FREE_SCRIPT_PREFIX = _IMPORT + "result = _sthyra_entry.run_free_script("
SUFFIX = ")\n"
# [box] question 9: a drain changes nothing in the scene, so the carrier's undo step around it must leave no entry in
# Max's undo list (otherwise `undo.last` would take back that empty step instead of the newest Sthyra step).
DRAIN_CODE = (
    "import json as _sthyra_json\n"
    "import sthyra_max.events as _sthyra_events\n"
    "result = _sthyra_json.dumps(_sthyra_events.drain())\n"
)

EntryPoint = Literal["run_action", "run_free_script", "drain"]


class TemplateError(ValueError):
    """Text that is not exactly one of the three templates."""


def _json(request: dict[str, Any]) -> str:
    # ensure_ascii: the literal stays plain ASCII; allow_nan=False: NaN and Infinity never reach Max (rule 10).
    return json.dumps(request, ensure_ascii=True, allow_nan=False, separators=(",", ":"))


def action_request(action: str, values: dict[str, Any], undo_label: str | None) -> str:
    """C4's `run_action` request as JSON text. Raises TypeError or ValueError for values JSON cannot hold."""
    return _json({"v": PROTOCOL, "action": action, "values": values, "undoLabel": undo_label})


def free_script_request(language: str, code: str, undo_label: str) -> str:
    """C4's `run_free_script` request as JSON text."""
    return _json({"v": PROTOCOL, "language": language, "code": code, "undoLabel": undo_label})


def _literal(request_json: str) -> str:
    if type(request_json) is not str:
        # A subclass of str could answer repr() with anything; only an exact str goes into the template.
        raise TypeError("The request must be JSON text.")
    literal = str.__repr__(request_json)
    if ast.literal_eval(literal) != request_json or "\n" in literal:
        raise TemplateError("The request did not make a clean literal.")
    return literal


def action_code(request_json: str) -> str:
    return ACTION_PREFIX + _literal(request_json) + SUFFIX


def free_script_code(request_json: str) -> str:
    return FREE_SCRIPT_PREFIX + _literal(request_json) + SUFFIX


def parse(code: str) -> tuple[EntryPoint, str | None]:
    """The inverse: which template a text is and the request it carries. Raises TemplateError for anything else."""
    if code == DRAIN_CODE:
        return "drain", None
    for entry, prefix in (("run_action", ACTION_PREFIX), ("run_free_script", FREE_SCRIPT_PREFIX)):
        if code.startswith(prefix) and code.endswith(SUFFIX) and len(code) > len(prefix) + len(SUFFIX):
            middle = code[len(prefix) : len(code) - len(SUFFIX)]
            try:
                request = ast.literal_eval(middle)
            except (ValueError, SyntaxError, TypeError, MemoryError, RecursionError):
                raise TemplateError("The text carries something that is not a literal.") from None
            if type(request) is not str or prefix + str.__repr__(request) + SUFFIX != code:
                raise TemplateError("The text is not exactly the template.")
            return entry, request  # type: ignore[return-value]
    raise TemplateError("The text is not one of the templates.")
