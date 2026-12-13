"""The calls PymxsSceneApi makes against the fake pymxs, and the shapes it answers with. Real Max proves the rest."""

import json
import runpy
import sys
from pathlib import Path

import pytest
from fake_pymxs import FakePymxs, P3, Color, Thing

from sthyra_max import entry
from sthyra_max.entry import MaxSide
from sthyra_max.memory_scene import MemorySceneApi
from sthyra_max.pymxs_scene import PymxsSceneApi
from sthyra_max.scene_api import ActionError, SceneApi
from conftest import small_world


@pytest.fixture
def fake():
    return FakePymxs()


@pytest.fixture
def rt(fake):
    r = fake.runtime
    r.add_node("Wall", layer="Walls", position=P3(10, 0, 5), scale=P3(1, 1, 1))
    r.add_node("Sun", kind="light", cls="Free_Area", layer="LIGHTS")
    r.add_node("Cam", kind="camera", cls="Targetcamera")
    r.objects[0].material = Thing(fake.calls, "VRayMtl", "Brick", {"roughness": 0.5, "bump": 0.3})
    r.objects[1].props.update({"multiplier": 2.0, "on": True})
    return r


@pytest.fixture
def scene(fake, rt):
    return PymxsSceneApi(fake)


def calls(fake, name):
    return [c for c in fake.calls if c[0] == name]


def test_implements_every_scene_api_method(scene):
    assert isinstance(scene, SceneApi)
    expected = {n for n in dir(MemorySceneApi) if not n.startswith("_")} & {n for n in SceneApi.__dict__ if not n.startswith("_")}
    assert all(callable(getattr(scene, n)) for n in expected)


def test_import_is_lazy():
    api = PymxsSceneApi()
    assert api._pymxs is None
    with pytest.raises(ImportError):
        api.rt


def test_lazy_import_uses_pymxs_module(monkeypatch, fake):
    monkeypatch.setitem(sys.modules, "pymxs", fake)
    assert PymxsSceneApi().rt is fake.runtime


def test_summary_and_ids(scene, rt):
    s = scene.summary()
    assert s["fileName"] == "town.max" and s["path"] == "C:/work/town.max" and s["objectCount"] == 3
    assert s["renderer"] == "V_Ray_GPU" and s["maxVersion"] == "25000" and s["gamma"] == "2.2"
    assert scene.selection() == []
    rt.selection = [rt.objects[0]]
    assert scene.selection() == [str(rt.objects[0].handle)]


def test_rows_use_c4_shapes(scene, rt):
    wall = scene.get_objects([str(rt.objects[0].handle)])[0]
    assert wall == {"id": str(rt.objects[0].handle), "name": "Wall", "layer": "Walls", "kind": "geometry", "origin": "modelled",
                    "props": {"Material": "Brick", "Layer": "Walls", "Position": "10, 0, 5", "Rotation": "0, 0, 0",
                              "Scale": "100, 100, 100"}, "parent": None, "modifiers": []}
    sun = scene.get_objects([str(rt.objects[1].handle)])[0]
    assert sun["kind"] == "light" and sun["props"]["multiplier"] == "2" and sun["props"]["on"] == "true"
    with pytest.raises(ActionError) as err:
        scene.get_objects(["nope"])
    assert err.value.code == "unknown-object"


def test_list_objects_pages_and_counts_layers(scene):
    page = scene.list_objects(0, 2, None, None)
    assert page["total"] == 3 and len(page["rows"]) == 2
    assert {l["name"]: l["total"] for l in page["layers"]} == {"0": 1, "Walls": 1, "LIGHTS": 1}
    assert scene.list_objects(0, 10, "wal", None)["total"] == 1
    assert scene.list_objects(0, 10, None, "LIGHTS")["rows"][0]["name"] == "Sun"


