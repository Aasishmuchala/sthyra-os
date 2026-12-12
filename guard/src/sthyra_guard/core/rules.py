"""Pure rule functions of the Guard. No state lives here.

A port of `app/src/guard/sample/rules.ts`: the same tables, checks, order and sentences, names in snake case. The
functions work on parsed JSON: dicts with text keys, lists, text, numbers, booleans and None. A key that is not in a
dict is JavaScript's `undefined` (ABSENT when it has to be passed as a value); None is `null`. Returned records are
plain dicts with the same field names as the TypeScript, so they go over the wire unchanged.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any, Final, Literal, NotRequired, TypedDict

from .text import ABSENT, ROLE_LABELS, format_usd, js_string, js_trim, js_truthy, nullish

Level = Literal['look', 'add', 'change']
ChangeKind = Literal[
    'assign-material', 'set-property', 'transform', 'reshape', 'set-aside', 'relink-paths', 'render-settings', 'free-script'
]
RequestKind = Literal['typed-action', 'extension-command', 'free-script']


class TypedActionEntry(TypedDict):
    level: Level
    kind: NotRequired[ChangeKind]
    paid: NotRequired[bool]
    sendsPicture: NotRequired[bool]


# The fixed table of Typed Actions: level, the kind of Change it makes, whether it is a paid step and whether it always
# sends a picture out (whatever the request says).
TYPED_ACTIONS: Final[dict[str, TypedActionEntry]] = {
    'scene.summary': {'level': 'look'},
    'objects.list': {'level': 'look'},
    'selection.read': {'level': 'look'},
    'object.details': {'level': 'look'},
    'material.details': {'level': 'look'},
    'cameras.list': {'level': 'look'},
    'lights.list': {'level': 'look'},
    'render-settings.read': {'level': 'look'},
    'scene.dependencies': {'level': 'look'},
    'viewport.grab': {'level': 'look'},
    'region.render': {'level': 'look'},
    'files.list': {'level': 'look'},
    'spend.summary': {'level': 'look'},
    'material.create': {'level': 'add'},
    'light.create': {'level': 'add'},
    'camera.create': {'level': 'add'},
    'object.create': {'level': 'add'},
    'asset.merge': {'level': 'add'},
    'layer.create': {'level': 'add'},
    'scene.save-as-version': {'level': 'add'},
    'picture.generate': {'level': 'add', 'paid': True, 'sendsPicture': True},
    'material.assign': {'level': 'change', 'kind': 'assign-material'},
    'property.set': {'level': 'change', 'kind': 'set-property'},
    'object.transform': {'level': 'change', 'kind': 'transform'},
    'object.reshape': {'level': 'change', 'kind': 'reshape'},
    'object.set-aside': {'level': 'change', 'kind': 'set-aside'},
    'render-settings.change': {'level': 'change', 'kind': 'render-settings'},
    'paths.relink': {'level': 'change', 'kind': 'relink-paths'},
    'free-script.propose': {'level': 'change', 'kind': 'free-script'},
}

# What writing a property alters, by the property written, whatever action writes it. Any other property the scene
# table knows is a plain value.
PROPERTY_KINDS: Final[dict[str, ChangeKind]] = {
    'Position': 'transform',
    'Rotation': 'transform',
    'Scale': 'transform',
    'Pivot': 'transform',
    'Shape': 'reshape',
    'Vertices': 'reshape',
    'Layer': 'set-aside',
    'Material': 'assign-material',
}

# How strict each kind of Change is: the kind of a Change is the strictest of its action's and its property's.
_KIND_STRICTNESS: Final[dict[str, int]] = {
    'set-property': 0,
    'render-settings': 0,
    'relink-paths': 1,
    'assign-material': 2,
    'transform': 3,
    'reshape': 4,
    'set-aside': 5,
    'free-script': 6,
}


def strictest_kind(a: ChangeKind, b: ChangeKind) -> ChangeKind:
    strict_a = _KIND_STRICTNESS.get(a)
    strict_b = _KIND_STRICTNESS.get(b)
    # A kind off the table compares as JavaScript's undefined does: never stricter, so `a` stays.
    return b if strict_a is not None and strict_b is not None and strict_b > strict_a else a


def canonical_property(property: object) -> str:
    """A property name as the Guard's own table spells it ("position" is Position), else the name trimmed."""
    if not isinstance(property, str):
        return ''
    clean = js_trim(property)
    lower = clean.lower()
    return next((k for k in PROPERTY_KINDS if k.lower() == lower), clean)


