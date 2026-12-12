import json

from sthyra_max.entry import MaxSide, bind, run_action, run_free_script
from sthyra_max.memory_scene import MemorySceneApi
from helpers import act, ok, refused
from conftest import small_world


def raw(scene, request, free=None):
    return json.loads(MaxSide(scene, free).run_action(request if isinstance(request, str) else json.dumps(request)))


def test_reply_shape(scene):
    r = act(scene, "scene.dirty")
    assert r == {"v": 1, "ok": True, "value": {"dirty": False}, "error": None, "undo": "none"}


def test_malformed_requests_refused(scene):
    for text in ["", "not json", "[]", '{"v": 2, "action": "scene.summary"}', '{"v": true, "action": "scene.summary"}',
                 '{"v": 1}', '{"v": 1, "action": 7}', '{"v": 1, "action": "scene.summary", "values": []}',
                 '{"v": 1, "action": "scene.summary", "values": {"x": NaN}}', '{"v": 1, "action": "scene.summary", "undoLabel": 3}']:
        r = raw(scene, text)
        assert r["ok"] is False and r["error"]["code"] == "bad-values" and r["undo"] == "none", text


def test_unknown_action_and_run_action_never_runs_code(scene):
    refused(scene, "free-script", {"code": "x"}, code="unknown-action")
    refused(scene, "script.run", {"code": "print(1)"}, code="unknown-action")


def test_null_values_allowed(scene):
    assert raw(scene, {"v": 1, "action": "scene.summary", "values": None, "undoLabel": None})["ok"]


def test_default_undo_label_and_commit(scene):
    r = act(scene, "layer.create", {"name": "X"}, label=None)
    assert r["undo"] == "committed"
    assert scene.undo_last() == "Sthyra: layer.create"


def test_undo_cancel_after_failure_leaves_fingerprints_identical(scene):
    before = ok(scene, "scene.fingerprints")
    scene.arm_failure(1)
    r = act(scene, "material.assign", {"ids": ["a1", "a2", "a3"], "material": "Glass"})
    assert r["ok"] is False and r["error"]["code"] == "failed" and r["undo"] == "cancelled"
    assert ok(scene, "scene.fingerprints") == before
    assert scene.dirty() is False


def test_failure_at_start_and_late(scene):
    before = ok(scene, "scene.fingerprints")
    for n in (0, 2):
        scene.arm_failure(n)
        r = act(scene, "object.transform", {"ids": ["a1", "a2"], "position": [5, 5, 5]})
        assert r["undo"] == "cancelled" and r["error"]["code"] == "failed"
        assert ok(scene, "scene.fingerprints") == before
        scene.disarm_failure()
    assert act(scene, "object.transform", {"ids": ["a1"], "position": [5, 5, 5]})["undo"] == "committed"


def test_failure_halfway_through_creation_restores_counter(scene):
    before = scene.to_dict()
    scene.arm_failure(2)
    r = act(scene, "object.create", {"name": "N", "shape": "Box", "position": [0, 0, 0], "layer": "Fresh"})
    assert r["undo"] == "cancelled"
    assert scene.to_dict() == before


def test_refused_values_cancel_the_group_cleanly(scene):
    before = scene.to_dict()
    r = act(scene, "material.assign", {"ids": ["a1", "zzz"], "material": "Glass"})
    assert r["error"]["code"] == "unknown-object" and r["undo"] == "cancelled"
    assert scene.to_dict() == before


def test_nested_group_joins_outer(scene):
    with scene.undo_group("outer") as g:
        scene.create_layer("A")
        with scene.undo_group("inner"):
            scene.create_layer("B")
    assert g.writes == 2 and scene.undo_last() == "outer"
    assert "A" not in scene.to_dict()["layers"] and "B" not in str(scene.to_dict()["layers"])


def test_events(scene, tmp_path):
    seen = []
    off = [scene.on(k, lambda d, k=k: seen.append((k, d))) for k in ("selection-changed", "file-opened", "file-saved", "scene-reset")]
    scene.select(["a2", "ghost"])
    ok(scene, "scene.save-as-version", {"path": str(tmp_path / "v.max")})
    ok(scene, "scene.open", {"path": str(tmp_path / "v.max")})
    scene.reset()
    assert [k for k, _ in seen] == ["selection-changed", "file-saved", "file-opened", "scene-reset"]
    assert seen[0][1] == {"ids": ["a2"]} and seen[1][1]["fileName"] == "v.max"
    for f in off:
        f()
    scene.select(["a1"])
    assert len(seen) == 4


def test_a_listener_that_fails_does_not_stop_the_scene(scene):
    scene.on("selection-changed", lambda d: 1 / 0)
    scene.select(["a1"])
    assert scene.selection() == ["a1"]