def test_material_details(scene, fake, rt):
    rt.objects[0].material.props["diffuse_map"] = Thing(fake.calls, "Bitmap", props={}, filename="C:/tex/brick.png")
    d = scene.material_details("Brick")
    assert d["name"] == "Brick" and d["class"] == "VRayMtl" and d["values"]["roughness"] == "0.5"
    assert d["maps"] == [{"slot": "diffuse_map", "path": "C:/tex/brick.png", "missing": True}]
    with pytest.raises(ActionError):
        scene.material_details("Nothing")


def test_cameras_lights_render_settings(scene):
    assert scene.cameras() == [{"id": "103", "name": "Cam", "type": "Targetcamera"}]
    assert scene.lights()[0]["props"] == {"multiplier": "2", "on": "true"} and scene.lights()[0]["type"] == "Free_Area"
    assert scene.render_settings() == {"renderer": "V_Ray_GPU", "values": {"max_depth": "5", "gi_on": "true"}}


def test_dependencies(scene, fake, rt):
    rt.ATSOps.files["C:/tex/brick.png"] = [rt.objects[0]]
    assert scene.dependencies() == [{"path": "C:/tex/brick.png", "kind": "bitmap", "missing": True, "usedBy": ["101"]}]
    assert fake.names().count("ATSOps.Refresh") == 1


def test_viewport_grab(scene, fake, tmp_path):
    out = scene.viewport_grab(str(tmp_path / "v.png"))
    assert out == {"file": str(tmp_path / "v.png"), "width": 640, "height": 360}
    assert [c[0] for c in fake.calls if c[0] in ("save", "close")] == ["save", "close"]


def test_region_render(scene, fake, rt, tmp_path):
    out = scene.region_render(str(tmp_path / "r.png"), "Cam", [0.25, 0.5, 0.75, 1.0], 30)
    assert set(out) == {"file", "seconds", "timedOut"} and out["timedOut"] is False
    kw = calls(fake, "render")[0][2]
    assert kw["camera"] is rt.objects[2] and kw["region"] == [480, 540, 1440, 1080] and kw["vfb"] is False
    with pytest.raises(ActionError) as err:
        scene.region_render("x.png", "Missing", None, 5)
    assert err.value.code == "unknown-object"


def test_fingerprints_change_with_the_object(scene, rt):
    a = scene.fingerprints(None)
    assert set(a) == {"fingerprints", "objectCount", "materialAssignments"} and a["objectCount"] == 3
    assert a["materialAssignments"]["101"] == "Brick" and a["materialAssignments"]["102"] == "None"
    before = a["fingerprints"]["101"]
    assert len(before) == 64 and scene.fingerprints(["101"])["fingerprints"] == {"101": before}
    rt.objects[0].position = P3(11, 0, 5)
    assert scene.fingerprints(["101"])["fingerprints"]["101"] != before


def test_dirty(scene, rt):
    assert scene.dirty() is False
    rt.save_required = True
    assert scene.dirty() is True


def test_undo_group_commit_and_cancel(scene, fake):
    with scene.undo_group("Sthyra: move") as group:
        scene.set_transform(["101"], [1, 2, 3], None, None)
    assert group.writes == 1
    assert calls(fake, "pymxs.undo")[0] == ("pymxs.undo", True, "Sthyra: move")
    assert calls(fake, "execute") == []
    with pytest.raises(RuntimeError):
        with scene.undo_group("Sthyra: fails"):
            scene.set_transform(["101"], [4, 5, 6], None, None)
            raise RuntimeError("halfway")
    assert calls(fake, "execute") == [("execute", ("max undo",))]
    assert scene.undo_last() == "Sthyra: move"
    assert len(calls(fake, "execute")) == 2 and scene.undo_last() is None


def test_empty_group_cancel_does_not_undo(scene, fake):
    with pytest.raises(ValueError):
        with scene.undo_group("Sthyra: nothing"):
            raise ValueError("before any write")
    assert calls(fake, "execute") == []