def writes_named_property(kind: ChangeKind | None) -> bool:
    """Kinds whose written property comes from the request's `values.property`."""
    return kind == 'set-property' or kind == 'render-settings'


# The Connectors a picture or film can be made through: the ones the Pictures and Film screens offer.
PICTURE_CONNECTORS: Final[tuple[str, ...]] = ('higgsfield', 'runway')


def _is_plain_object(value: object) -> bool:
    """A plain object: a dict as JSON makes it, not a list, a subclass or another kind of value."""
    return type(value) is dict


def _is_text(value: object) -> bool:
    return isinstance(value, str)


def _is_number(value: object) -> bool:
    """A JSON number: an int or a float, never a bool."""
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _own_entries_are_text(value: dict[Any, Any]) -> bool:
    """Every entry of a plain object is text, and every key is text."""
    return all(isinstance(key, str) and isinstance(entry, str) for key, entry in value.items())


_SHAPE_WORDS: Final[dict[str, str]] = {
    'projectId': 'Project',
    'role': 'Role',
    'requestKind': 'kind of request',
    'action': 'action',
    'declaredLevel': 'level',
    'groupName': 'group name',
    'objectIds': 'list of objects',
    'values': 'values',
}


def _shape(name: str, should: str) -> str:
    return f'The Guard could not read this request: its {_SHAPE_WORDS.get(name, name)} {should}. Nothing was made.'


def request_shape_problem(request: object) -> str | None:
    """The shape of a request, checked before anything else reads it.

    `projectId`, `role`, `requestKind` and `action` are text; `declaredLevel` and `groupName` are absent or text;
    `objectIds` is absent or a list of text; `values` is absent or a plain object whose entries are all text; `paid` is
    absent or `{connectorId: text, amountCents: number, label: text}`; `sendsPicture` is absent or `{connectorId: text}`.
    None when the request has that shape, else the plain reason it does not. A number is never a bool.
    """
    if not isinstance(request, dict) or not _is_plain_object(request):
        return 'The Guard could not read this request: it is not a request.'
    for name in ('projectId', 'role', 'requestKind', 'action'):
        if name not in request or not _is_text(request[name]):
            return _shape(name, 'must be text')
    for name in ('declaredLevel', 'groupName'):
        if name in request and not _is_text(request[name]):
            return _shape(name, 'must be text when it is given')
    if 'objectIds' in request:
        listed = request['objectIds']
        if type(listed) is not list:
            return _shape('objectIds', 'must be a list of objects')
        if not all(_is_text(item) for item in listed):
            return _shape('objectIds', 'must name each object as text')
    if 'values' in request:
        values = request['values']
        if not _is_plain_object(values) or not _own_entries_are_text(values):
            return _shape('values', 'must be named values, each as text')
    if 'paid' in request:
        paid = request['paid']
        if not _is_plain_object(paid):
            return _shape('paid step', 'must give a Connector, an amount and a label')
        amount_wrong = 'amountCents' in paid and not _is_number(paid['amountCents'])
        if not _is_text(paid.get('connectorId')) or not _is_text(paid.get('label')) or amount_wrong:
            return _shape('paid step', 'must give a Connector and a label as text, and an amount as a number')
    if 'sendsPicture' in request:
        sends = request['sendsPicture']
        if not _is_plain_object(sends) or not _is_text(sends.get('connectorId')):
            return _shape('picture to send', 'must name its Connector as text')
    return None


def _is_array_index(key: str) -> bool:
    return key.isascii() and key.isdigit() and (key == '0' or key[0] != '0') and int(key) < 2**32 - 1


def _js_key_order(keys: list[str]) -> list[str]:
    """The order JavaScript lists an object's keys in: whole-number keys first, ascending, then the rest as written."""
    numbered = sorted((k for k in keys if _is_array_index(k)), key=int)
    return numbered + [k for k in keys if not _is_array_index(k)]


