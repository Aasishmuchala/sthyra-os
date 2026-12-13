import json
import struct
from pathlib import Path

import pytest

from sthyra_max import registry
from sthyra_max.entry import MaxSide
from sthyra_max.memory_scene import MemorySceneApi, SET_ASIDE_LAYER, fmt_num
from helpers import act, ok, refused
from conftest import small_world


def png_size(path):
    data = Path(path).read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    return struct.unpack(">II", data[16:24])


def test_at_least_35_actions_registered():
    registry.discover()
    assert len(registry.ACTIONS) >= 35
    assert registry.ACTIONS["scene.fingerprints"].internal
    assert not registry.ACTIONS["property.set"].internal


def test_every_c4_name_is_registered():
    registry.discover()
    names = """scene.summary objects.list selection.read object.details material.details cameras.list lights.list
    render-settings.read scene.dependencies viewport.grab region.render material.create light.create camera.create
    object.create asset.merge layer.create scene.save-as-version material.assign property.set object.transform
    object.reshape object.set-aside render-settings.change paths.relink object.return object.remove-modifier
    scene.fingerprints scene.dirty scene.save-copy scene.open material.save-to-file material.load-from-file
    undo.last max.info""".split()
    assert [n for n in names if n not in registry.ACTIONS] == []


def test_number_formatting():
    assert [fmt_num(v) for v in (100.0, 0.3, -0.0, 1e-7, 12.50, 3)] == ["100", "0.3", "0", "0.0000001", "12.5", "3"]


# ---- Look ----

def test_scene_summary(scene):
    assert ok(scene, "scene.summary") == {"fileName": "Test.max", "path": "C:/Projects/Test.max", "objectCount": 5,
                                           "renderer": "V-Ray 7", "maxVersion": "2026", "units": "Centimeters", "gamma": 2.2}


def test_objects_list_filters_and_layers(scene):
    page = ok(scene, "objects.list", {"offset": 0, "limit": 2})
    assert page["total"] == 5 and len(page["rows"]) == 2
    assert page["layers"] == [{"name": "0", "total": 1}, {"name": "ARCH", "total": 3}, {"name": "LIGHTS", "total": 1}]
    assert ok(scene, "objects.list", {"search": "wall"})["total"] == 2
    assert ok(scene, "objects.list", {"layer": "ARCH", "offset": 2, "limit": 5})["rows"][0]["id"] == "a3"
    row = page["rows"][0]
    assert set(row) == {"id", "name", "layer", "kind", "origin", "props", "parent", "modifiers"}
    assert row["props"]["Layer"] == "ARCH" and row["props"]["Scale"] == "100, 100, 100"


def test_objects_list_limit_refused(scene):
    refused(scene, "objects.list", {"limit": 501})
    refused(scene, "objects.list", {"limit": 0})
    refused(scene, "objects.list", {"offset": -1})
    refused(scene, "objects.list", {"limit": True})


def test_selection_and_details(scene):
    assert ok(scene, "selection.read") == {"ids": ["a1"]}
    rows = ok(scene, "object.details", {"ids": ["a3", "a1", "a3"]})["rows"]
    assert [r["id"] for r in rows] == ["a3", "a1"] and rows[0]["parent"] == "a1"
    refused(scene, "object.details", {"ids": ["nope"]}, code="unknown-object")
    refused(scene, "object.details", {"ids": []})
    refused(scene, "object.details", {})


def test_material_details(scene):
    d = ok(scene, "material.details", {"name": "Concrete"})
    assert d["class"] == "Physical Material" and d["values"] == {"Roughness": "0.6"}
    assert d["maps"] == [{"slot": "Diffuse", "path": "C:/tex/concrete.png", "missing": False},
                         {"slot": "Bump", "path": "C:/tex/concrete_bump.png", "missing": True}]
    refused(scene, "material.details", {"name": "Nope"}, code="unknown-object")


def test_cameras_lights_render_settings_dependencies(scene):
    assert ok(scene, "cameras.list") == {"cameras": [{"id": "c1", "name": "Cam_01", "type": "Target"}]}
    light = ok(scene, "lights.list")["lights"][0]
    assert light["id"] == "l1" and light["on"] is True and light["props"]["Intensity"] == "30" and "Layer" not in light["props"]
    assert ok(scene, "render-settings.read") == {"renderer": "V-Ray 7", "values": {"Noise limit": "0.01", "Resolution": "1920x1080"}}
    files = ok(scene, "scene.dependencies")["files"]
    assert files[1] == {"path": "C:/tex/concrete_bump.png", "kind": "texture", "missing": True, "usedBy": ["a1", "a2"]}