def test_create_material_light_camera_object_layer(scene, fake, rt):
    assert scene.create_material("Oak", "VRayMtl", {"roughness": "0.2"}) == "Oak"
    assert calls(fake, "setProperty")[0] == ("setProperty", ("Oak", "roughness", 0.2))
    assert [m.name for m in rt.currentMaterialLibrary] == ["Oak"]
    with pytest.raises(ActionError):
        scene.create_material("Oak", "VRayMtl", {})
    with pytest.raises(ActionError):
        scene.create_material("Odd", "Unknown Class", {})
    lid = scene.create_light("Key", "Free Area", [1, 2, 3], {"multiplier": "3"})
    assert rt.maxOps.getNodeByHandle(int(lid)).props["multiplier"] == 3.0
    cid = scene.create_camera("Shot", "Target", [0, 0, 5], {})
    assert calls(fake, "Targetcamera")[0][1]["pos"] == P3(0, 0, 5)
    oid = scene.create_object("Crate", "Box", [0, 0, 0], [2, 3, 4], "Props")
    assert calls(fake, "Box")[0][1]["width"] == 2 and rt.maxOps.getNodeByHandle(int(oid)).layer.name == "Props"
    assert rt.getUserProp(rt.maxOps.getNodeByHandle(int(cid)), "sthyra_origin") == "added"
    assert scene.create_layer("Trees") == "Trees"
    with pytest.raises(ActionError):
        scene.create_layer("Trees")
    with pytest.raises(ActionError):
        scene.create_object("Bad", "Teapot", [0, 0, 0], [1, 1, 1], None)


def test_merge_asset(scene, fake, rt, tmp_path):
    asset = tmp_path / "chair.max"
    asset.write_bytes(b"x")
    rt.selection = [rt.objects[0]]
    rt.merge_result = [rt.add_node("Chair", layer="0")]
    rt.objects.pop()
    assert scene.merge_asset(str(asset), "Props") == [str(rt.merge_result[0].handle)]
    assert calls(fake, "mergeMaxFile")[0][1] == (str(asset), "#select", "#autoRenameDups", "#renameMtlDups")
    assert rt.merge_result[0].layer.name == "Props" and rt.selection == [rt.objects[0]]
    with pytest.raises(ActionError):
        scene.merge_asset(str(tmp_path / "gone.max"), "Props")


def test_save_as_copy_and_open(scene, fake, tmp_path):
    assert scene.save_as(str(tmp_path / "a.max")) == str(tmp_path / "a.max")
    assert calls(fake, "saveMaxFile")[0][2] == {"clearNeedSaveFlag": True, "useNewFile": True}
    out = scene.save_copy(str(tmp_path / "copy.max"))
    assert out["file"] == str(tmp_path / "copy.max") and out["bytes"] == 2048 and "seconds" in out
    assert calls(fake, "saveMaxFile")[1][2] == {"clearNeedSaveFlag": False, "useNewFile": False}
    assert scene.open(str(tmp_path / "a.max")) == "a.max"
    assert calls(fake, "loadMaxFile")[0][2] == {"quiet": True}
    with pytest.raises(ActionError):
        scene.open(str(tmp_path / "none.max"))


def test_assign_material(scene, fake, rt):
    rt.create = scene.create_material("Oak", "VRayMtl", {})
    assert scene.assign_material(["101", "102"][:1], "Oak") == {"101": "Brick"}
    assert rt.objects[0].material.name == "Oak"
    assert scene.assign_material(["101"], "None") == {"101": "Oak"} and rt.objects[0].material is None
    with pytest.raises(ActionError):
        scene.assign_material(["102"], "Oak")  # a light
    with pytest.raises(ActionError):
        scene.assign_material(["101"], "Nope")