def ai_side_copy(request: Mapping[str, Any]) -> dict[str, Any]:
    """A fresh copy of a request that has passed `request_shape_problem`, with only the fields the Guard reads.

    The AI side does not say who asked or what the approval card says, so `requestedBy` and `values.title` are left
    out. Every other field the Guard does not read is dropped too, not refused.
    """
    copy: dict[str, Any] = {
        'projectId': request['projectId'],
        'role': request['role'],
        'requestKind': request['requestKind'],
        'action': request['action'],
    }
    if 'declaredLevel' in request:
        copy['declaredLevel'] = request['declaredLevel']
    if 'groupName' in request:
        copy['groupName'] = request['groupName']
    if 'objectIds' in request:
        copy['objectIds'] = list(request['objectIds'])
    if 'values' in request:
        given = request['values']
        values: dict[str, str] = {}
        for key in _js_key_order(list(given)):
            # The TypeScript copies into a plain object, which ignores a text value written to "__proto__".
            if key != 'title' and key != '__proto__':
                values[key] = given[key]
        copy['values'] = values
    if 'paid' in request:
        given_paid = request['paid']
        paid: dict[str, Any] = {'connectorId': given_paid['connectorId']}
        if 'amountCents' in given_paid:
            paid['amountCents'] = given_paid['amountCents']
        paid['label'] = given_paid['label']
        copy['paid'] = paid
    if 'sendsPicture' in request:
        copy['sendsPicture'] = {'connectorId': request['sendsPicture']['connectorId']}
    return copy


def is_known_role(role: object) -> bool:
    """The ten Roles, by the Guard's own list. Own entries only, so "__proto__" or "constructor" is no Role."""
    return isinstance(role, str) and role in ROLE_LABELS


def unknown_role_reason(role: object) -> str:
    if isinstance(role, str) and js_trim(role):
        return f'{role} is not one of the ten Roles. The Guard answers only the Roles on its own list.'
    return 'This request names no Role. The Guard answers only the Roles on its own list.'


def not_picture_connector_reason(connector_name: str) -> str:
    return f'{connector_name} does not make pictures or film. A picture is made only through Higgsfield or Runway.'


def unpriced_command_reason(action: str) -> str:
    return f'{action} has no price in the Hub, so no Quote was made and nothing was spent.'


RENDER_SETTINGS_OBJECTS_REASON: Final = (
    'Render settings belong to the scene, not to objects, so a change to them cannot name objects.'
)


def not_render_setting_reason(property: str) -> str:
    return f'{property} is a property of scene objects, not a render setting.'


_SCENELESS_ACTIONS: Final = frozenset({'files.list', 'spend.summary', 'picture.generate'})


def needs_scene(request: Mapping[str, Any]) -> bool:
    """Every action needs an Attached Scene except listing files, the spend summary and generating a picture."""
    if request.get('requestKind') == 'typed-action':
        action = request.get('action')
        return not (isinstance(action, str) and action in _SCENELESS_ACTIONS)
    return True


class Classification(TypedDict):
    """What the Guard's own tables say a request is. Nothing here is taken from what the request says about itself."""

    level: Level
    # The kind of Change, for a Change-level request. `property.set` is narrowed by `property_kind`.
    kind: ChangeKind | None
    paid: bool
    # The Connector the Guard's tables fix for this step, if any.
    connectorId: str | None
    # The price the Guard's tables give the step. An Extension Command is always quoted at it.
    priceCents: float | None
    # The step always sends a picture out through its Connector, so the NDA rule applies whatever the request says.
    sendsPicture: bool
    extension: dict[str, Any] | None
    command: dict[str, Any] | None


class Classified(TypedDict):
    ok: Literal[True]
    classification: Classification


class NotClassified(TypedDict):
    ok: Literal[False]
    code: Literal['unknown-action', 'unknown-command', 'extension-off']
    reason: str


ClassifyResult = Classified | NotClassified


def _refused(code: Literal['unknown-action', 'unknown-command', 'extension-off'], reason: str) -> NotClassified:
    return {'ok': False, 'code': code, 'reason': reason}


