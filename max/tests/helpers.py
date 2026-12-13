import json

from sthyra_max.entry import MaxSide


def act(scene, action, values=None, label="Test step", scripts=None):
    reply = json.loads(MaxSide(scene, scripts).run_action(json.dumps({"v": 1, "action": action, "values": values or {}, "undoLabel": label})))
    return reply


def ok(scene, action, values=None, label="Test step"):
    reply = act(scene, action, values, label)
    assert reply["ok"], reply
    return reply["value"]


def refused(scene, action, values=None, code="bad-values"):
    reply = act(scene, action, values)
    assert not reply["ok"], reply
    assert reply["error"]["code"] == code, reply
    return reply