def test_set_property_and_layer(scene, fake, rt):
    assert scene.set_property(["102"], "multiplier", "4") == {"102": "2"}
    assert rt.objects[1].props["multiplier"] == 4.0
    assert scene.set_property(["101"], "bump", "0.6") == {"101": "0.3"}
    assert calls(fake, "setProperty")[-1] == ("setProperty", ("Brick", "bump", 0.6))
    with pytest.raises(ActionError):
        scene.set_property(["101"], "nonsense", "1")
    assert scene.set_property(["101"], "Layer", "Roof") == {"101": "Walls"}
    assert rt.objects[0].layer.name == "Roof"


def test_set_aside_layer_is_hidden_and_frozen(scene, rt):
    assert scene.set_layer(["101"], "Sthyra_Set_Aside") == {"101": "Walls"}
    layer = rt.LayerManager.getLayerFromName("Sthyra_Set_Aside")
    assert layer.isHidden and layer.isFrozen


def test_set_transform(scene, fake, rt):
    before = scene.set_transform(["101"], [1, 2, 3], [0, 0, 90], [200, 200, 200])
    assert before == {"101": {"Position": "10, 0, 5", "Rotation": "0, 0, 0", "Scale": "100, 100, 100"}}
    node = rt.objects[0]
    assert node.position == P3(1, 2, 3) and node.rotation == P3(0, 0, 90) and node.scale == P3(2, 2, 2)
    assert scene.set_transform(["101"], None, None, None)["101"]["Position"] == "1, 2, 3"


def test_modifiers(scene, fake, rt):
    assert scene.add_modifier(["101"], "Bevel", {"amount": "2"}) == {"101": "Bevel"}
    assert scene.add_modifier(["101"], "Bevel", {}) == {"101": "Bevel 2"}
    assert [m.name for m in rt.objects[0].modifiers] == ["Bevel", "Bevel 2"]
    assert rt.objects[0].modifiers[0].props["amount"] == 2.0
    scene.remove_modifier("101", "Bevel")
    assert [m.name for m in rt.objects[0].modifiers] == ["Bevel 2"]
    with pytest.raises(ActionError):
        scene.remove_modifier("101", "Bevel")
    with pytest.raises(ActionError):
        scene.add_modifier(["101"], "Not A Modifier", {})


def test_relink(scene, fake, rt):
    rt.ATSOps.files["C:/old/a.png"] = [rt.objects[0], rt.objects[1]]
    assert scene.relink([{"from": "C:/old/a.png", "to": "D:/new/a.png"}]) == [{"from": "C:/old/a.png", "to": "D:/new/a.png", "count": 2}]
    names = [c for c in fake.calls if c[0].startswith("ATSOps.") and c[0] not in ("ATSOps.GetFiles", "ATSOps.Refresh")]
    assert names == [("ATSOps.ClearSelection",), ("ATSOps.SelectFiles", "C:/old/a.png"), ("ATSOps.SetPathOnSelection", "D:/new")]
    with pytest.raises(ActionError):
        scene.relink([{"from": "C:/other.png", "to": "D:/other.png"}])
    with pytest.raises(ActionError):
        scene.relink([{"from": "C:/old/a.png", "to": "D:/new/b.png"}])


def test_set_render_setting(scene, rt):
    assert scene.set_render_setting("max_depth", "8") == "5"
    assert rt.renderers.current.props["max_depth"] == 8
    with pytest.raises(ActionError):
        scene.set_render_setting("nonsense", "1")


def test_material_file_round_trip(scene, fake, rt, tmp_path):
    dest = str(tmp_path / "lib" / "brick.mat")
    assert scene.save_material_to_file("Brick", dest) == dest
    assert calls(fake, "saveTempMaterialLibrary")[0][1] == (["Brick"], dest)
    assert scene.load_material_from_file(dest) == "Brick"
    assert [m.name for m in rt.currentMaterialLibrary] == ["Brick"]
    with pytest.raises(ActionError):
        scene.save_material_to_file("Nothing", dest)
    with pytest.raises(ActionError):
        scene.load_material_from_file(str(tmp_path / "gone.mat"))