def classify(request: Mapping[str, Any], extensions: Sequence[Mapping[str, Any]]) -> ClassifyResult:
    """Classifies a request from the fixed Typed Action table and the Hub's Extension data.

    A Free Script is always a Change, whatever it declares. An Extension Command takes the level, the kind, whether it
    is paid and its Connector from its entry in the Hub, and only if its Extension is switched on.
    """
    request_kind = request.get('requestKind', ABSENT)
    if request_kind not in ('typed-action', 'extension-command', 'free-script'):
        return _refused('unknown-action', unknown_request_kind_reason(request_kind))
    if request_kind == 'free-script':
        return {'ok': True, 'classification': _classification('change', 'free-script')}
    action = request.get('action', ABSENT)
    if not isinstance(action, str):
        return _refused(
            'unknown-action', 'This request names no action as text. The Guard runs only the actions on its fixed list.'
        )
    if request_kind == 'extension-command':
        dot = action.find('.')
        extension = next((e for e in extensions if e.get('id') == action[:dot]), None) if dot > 0 else None
        command = None
        if extension is not None:
            command = next((c for c in extension['commands'] if c.get('id') == action[dot + 1 :]), None)
        if extension is None or command is None or (command.get('level') == 'change' and not js_truthy(command.get('changeKind'))):
            return _refused('unknown-command', unknown_command_reason(action))
        if not js_truthy(extension.get('enabled')):
            return _refused('extension-off', extension_off_reason(extension.get('name', ABSENT)))
        level = command.get('level')
        change_kind = command.get('changeKind')
        return {
            'ok': True,
            'classification': {
                'level': level,
                'kind': (None if nullish(change_kind) else change_kind) if level == 'change' else None,
                'paid': command.get('paid'),
                'connectorId': command.get('connectorId'),
                'priceCents': command.get('priceCents'),
                'sendsPicture': False,
                'extension': extension,
                'command': command,
            },
        }
    entry = TYPED_ACTIONS.get(action)
    if entry is None:
        return _refused('unknown-action', unknown_action_reason(action))
    return {
        'ok': True,
        'classification': _classification(
            entry['level'], entry.get('kind'), paid=entry.get('paid', False), sends_picture=entry.get('sendsPicture', False)
        ),
    }


def _classification(
    level: Level, kind: ChangeKind | None, *, paid: bool = False, sends_picture: bool = False
) -> Classification:
    return {
        'level': level,
        'kind': kind,
        'paid': paid,
        'connectorId': None,
        'priceCents': None,
        'sendsPicture': sends_picture,
        'extension': None,
        'command': None,
    }


def property_kind(property: object, objects: Sequence[Mapping[str, Any]]) -> ChangeKind | None:
    """The kind of Change `property.set` makes, from the property it writes.

    A property outside the fixed table must be one the scene table knows on every target; otherwise None (refused as
    unknown-property).
    """
    if not isinstance(property, str) or not property:
        return None
    if property in PROPERTY_KINDS:
        return PROPERTY_KINDS[property]
    if len(objects) == 0:
        return None
    return 'set-property' if all(property in o['props'] for o in objects) else None


_MAX_SAFE_INTEGER: Final = 2**53 - 1


def is_valid_amount(amount_cents: object) -> bool:
    """A Quote amount is a positive whole number of cents (5.0 counts, as JSON's 5.0 is JavaScript's 5)."""
    if isinstance(amount_cents, bool) or not isinstance(amount_cents, (int, float)):
        return False
    if isinstance(amount_cents, float) and (not math.isfinite(amount_cents) or not amount_cents.is_integer()):
        return False
    return abs(amount_cents) <= _MAX_SAFE_INTEGER and amount_cents > 0


def touches_shape(kind: ChangeKind) -> bool:
    """Kinds that alter an object's shape, position or existence: refused on the Locked Set."""
    return kind == 'transform' or kind == 'reshape' or kind == 'set-aside'


def locked_set_block(kind: ChangeKind, objects: Sequence[Mapping[str, Any]]) -> list[str]:
    """The targets a Change of this kind may not touch because they are in the Locked Set now."""
    if not touches_shape(kind):
        return []
    return [o['name'] for o in objects if js_truthy(o.get('locked'))]


def writes_locked_property(property: object) -> bool:
    """A write of this property alters what a locked object's fingerprint covers, or sets the object aside."""
    # Anything that is not plain text cannot be shown harmless, so it counts as touching what is locked.
    if not isinstance(property, str):
        return True
    canonical = canonical_property(property)
    return canonical in FINGERPRINT_PROPS or canonical == 'Layer'


def locked_write_block(kind: ChangeKind, items: Sequence[Mapping[str, Any]]) -> list[str]:
    """The backstop, where a write is prepared and again where it is applied.

    The targets that are locked now and that the write would move, reshape or set aside, by its kind or by the property
    each item actually writes.
    """
    names = [
        i['name']
        for i in items
        if js_truthy(i.get('locked')) and (touches_shape(kind) or writes_locked_property(i.get('property', ABSENT)))
    ]
    return list(dict.fromkeys(names))