def test_viewport_grab_and_region_render(scene, tmp_path):
    out = ok(scene, "viewport.grab", {"dest": str(tmp_path / "v" / "grab.png")})
    assert (out["width"], out["height"]) == png_size(out["file"]) == (320, 180)
    r = ok(scene, "region.render", {"dest": str(tmp_path / "r.png"), "region": [0.25, 0, 0.75, 0.5], "timeLimitS": 30, "camera": "Cam_01"})
    assert png_size(r["file"]) == (160, 90) and r["timedOut"] is False and r["seconds"] >= 0
    assert png_size(ok(scene, "region.render", {"dest": str(tmp_path / "f.png"), "timeLimitS": 5})["file"]) == (320, 180)
    refused(scene, "region.render", {"dest": str(tmp_path / "x.png"), "timeLimitS": 0})
    refused(scene, "region.render", {"dest": str(tmp_path / "x.png"), "timeLimitS": 5, "region": [0.5, 0, 0.4, 1]})
    refused(scene, "region.render", {"dest": str(tmp_path / "x.png"), "timeLimitS": 5, "region": [0, 0, 2, 1]})
    refused(scene, "region.render", {"dest": str(tmp_path / "x.png"), "timeLimitS": 5, "camera": "Ghost"}, code="unknown-object")


# ---- Add ----

def test_add_actions(scene, tmp_path):
    assert ok(scene, "material.create", {"name": "Brick", "values": {"Roughness": 0.8}}) == {"name": "Brick"}
    assert ok(scene, "material.details", {"name": "Brick"})["values"] == {"Roughness": "0.8"}
    refused(scene, "material.create", {"name": "Brick"})
    lid = ok(scene, "light.create", {"name": "Sun_01", "type": "Sun", "position": [1, 2, 3]})["id"]
    cid = ok(scene, "camera.create", {"name": "Cam_02", "type": "Physical", "position": [0, 0, 150]})["id"]
    oid = ok(scene, "object.create", {"name": "Plinth", "shape": "Box", "position": [0, 0, 5], "size": [10, 10, 10], "layer": "Added"})["id"]
    rows = {r["id"]: r for r in ok(scene, "object.details", {"ids": [lid, cid, oid]})["rows"]}
    assert rows[lid]["kind"] == "light" and rows[lid]["props"]["Position"] == "1, 2, 3"
    assert rows[cid]["kind"] == "camera" and rows[oid]["layer"] == "Added" and rows[oid]["origin"] == "added"
    assert ok(scene, "scene.summary")["objectCount"] == 8
    refused(scene, "light.create", {"name": "x", "type": "Lava", "position": [0, 0, 0]})
    refused(scene, "object.create", {"name": "x", "shape": "Teapot", "position": [0, 0, 0]})
    refused(scene, "object.create", {"name": "x", "shape": "Box", "position": [0, 0]})
    refused(scene, "object.create", {"name": "x", "shape": "Box", "position": [0, 0, float("nan")]})
    refused(scene, "object.create", {"name": "x", "shape": "Box", "position": [0, 0, True]})


def test_layer_and_merge(scene, tmp_path):
    assert ok(scene, "layer.create", {"name": "Sthyra_Props"}) == {"name": "Sthyra_Props"}
    refused(scene, "layer.create", {"name": "ARCH"})
    asset = tmp_path / "chair.json"
    asset.write_text(json.dumps({"objects": [{"name": "Chair_Seat", "vertices": 100, "faces": 80}, {"name": "Chair_Leg"}]}))
    ids = ok(scene, "asset.merge", {"path": str(asset), "layer": "Sthyra_Props"})["ids"]
    assert len(ids) == 2
    assert [r["layer"] for r in ok(scene, "object.details", {"ids": ids})["rows"]] == ["Sthyra_Props"] * 2
    other = tmp_path / "plain.fbx"
    other.write_bytes(b"\x00\x01")
    assert len(ok(scene, "asset.merge", {"path": str(other), "layer": "New_Layer"})["ids"]) == 1
    refused(scene, "asset.merge", {"path": str(tmp_path / "missing.json"), "layer": "x"})


def test_save_as_version(scene, tmp_path):
    ok(scene, "light.create", {"name": "L", "type": "Omni", "position": [0, 0, 0]})
    assert ok(scene, "scene.dirty") == {"dirty": True}
    target = tmp_path / "Test_v2.max"
    assert ok(scene, "scene.save-as-version", {"path": str(target)}) == {"file": str(target)}
    assert ok(scene, "scene.dirty") == {"dirty": False}
    assert ok(scene, "scene.summary")["fileName"] == "Test_v2.max"
    assert json.loads(target.read_text())["file"]["fileName"] == "Test_v2.max"