SCRIPT = "for o in $Wall* do o.bump = 0.9"
TABLE = {SCRIPT: [{"objectId": "a1", "property": "Bump amount", "after": "0.9"}, {"objectId": "a2", "property": "Bump amount", "after": 0.9}]}


def free(scene, code, language="maxscript", label="Free Script: bump", table=TABLE):
    return json.loads(MaxSide(scene, table).run_free_script(json.dumps({"v": 1, "language": language, "code": code, "undoLabel": label})))


def test_free_script_known_text_applies_in_one_group(scene):
    r = free(scene, SCRIPT)
    assert r["ok"] and r["undo"] == "committed"
    assert [x["props"]["Bump amount"] for x in ok(scene, "object.details", {"ids": ["a1", "a2"]})["rows"]] == ["0.9", "0.9"]
    assert scene.undo_last() == "Free Script: bump"
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["props"]["Bump amount"] == "0.3"


def test_free_script_unknown_text_runs_with_no_effect(scene):
    before = scene.to_dict()
    r = free(scene, "print('hello')", language="python")
    assert r["ok"] is True and r["undo"] == "none" and scene.to_dict() == before


def test_free_script_failure_and_bad_requests(scene):
    before = ok(scene, "scene.fingerprints")
    bad = {SCRIPT: [{"objectId": "a1", "property": "Position", "after": "9, 9, 9"}, {"objectId": "ghost", "property": "x", "after": "1"}]}
    r = free(scene, SCRIPT, table=bad)
    assert r["ok"] is False and r["undo"] == "cancelled" and r["error"]["code"] == "unknown-object"
    assert ok(scene, "scene.fingerprints") == before
    scene.arm_failure(1)
    assert free(scene, SCRIPT)["error"]["code"] == "failed"
    assert ok(scene, "scene.fingerprints") == before
    for req in ({"v": 1, "language": "ruby", "code": "x", "undoLabel": "l"}, {"v": 1, "language": "python", "code": "x", "undoLabel": ""},
                {"v": 1, "language": "python", "undoLabel": "l"}, {"v": 3}):
        r = json.loads(MaxSide(scene).run_free_script(json.dumps(req)))
        assert r["ok"] is False and r["error"]["code"] == "bad-values"


def test_module_entry_points_need_binding():
    import sthyra_max.entry as e
    e._bound = None
    try:
        run_action("{}")
        assert False
    except RuntimeError:
        pass
    bind(MemorySceneApi(small_world()), TABLE)
    assert json.loads(run_action(json.dumps({"v": 1, "action": "scene.dirty", "values": {}})))["ok"]
    assert json.loads(run_free_script(json.dumps({"v": 1, "language": "maxscript", "code": SCRIPT, "undoLabel": "x"})))["undo"] == "committed"
    e._bound = None


def test_scene_file_round_trip(scene, tmp_path):
    ok(scene, "object.reshape", {"ids": ["a1"], "modifier": {"class": "Taper", "values": {"Amount": 0.2}}})
    ok(scene, "object.set-aside", {"ids": ["a2"]})
    scene.select(["a3"])
    path = tmp_path / "scene.json"
    scene.save_as(str(path))
    again = MemorySceneApi.from_file(path)
    expected, got = scene.to_dict(drop_unused_materials=True), again.to_dict()
    assert expected == got
    assert again.fingerprints(None) == scene.fingerprints(None)
    assert json.loads(path.read_text())["v"] == 1


def test_scene_file_rejects_nan(tmp_path):
    p = tmp_path / "bad.json"
    p.write_text('{"file": {"gamma": NaN}}')
    try:
        MemorySceneApi.from_file(p)
        assert False
    except ValueError:
        pass


def test_4812_objects_paged_in_10_calls():
    world = {"file": {"fileName": "Big.max", "path": "C:/Big.max"}, "layers": [{"name": "A"}, {"name": "B"}],
             "objects": [{"id": f"o{i}", "name": f"Obj_{i:04d}", "layer": "AB"[i % 2]} for i in range(4812)]}
    scene = MemorySceneApi(world)
    seen, calls, offset = [], 0, 0
    while True:
        page = ok(scene, "objects.list", {"offset": offset, "limit": 500})
        calls += 1
        seen += [r["id"] for r in page["rows"]]
        offset += 500
        if offset >= page["total"]:
            break
    assert calls == 10 and len(seen) == len(set(seen)) == 4812 and page["total"] == 4812
    assert sum(l["total"] for l in page["layers"]) == 4812
    assert ok(scene, "scene.fingerprints")["objectCount"] == 4812