class StandingScope(TypedDict):
    """What a Standing Approval is matched on."""

    kind: ChangeKind
    requestKind: RequestKind
    action: str
    property: str | None
    objectIds: list[str]


def scope_property(items: Sequence[Mapping[str, Any]]) -> str | None:
    """The property a Change writes, as a Standing Approval records it."""
    if len(items) == 0:
        return None
    first = _member(items[0], 'property')
    return None if nullish(first) else first


def standing_approval_covers(approval: Mapping[str, Any], change: Mapping[str, Any]) -> bool:
    """A later Change rides on a Standing Approval only when its kind, request kind, action and property are all the
    same and every target is in the approved group. Eligibility on live state is checked separately."""
    return (
        approval['kind'] == change['kind']
        and approval['requestKind'] == change['requestKind']
        and approval['action'] == change['action']
        and approval['property'] == change['property']
        and len(change['objectIds']) > 0
        and all(object_id in approval['objectIds'] for object_id in change['objectIds'])
    )


def _join_names(names: Sequence[str]) -> str:
    if len(names) <= 1:
        return ''.join(names)
    return f'{", ".join(names[:-1])} and {names[-1]}'


def put_back_text(change_id: str, reason: str) -> str:
    """The History line for a Change put back before its write."""
    return f'{change_id} was not applied: {js_trim(reason).rstrip(".")}. It waits for a decision again.'


def project_archived_reason(project_name: str) -> str:
    return f'{project_name} is archived. Bring it back before asking for work in it.'


def locked_set_reason(object_names: Sequence[str]) -> str:
    verb = 'are' if len(object_names) > 1 else 'is'
    return (
        f'{_join_names(object_names)} {verb} in the Locked Set. A locked object cannot be reshaped, moved or removed '
        'until a person unlocks it in Rules.'
    )


def nda_reason(project_name: str, connector_name: str) -> str:
    return (
        f'{project_name} is an NDA Project. No picture, drawing or file leaves the studio, so {connector_name} cannot '
        'be used.'
    )


def cap_reason(amount_cents: float, project_name: str, spend_cents: float, cap_cents: float) -> str:
    return (
        f'This step costs {format_usd(amount_cents)}. {project_name} has spent {format_usd(spend_cents)} of its '
        f'{format_usd(cap_cents)} monthly cap, so it would pass the cap.'
    )


def unknown_action_reason(action: str) -> str:
    return f'{action} is not a Typed Action. The Guard runs only the actions on its fixed list.'


def unknown_request_kind_reason(request_kind: object) -> str:
    return (
        f'{js_string(request_kind)} is not a kind of request the Guard knows. It answers Typed Actions, Extension '
        'Commands and Free Scripts only.'
    )


def unknown_command_reason(action: str) -> str:
    return f'{action} is not an Extension Command in the Hub. The Guard runs only the commands an Extension declares.'


def extension_off_reason(extension_name: object) -> str:
    return f'{js_string(extension_name)} is switched off in the Hub.'


def unknown_object_reason(object_ids: Sequence[str], scene_file_name: str) -> str:
    verb = 'are' if len(object_ids) > 1 else 'is'
    return f'{_join_names(object_ids)} {verb} not in the scene table of {scene_file_name}. The Guard acts only on objects it knows.'


def unknown_property_reason(property: object, object_names: Sequence[str]) -> str:
    target = f' on {_join_names(object_names)}' if len(object_names) > 0 else ''
    if js_truthy(property):
        return f'{js_string(property)} is not a property the Guard knows{target}.'
    return f'This request names no property to change{target}.'


INVALID_AMOUNT_REASON: Final = (
    'The amount for this step is not a whole number of cents above zero, so no Quote was made and nothing was spent.'
)


def unknown_connector_reason(connector_id: str | None) -> str:
    if js_truthy(connector_id):
        return (
            f'{js_string(connector_id)} is not a Connector in the Hub. The Guard sends nothing through a Connector it does not '
            'know.'
        )
    return 'This step names no Connector from the Hub. The Guard sends nothing through a Connector it does not know.'