# ---- Change ----

def test_material_assign_and_before(scene):
    r = act(scene, "material.assign", {"ids": ["a1", "a3"], "material": "Glass"})
    assert r["ok"] and r["undo"] == "committed" and r["value"] == {"before": {"a1": "Concrete", "a3": "Glass"}}
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["props"]["Material"] == "Glass"
    refused(scene, "material.assign", {"ids": ["a1"], "material": "Ghost"})
    refused(scene, "material.assign", {"ids": ["l1"], "material": "Glass"})
    refused(scene, "material.assign", {"ids": ["zzz"], "material": "Glass"}, code="unknown-object")


def test_property_set_only_listed_present_properties(scene):
    assert ok(scene, "property.set", {"ids": ["a1", "a2"], "property": "Bump amount", "value": 0.5}) == {"before": {"a1": "0.3", "a2": "0.3"}}
    assert ok(scene, "object.details", {"ids": ["a2"]})["rows"][0]["props"]["Bump amount"] == "0.5"
    refused(scene, "property.set", {"ids": ["a1"], "property": "Glow", "value": 1})
    refused(scene, "property.set", {"ids": ["a1"], "property": "Position", "value": "1, 1, 1"})
    refused(scene, "property.set", {"ids": ["a1"], "property": "Bump amount"})
    refused(scene, "property.set", {"ids": ["a1"], "property": "Bump amount", "value": [1]})
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["props"]["Bump amount"] == "0.5"


def test_transform_before_and_fingerprint(scene):
    fp = ok(scene, "scene.fingerprints", {"ids": ["a1"]})["fingerprints"]["a1"]
    b = ok(scene, "object.transform", {"ids": ["a1"], "position": [10, 0.5, 0], "scale": [200, 200, 200]})
    assert b == {"before": {"a1": {"Position": "0, 0, 0", "Rotation": "0, 0, 0", "Scale": "100, 100, 100"}}}
    row = ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["props"]
    assert row["Position"] == "10, 0.5, 0" and row["Scale"] == "200, 200, 200" and row["Rotation"] == "0, 0, 0"
    assert ok(scene, "scene.fingerprints", {"ids": ["a1"]})["fingerprints"]["a1"] != fp
    refused(scene, "object.transform", {"ids": ["a1"]})
    refused(scene, "object.transform", {"ids": ["a1"], "rotation": [1, 2]})


def test_reshape_adds_modifier_and_remove_modifier(scene):
    a = ok(scene, "object.reshape", {"ids": ["a1", "a2"], "modifier": {"class": "Taper", "values": {"Amount": 0.2}}})
    assert a == {"added": {"a1": "Taper", "a2": "Taper"}}
    assert ok(scene, "object.reshape", {"ids": ["a1"], "modifier": {"class": "Taper"}}) == {"added": {"a1": "Taper 2"}}
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["modifiers"] == ["Taper", "Taper 2"]
    ok(scene, "object.remove-modifier", {"id": "a1", "modifierName": "Taper"})
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["modifiers"] == ["Taper 2"]
    refused(scene, "object.remove-modifier", {"id": "a1", "modifierName": "Taper"})
    refused(scene, "object.reshape", {"ids": ["a1"], "modifier": "Taper"})


def test_set_aside_and_return(scene):
    before = ok(scene, "object.set-aside", {"ids": ["a1", "l1"]})["before"]
    assert before == {"a1": "ARCH", "l1": "LIGHTS"}
    layers = scene.to_dict()["layers"]
    assert {"name": SET_ASIDE_LAYER, "hidden": True, "frozen": True} in layers
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["layer"] == SET_ASIDE_LAYER
    ok(scene, "object.return", {"layers": before})
    assert [r["layer"] for r in ok(scene, "object.details", {"ids": ["a1", "l1"]})["rows"]] == ["ARCH", "LIGHTS"]
    refused(scene, "object.return", {"layers": {}})
    refused(scene, "object.return", {"layers": {"ghost": "ARCH"}}, code="unknown-object")


def test_render_settings_change(scene):
    assert ok(scene, "render-settings.change", {"property": "Noise limit", "value": 0.005}) == {"before": "0.01"}
    assert ok(scene, "render-settings.read")["values"]["Noise limit"] == "0.005"
    refused(scene, "render-settings.change", {"property": "Warp drive", "value": 1})


