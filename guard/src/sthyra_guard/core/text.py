"""The words and money formats the Guard's rules use, and the JavaScript behaviour they rely on.

A port of the parts of `app/src/guard/labels.ts`, `app/src/guard/money.ts` and `app/src/lib/format.ts` that the
sample Guard's rules and core read. The sample Guard is TypeScript, so its sentences are made with JavaScript's own
string and number conversions; the `js_*` helpers here give the same text, so both Guards write the same sentences.
Only the standard library is used.
"""

from __future__ import annotations

import math
import re
from decimal import ROUND_HALF_UP, Context, Decimal
from typing import Final


class _Absent:
    """JavaScript's `undefined`: what a field that is not there reads as. Falsy, and never equal to None."""

    __slots__ = ()

    def __bool__(self) -> bool:
        return False

    def __repr__(self) -> str:
        return 'ABSENT'


ABSENT: Final = _Absent()


def nullish(value: object) -> bool:
    """True for None and ABSENT: what `??` and `?.` stop at."""
    return value is None or value is ABSENT


def js_truthy(value: object) -> bool:
    """JavaScript truthiness: a list or a dict is true even when empty, NaN is false."""
    if value is None or value is ABSENT or value is False:
        return False
    if value is True:
        return True
    if isinstance(value, (int, float)):
        return value == value and value != 0
    if isinstance(value, str):
        return value != ''
    return True


# What `String.prototype.trim` removes: JavaScript's WhiteSpace and LineTerminator characters. Python's own `strip()`
# also removes U+001C to U+001F and U+0085, and keeps U+FEFF, so it would trim differently.
_JS_SPACE: Final = (
    '\t\n\u000b\u000c\r              '
    '    　﻿'
)


def js_trim(text: str) -> str:
    """`text.trim()`."""
    return text.strip(_JS_SPACE)


_MAX_SAFE: Final = 2**53


def js_number_string(value: float) -> str:
    """`String(n)` for a JavaScript number: "5" for 5.0, "1e+21", "1e-7", the shortest digits that read back."""
    if isinstance(value, int) and not isinstance(value, bool):
        if abs(value) <= _MAX_SAFE:
            return str(value)
        value = float(value)  # JavaScript holds every number as a double
    x = float(value)
    if math.isnan(x):
        return 'NaN'
    if x == 0:
        return '0'
    if x < 0:
        return '-' + js_number_string(-x)
    if math.isinf(x):
        return 'Infinity'
    _, digit_tuple, exponent = Decimal(repr(x)).normalize().as_tuple()
    digits = ''.join(str(d) for d in digit_tuple)
    k = len(digits)
    n = k + int(exponent)
    if k <= n <= 21:
        return digits + '0' * (n - k)
    if 0 < n <= 21:
        return f'{digits[:n]}.{digits[n:]}'
    if -6 < n <= 0:
        return '0.' + '0' * (-n) + digits
    e = n - 1
    mantissa = digits if k == 1 else f'{digits[0]}.{digits[1:]}'
    return f'{mantissa}e{"+" if e >= 0 else "-"}{abs(e)}'


def js_string(value: object) -> str:
    """`String(value)` for a parsed JSON value or ABSENT."""
    if value is ABSENT:
        return 'undefined'
    if value is None:
        return 'null'
    if value is True:
        return 'true'
    if value is False:
        return 'false'
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)):
        return js_number_string(value)
    if isinstance(value, (list, tuple)):
        return ','.join('' if nullish(v) else js_string(v) for v in value)
    return '[object Object]'


def js_floor(x: float) -> float:
    """`Math.floor(x)`."""
    x = float(x)
    if not math.isfinite(x):
        return x
    return float(math.floor(x))


def js_round(x: float) -> float:
    """`Math.round(x)`: halves go up, so -2.5 is -2 (Python's `round` would give -2 and 2.5 would give 2)."""
    x = float(x)
    if not math.isfinite(x):
        return x
    below = math.floor(x)
    return float(below + 1 if x - below >= 0.5 else below)


def js_to_fixed(x: float, digits: int) -> str:
    """`x.toFixed(digits)`: rounded on the exact value, a tie going away from zero (1.25 gives "1.3")."""
    x = float(x)
    if math.isnan(x):
        return 'NaN'
    if abs(x) >= 1e21:
        return js_number_string(x)
    sign = '-' if x < 0 else ''
    rounded = Decimal(abs(x)).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP, context=Context(prec=200))
    return sign + format(rounded, 'f')


# ---------- lib/format.ts ----------

_THOUSANDS: Final = re.compile(r'\B(?=(\d{3})+(?!\d))', re.ASCII)


def format_count(n: float) -> str:
    """4812 → "4,812"."""
    whole, _, frac = js_number_string(n).partition('.')
    grouped = _THOUSANDS.sub(',', whole)
    return f'{grouped}.{frac}' if frac else grouped