def connector_usable(connector: Mapping[str, Any]) -> bool:
    """A Connector can carry a step only while it is ready or signed in."""
    return connector.get('state') == 'ready' or connector.get('state') == 'signed-in'


def connector_unavailable_reason(connector: Mapping[str, Any]) -> str:
    state = connector.get('state')
    if state == 'signed-out':
        why = 'is not signed in'
    elif state == 'not-connected':
        why = 'is not connected yet'
    elif state == 'waiting-written-answer':
        why = 'is waiting for a written answer and can only be used by hand'
    else:
        why = 'cannot be used right now'
    return f'{js_string(connector.get("name", ABSENT))} {why}. The Guard sends nothing through it until a person sets it up in the Hub.'


def no_scene_reason(project_name: str) -> str:
    return f'{project_name} has no Attached Scene. Attach an open 3ds Max scene in the Max panel first.'


def exceeds_cap(spend_cents: float, amount_cents: float, cap_cents: float) -> bool:
    return spend_cents + amount_cents > cap_cents


def quote_warning(spend_cents: float, amount_cents: float, cap_cents: float) -> bool:
    """A Quote warns when the spend after it reaches 80% of the cap."""
    return (spend_cents + amount_cents) * 100 >= cap_cents * 80


FREE_SCRIPT_NOT_REVERSIBLE: Final = 'A Free Script has no Change Record. Restore the Recovery Point taken before it instead.'


class Eligibility(TypedDict):
    eligible: bool
    reason: str | None


def standing_approval_eligibility(kind: ChangeKind, items: Sequence[Mapping[str, Any]]) -> Eligibility:
    """Whether a Standing Approval may be given for this Change, and why not."""
    if kind == 'free-script':
        return {'eligible': False, 'reason': 'A Free Script is approved one at a time.'}
    if kind == 'set-aside':
        return {'eligible': False, 'reason': 'Removing objects is approved one at a time.'}
    locked = sum(1 for i in items if js_truthy(i.get('locked')))
    if locked > 0:
        return {'eligible': False, 'reason': f'{locked} of these objects are in the Locked Set.'}
    return {'eligible': True, 'reason': None}


def _member(record: object, key: str) -> object:
    """`record?.key`: ABSENT when the record is None or ABSENT or has no such key."""
    if not isinstance(record, Mapping):
        return ABSENT
    return record.get(key, ABSENT)


def _coalesce(value: object, fallback: object) -> object:
    """`value ?? fallback`."""
    return fallback if nullish(value) else value


def property_for(kind: ChangeKind, values: Mapping[str, str] | None) -> str:
    """The scene property a kind of Change writes."""
    given = _member(values, 'property')
    named = given if isinstance(given, str) else ABSENT
    if kind == 'assign-material':
        return 'Material'
    if kind == 'transform':
        return 'Position'
    if kind == 'reshape':
        return 'Shape'
    if kind == 'set-aside':
        return 'Layer'
    if kind == 'relink-paths':
        return 'Path'
    if kind == 'render-settings':
        return str(_coalesce(named, 'Render setting'))
    if kind == 'free-script':
        return 'Unknown until it runs'
    return str(_coalesce(named, 'Value'))


SET_ASIDE_LAYER: Final = 'Sthyra_Set_Aside'


def _count_word(n: int) -> str:
    return '1 object' if n == 1 else f'{n} objects'


def change_title(kind: ChangeKind, object_names: Sequence[str], values: Mapping[str, str] | None) -> Any:
    """A plain title for a new Change. None for a kind off the table, as the TypeScript gives undefined."""
    title = _member(values, 'title')
    if js_truthy(title):
        return title
    n = len(object_names)
    target = object_names[0] if n == 1 else _count_word(n)
    if kind == 'assign-material':
        return f'Assign {js_string(_coalesce(_member(values, "material"), "a material"))} to {_count_word(n)}'
    if kind == 'set-property':
        return f'Change {js_string(_coalesce(_member(values, "property"), "a value"))} on {target}'
    if kind == 'transform':
        return f'Move {target}'
    if kind == 'reshape':
        return f'Reshape {target}'
    if kind == 'set-aside':
        return f'Set {target} aside'
    if kind == 'relink-paths':
        return f'Relink file paths on {target}'
    if kind == 'render-settings':
        return 'Change the render settings'
    if kind == 'free-script':
        return _coalesce(_member(values, 'description'), 'Run a Free Script')
    return None