def test_relink(scene):
    out = ok(scene, "paths.relink", {"items": [{"from": "C:/tex/concrete_bump.png", "to": "D:/lib/concrete_bump.png"}]})
    assert out == {"changed": [{"from": "C:/tex/concrete_bump.png", "to": "D:/lib/concrete_bump.png", "count": 2}]}
    files = {f["path"]: f for f in ok(scene, "scene.dependencies")["files"]}
    assert files["D:/lib/concrete_bump.png"]["missing"] is False and "C:/tex/concrete_bump.png" not in files
    assert ok(scene, "material.details", {"name": "Concrete"})["maps"][1]["path"] == "D:/lib/concrete_bump.png"
    refused(scene, "paths.relink", {"items": [{"from": "C:/nothing.png", "to": "x"}]})
    refused(scene, "paths.relink", {"items": []})


# ---- Internal ----

def test_fingerprints_cover_everything(scene):
    full = ok(scene, "scene.fingerprints")
    assert full["objectCount"] == 5 and full["materialAssignments"]["a1"] == "Concrete" and len(full["fingerprints"]) == 5
    assert len(full["fingerprints"]["a1"]) == 64 and int(full["fingerprints"]["a1"], 16) >= 0
    subset = ok(scene, "scene.fingerprints", {"ids": ["a2"]})
    assert list(subset["fingerprints"]) == ["a2"] and subset["materialAssignments"] == {"a2": "Concrete"}
    ok(scene, "object.reshape", {"ids": ["a2"], "modifier": {"class": "Bend"}})
    assert ok(scene, "scene.fingerprints", {"ids": ["a2"]})["fingerprints"]["a2"] != subset["fingerprints"]["a2"]
    ok(scene, "material.assign", {"ids": ["a2"], "material": "Glass"})
    assert ok(scene, "scene.fingerprints", {"ids": ["a2"]})["materialAssignments"] == {"a2": "Glass"}
    refused(scene, "scene.fingerprints", {"ids": ["ghost"]}, code="unknown-object")


def test_save_copy_open_and_dirty(scene, tmp_path):
    ok(scene, "material.assign", {"ids": ["a1"], "material": "Glass"})
    copy = ok(scene, "scene.save-copy", {"dest": str(tmp_path / "rp" / "copy.max")})
    assert copy["bytes"] > 0 and copy["seconds"] >= 0
    assert ok(scene, "scene.dirty") == {"dirty": True}, "a copy does not rename or clean the open scene"
    assert ok(scene, "scene.summary")["fileName"] == "Test.max"
    assert ok(scene, "scene.open", {"path": copy["file"]}) == {"fileName": "copy.max"}
    assert ok(scene, "scene.dirty") == {"dirty": False}
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["props"]["Material"] == "Glass"
    refused(scene, "scene.open", {"path": str(tmp_path / "nope.max")})


def test_material_library_file_and_unused_materials(scene, tmp_path):
    f = ok(scene, "material.save-to-file", {"name": "Concrete", "dest": str(tmp_path / "lib" / "Concrete.json")})["file"]
    ok(scene, "material.assign", {"ids": ["a1", "a2"], "material": "Glass"})
    # Nothing uses Concrete now: Max drops it when the scene is saved and reopened. The library file keeps it.
    copy = ok(scene, "scene.save-copy", {"dest": str(tmp_path / "c.max")})["file"]
    ok(scene, "scene.open", {"path": copy})
    refused(scene, "material.details", {"name": "Concrete"}, code="unknown-object")
    assert ok(scene, "material.load-from-file", {"file": f}) == {"name": "Concrete"}
    assert ok(scene, "material.details", {"name": "Concrete"})["values"] == {"Roughness": "0.6"}
    refused(scene, "material.load-from-file", {"file": str(tmp_path / "none.json")})
    bad = tmp_path / "bad.json"
    bad.write_text("[1,2")
    refused(scene, "material.load-from-file", {"file": str(bad)})


def test_undo_last_and_max_info(scene):
    assert ok(scene, "undo.last") == {"undone": None}
    act(scene, "material.assign", {"ids": ["a1"], "material": "Glass"}, label="Sthyra: assign Glass")
    s = MaxSide(scene)
    assert json.loads(s.run_action(json.dumps({"v": 1, "action": "undo.last", "values": {}})))["value"] == {"undone": "Sthyra: assign Glass"}
    assert ok(scene, "object.details", {"ids": ["a1"]})["rows"][0]["props"]["Material"] == "Concrete"
    info = ok(scene, "max.info")
    assert info["version"] == "2026" and info["renderer"] == "V-Ray 7" and isinstance(info["pid"], int) and info["file"] == "C:/Projects/Test.max"