def test_events(scene, fake):
    from sthyra_max import pymxs_scene
    seen = []
    off = scene.on("selection-changed", seen.append)
    script = calls(fake, "callbacks.addScript")[0]
    assert script[1][0] == "#selectionSetChanged" and "sthyra_max.pymxs_scene" in script[1][1]
    scene.on("selection-changed", lambda d: None)
    assert len(calls(fake, "callbacks.addScript")) == 1
    pymxs_scene.fire("selection-changed", {"ids": ["1"]})
    assert seen == [{"ids": ["1"]}]
    off()
    pymxs_scene.fire("selection-changed", {"ids": ["2"]})
    assert seen == [{"ids": ["1"]}]
    with pytest.raises(ValueError):
        scene.on("nonsense", seen.append)


def test_typed_actions_run_through_the_entry_points(scene, fake, rt):
    side = MaxSide(scene)
    reply = json.loads(side.run_action(json.dumps({"v": 1, "action": "object.transform", "undoLabel": "Move wall",
                                                     "values": {"ids": ["101"], "position": [1, 1, 1]}})))
    assert reply["ok"] and reply["undo"] == "committed"
    assert calls(fake, "pymxs.undo")[0] == ("pymxs.undo", True, "Move wall")
    assert json.loads(side.run_action(json.dumps({"v": 1, "action": "scene.summary", "values": {}})))["value"]["objectCount"] == 3


def test_failed_action_is_cancelled(scene, fake):
    side = MaxSide(scene)
    reply = json.loads(side.run_action(json.dumps({"v": 1, "action": "material.assign", "undoLabel": "x",
                                                     "values": {"ids": ["101", "102"], "material": "Brick"}})))
    assert not reply["ok"] and reply["undo"] == "cancelled"


def test_select_sets_exactly_these_objects_and_an_empty_list_clears(scene, fake, rt):
    wall, sun = rt.objects[0], rt.objects[1]
    scene.select([str(sun.handle), str(wall.handle)])
    assert rt.selection == [sun, wall] and calls(fake, "select")[-1] == ("select", (["Sun", "Wall"],))
    assert scene.selection() == [str(sun.handle), str(wall.handle)]
    scene.select([])
    assert rt.selection == [] and calls(fake, "clearSelection")
    with pytest.raises(ActionError) as caught:
        scene.select(["99999"])
    assert caught.value.code == "unknown-object" and rt.selection == []


def test_an_extension_acting_on_the_selection_puts_the_artists_back(scene, rt):
    from sthyra_max.extension_host import ExtensionContext

    wall, sun = rt.objects[0], rt.objects[1]
    rt.selection = [sun]
    ctx = ExtensionContext(scene, "sample.command", "change")
    with ctx.selected([str(wall.handle)]) as chosen:
        assert chosen == [str(wall.handle)] and rt.selection == [wall]
    assert rt.selection == [sun]


def test_startup_binds_the_scene(monkeypatch, fake):
    from sthyra_max import extension_host

    monkeypatch.setitem(sys.modules, "pymxs", fake)
    monkeypatch.setattr(entry, "_bound", None)
    monkeypatch.setattr(extension_host, "_folders", None)
    path = Path(__file__).resolve().parents[1] / "startup" / "sthyra_startup.py"
    namespace = runpy.run_path(str(path), run_name="sthyra_startup")
    assert str(Path(path).parents[1]) in sys.path and namespace["PACKAGE_FOLDER"] == str(Path(path).parents[1])
    assert extension_host.folders_for(entry._bound.scene) == [Path(path).parents[2] / "extensions"]
    assert isinstance(entry._bound.scene, PymxsSceneApi) and entry._bound.free_scripts == {}
    assert json.loads(entry.run_action(json.dumps({"v": 1, "action": "selection.read", "values": {}})))["ok"]