_ACTIVITY: Final[dict[str, str]] = {
    'awaiting-approval': '{} is waiting for a decision',
    'applying': '{} is being applied',
    'awaiting-verdict': '{} is applied, waiting for Keep or Reverse',
    'kept': '{} was kept',
    'reversed': '{} was reversed',
    'rejected': '{} was rejected',
}


def change_activity_text(change: Mapping[str, Any]) -> str | None:
    """The Project card's line for a Change in its current state. None for a state off the table."""
    state = change.get('state')
    pattern = _ACTIVITY.get(state) if isinstance(state, str) else None
    if pattern is None:
        return None
    return pattern.format(js_string(change.get('title', ABSENT)))


_STEP_FROM_CHANGE: Final[dict[str, str]] = {
    'awaiting-approval': 'waiting',
    'applying': 'running',
    'awaiting-verdict': 'done',
    'kept': 'done',
    'rejected': 'stopped',
    'reversed': 'reversed',
}


def plan_step_status(step: Mapping[str, Any], quote: Mapping[str, Any] | None, change: Mapping[str, Any] | None) -> Any:
    """A linked plan step follows its Quote or Change."""
    if js_truthy(step.get('quoteId')) and quote is not None and js_truthy(quote):
        if quote.get('state') == 'ran':
            return 'done'
        if quote.get('state') == 'declined':
            return 'stopped'
        return 'waiting'
    if js_truthy(step.get('changeId')) and change is not None and js_truthy(change):
        state = change.get('state')
        if isinstance(state, str) and state in _STEP_FROM_CHANGE:
            return _STEP_FROM_CHANGE[state]
    return step.get('status')


def history_matches(entry: Mapping[str, Any], query: Mapping[str, Any] | None) -> bool:
    """History search: text matches the summary, the person, the Role label and the Change id, case-insensitive."""
    if query is None or not js_truthy(query):
        return True
    kinds = query.get('kinds')
    if js_truthy(kinds) and len(kinds) > 0 and entry.get('kind') not in kinds:
        return False
    if js_truthy(query.get('role')) and entry.get('role') != query.get('role'):
        return False
    if js_truthy(query.get('person')) and entry.get('person') != query.get('person'):
        return False
    given = query.get('text')
    text = None if nullish(given) else js_trim(given).lower()
    if text:
        role = entry.get('role')
        parts = [
            entry.get('summary'),
            _coalesce(entry.get('person'), ''),
            ROLE_LABELS.get(role, '') if isinstance(role, str) and js_truthy(role) else '',
            _coalesce(entry.get('changeId'), ''),
        ]
        haystack = ' '.join('' if nullish(p) else js_string(p) for p in parts).lower()
        if text not in haystack:
            return False
    return True


def id_number(id: str) -> str:
    """"chg-0147" → "0147"."""
    return id[id.rfind('-') + 1 :]


def pad_id(prefix: str, n: float) -> str:
    return f'{prefix}-{js_string(n).rjust(4, "0")}'


# What a locked object's fingerprint covers: its shape and position, never its material.
FINGERPRINT_PROPS: Final[tuple[str, ...]] = ('Position', 'Rotation', 'Scale', 'Shape', 'Pivot', 'Vertices')


def _prop_text(props: Mapping[str, Any], name: str) -> str:
    """`${props[name] ?? ''}`."""
    value = props.get(name)
    return '' if nullish(value) else js_string(value)


def fingerprint_of(object: Mapping[str, Any]) -> str:
    props = object['props']
    return '|'.join(f'{p}={_prop_text(props, p)}' for p in FINGERPRINT_PROPS)


def fingerprint_difference(object: Mapping[str, Any]) -> str | None:
    """The first fingerprint property that differs, or None when the object matches its fingerprint."""
    fingerprint = object['fingerprint']
    if fingerprint is None:
        return None
    recorded: dict[str, str | None] = {}
    for part in fingerprint.split('|'):
        # As `Object.fromEntries(part.split('='))`: the text up to the first "=" names it, the text up to the next "="
        # is its value, and anything after a second "=" is not read.
        pieces = part.split('=')
        recorded[pieces[0]] = pieces[1] if len(pieces) > 1 else None
    props = object['props']
    for p in FINGERPRINT_PROPS:
        before = recorded.get(p)
        if ('' if before is None else before) != _prop_text(props, p):
            return p
    return None