def format_usd(cents: float) -> str:
    """3840 → "$38.40". Money is integer cents everywhere."""
    x = float(cents)
    sign = '-' if x < 0 else ''
    whole = abs(js_round(x))
    dollars = js_floor(whole / 100)
    rest = js_number_string(whole % 100).rjust(2, '0')
    return f'{sign}${format_count(dollars)}.{rest}'


def plural(n: float, one: str, many: object = ABSENT) -> str:
    """"3 objects", "1 object"."""
    if many is ABSENT:
        many = f'{js_string(one)}s'
    return f'{format_count(n)} {js_string(one) if n == 1 else js_string(many)}'


def format_bytes(size: float) -> str:
    """1536 → "1.5 KB"; 2_400_000_000 → "2.4 GB"."""
    if size < 1024:
        return f'{js_number_string(size)} B'
    units = ('KB', 'MB', 'GB', 'TB')
    value = size / 1024
    unit = 0
    while value >= 1024 and unit < len(units) - 1:
        value /= 1024
        unit += 1
    if value >= 100:
        shown = js_number_string(js_round(value))
    else:
        shown = js_to_fixed(value, 1)
        if shown.endswith('.0'):
            shown = shown[:-2]
    return f'{shown} {units[unit]}'


# ---------- money.ts ----------


def spend_status(spend_cents: float, cap_cents: float) -> str:
    """at-cap when spend >= cap, warning from 80% of the cap, else ok."""
    if spend_cents >= cap_cents:
        return 'at-cap'
    if spend_cents * 100 >= cap_cents * 80:
        return 'warning'
    return 'ok'


def percent_of_cap(spend_cents: float, cap_cents: float) -> float:
    """Whole percent of the cap, rounded down."""
    if cap_cents <= 0:
        return 100
    result = js_floor((float(spend_cents) * 100) / float(cap_cents))
    return int(result) if math.isfinite(result) else result


# ---------- labels.ts (the words follow GLOSSARY.md) ----------

LEVEL_LABELS: Final[dict[str, str]] = {
    'look': 'Look',
    'add': 'Add',
    'change': 'Change',
}

SETTING_LABELS: Final[dict[str, str]] = {
    'cloud-allowed': 'Cloud Allowed',
    'nda': 'NDA',
}

ROLE_LABELS: Final[dict[str, str]] = {
    'coordinator': 'Coordinator',
    'material': 'Material',
    'technical': 'Technical',
    'creative-director': 'Creative Director',
    'lighting': 'Lighting',
    'asset': 'Asset',
    'rendering': 'Rendering',
    'visualisation': 'Visualisation',
    'landscape': 'Landscape',
    'modelling': 'Modelling',
}

# In the order the Roles are listed everywhere.
ROLE_ORDER: Final[tuple[str, ...]] = (
    'coordinator',
    'material',
    'technical',
    'creative-director',
    'lighting',
    'asset',
    'rendering',
    'visualisation',
    'landscape',
    'modelling',
)

REQUEST_KIND_LABELS: Final[dict[str, str]] = {
    'typed-action': 'Typed Action',
    'extension-command': 'Extension Command',
    'free-script': 'Free Script',
}

CHANGE_KIND_LABELS: Final[dict[str, str]] = {
    'assign-material': 'Material assigned',
    'set-property': 'Value changed',
    'transform': 'Moved, turned or scaled',
    'reshape': 'Shape changed',
    'set-aside': 'Set Aside',
    'relink-paths': 'File paths relinked',
    'render-settings': 'Render settings changed',
    'free-script': 'Free Script',
}

CHANGE_STATE_LABELS: Final[dict[str, str]] = {
    'awaiting-approval': 'Waiting for a decision',
    'rejected': 'Rejected',
    'applying': 'Applying',
    'awaiting-verdict': 'Keep or Reverse?',
    'kept': 'Kept',
    'reversed': 'Reversed',
}

# The three apply steps of an approved Change, in order, as the Guard reports them in `applyProgress`.
APPLY_STEP_LABELS: Final[tuple[str, ...]] = (
    'Applying in 3ds Max as one undo step',
    'Writing the Change Record',
    'Rendering the after region',
)

# The four steps a Free Script goes through, at the strictest setting.
STRICT_APPLY_STEP_LABELS: Final[tuple[str, ...]] = (
    'Taking a Recovery Point',
    'Applying in 3ds Max as one undo step',
    'Comparing the Locked Set before and after',
    'Rendering the after region',
)

HISTORY_KIND_LABELS: Final[dict[str, str]] = {
    'request': 'Request',
    'refusal': 'Refusal',
    'quote': 'Quote',
    'spend': 'Spend',
    'approval': 'Approval',
    'rejection': 'Rejection',
    'change-record': 'Change Record',
    'kept': 'Kept',
    'reversed': 'Reversed',
    'standing-approval': 'Standing Approval',
    'rule': 'Standing Rule',
    'locked-set': 'Locked Set',
    'session': 'Session',
    'recovery-point': 'Recovery Point',
    'delivery': 'Delivery',
    'project': 'Project',
}
