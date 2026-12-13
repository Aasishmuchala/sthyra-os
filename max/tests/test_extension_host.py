import copy
import json
import sys
import textwrap
from pathlib import Path

import pytest

from sthyra_max import extension_host, registry
from sthyra_max.memory_scene import MemorySceneApi
from sthyra_max.standin import StandInMaxLink
from conftest import small_world
from helpers import act

REPO = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((REPO / "extensions" / "sthyra-sample" / "extension.json").read_text(encoding="utf-8"))
OPEN = {"changeKinds": [], "properties": []}


@pytest.fixture(autouse=True)
def _default_folders():
    yield
    extension_host.configure(None)


def run(scene, extension, command, inputs=None, **values):
    return act(scene, "extension.run", {"extension": extension, "command": command, "inputs": inputs or {}, **values})


def done(scene, extension, command, inputs=None):
    reply = run(scene, extension, command, inputs)
    assert reply["ok"], reply
    return reply["value"]


def failed(scene, extension, command, inputs=None, code="failed"):
    reply = run(scene, extension, command, inputs)
    assert not reply["ok"] and reply["error"]["code"] == code, reply
    return reply


def cmd(cid, level, inputs=(), declares=None):
    return {"id": cid, "level": level, "description": "Test.", "returns": "Test.",
            "inputs": [{"name": n, "type": t, "required": r} for n, t, r in inputs],
            "declares": declares or ({"changeKinds": ["set-property"], "properties": ["Name"]} if level == "change" else OPEN)}


@pytest.fixture
def extension(tmp_path):
    """Writes a test-only Extension and points the host at its folder (and the repository's)."""
    root = tmp_path / "exts"

    def write(ext_id, commands, source, folder=".", module=None, raw=None):
        home = root / ext_id
        name = module or ext_id.replace("-", "_")
        manifest = raw or {"id": ext_id, "name": ext_id, "version": "1.0.0", "summary": "Test.", "needs": {},
                           "sendsOut": [], "commands": commands, "python": {"module": name, "folder": folder}}
        (home / folder).mkdir(parents=True, exist_ok=True)
        (home / "extension.json").write_text(json.dumps(manifest), encoding="utf-8")
        if source is not None:
            (home / folder / f"{name}.py").write_text(textwrap.dedent(source), encoding="utf-8")
        extension_host.configure([REPO / "extensions", root])
        return home

    return write


# ----- the action -----


def test_extension_run_is_one_more_internal_action_in_one_undo_group():
    registry.discover()
    spec = registry.ACTIONS["extension.run"]
    assert spec.internal and spec.level in registry.GROUPED_LEVELS
    assert len(registry.ACTIONS) == 36


def test_the_reply_is_the_common_result(scene):
    reply = run(scene, "sample", "count-by-layer")
    assert reply["ok"] and reply["undo"] == "none" and reply["error"] is None
    assert reply["value"] == {
        "succeeded": True, "created": [], "changeRecord": [], "messages": ["5 objects on 3 layers."], "filesCreated": [],
        "value": {"layers": [{"name": "0", "objects": 1}, {"name": "ARCH", "objects": 3}, {"name": "LIGHTS", "objects": 1}]},
    }


def test_through_the_stand_in_max_link(tmp_path):
    f = tmp_path / "Test.json"
    f.write_text(json.dumps(small_world()))
    link = StandInMaxLink([{"id": "max-1", "pid": 4242, "scene_file": str(f), "maxVersion": "2026", "renderer": "V-Ray 7"}])
    r = link.call("max-1", "extension.run", {"extension": "sample", "command": "prefix-names", "inputs": {"ids": ["a1"], "prefix": "N_"}},
                  undo_label="Sthyra: chg-0200")
    assert r.ok and r.undo == "committed"
    assert r.value["changeRecord"] == [{"object": "a1", "property": "Name", "before": "Wall_01", "after": "N_Wall_01"}]
    assert link.scene("max-1").undo_last() == "Sthyra: chg-0200"


# ----- the sample Extension -----


def test_count_by_layer_for_one_layer_and_a_layer_that_is_not_there(scene):
    assert done(scene, "sample", "count-by-layer", {"layer": "ARCH"})["value"] == {"layers": [{"name": "ARCH", "objects": 3}]}
    r = failed(scene, "sample", "count-by-layer", {"layer": "NOPE"})
    assert r["error"]["message"] == "There is no layer called NOPE in this scene." and r["undo"] == "cancelled"


def test_add_marker_makes_a_marker_on_a_sthyra_layer_and_touches_nothing_else(scene):
    before = scene.to_dict()
    reply = run(scene, "sample", "add-marker", {"at": "a1"})
    assert reply["ok"] and reply["undo"] == "committed"
    value = reply["value"]
    marker = value["value"]["id"]
    assert value["created"] == [{"kind": "layer", "id": "Sthyra_Markers", "name": "Sthyra_Markers"},
                                {"kind": "object", "id": marker, "name": "Sthyra_Marker"}]
    assert value["changeRecord"] == []
    [row] = scene.get_objects([marker])
    assert row["layer"] == "Sthyra_Markers" and row["props"]["Renderable"] == "false" and row["props"]["Position"] == "0, 0, 0"
    assert scene.selection() == ["a1"]
    assert scene.undo_last() == "Test step"
    assert scene.to_dict() == before


def test_prefix_names_records_each_name_before_and_after_and_undoes_whole(scene):
    before = scene.to_dict()
    value = done(scene, "sample", "prefix-names", {"ids": ["a1", "a2", "a1"], "prefix": "WEST_"})
    assert value["changeRecord"] == [
        {"object": "a1", "property": "Name", "before": "Wall_01", "after": "WEST_Wall_01"},
        {"object": "a2", "property": "Name", "before": "Wall_02", "after": "WEST_Wall_02"},
    ]
    assert value["messages"] == ["Renamed 2 objects."] and value["value"] == {"renamed": 2}
    # Already prefixed: nothing to do, nothing recorded.
    again = done(scene, "sample", "prefix-names", {"ids": ["a1"], "prefix": "WEST_"})
    assert again["changeRecord"] == [] and again["messages"] == ["Renamed 0 objects."]
    scene.undo_last()
    assert scene.to_dict() == before


def test_prefix_names_refuses_a_long_prefix_and_writes_nothing(scene):
    before = scene.to_dict()
    r = failed(scene, "sample", "prefix-names", {"ids": ["a1"], "prefix": "P" * 41})
    assert "at most 40 characters" in r["error"]["message"]
    assert scene.to_dict() == before


# ----- values and inputs, checked against the manifest -----


@pytest.mark.parametrize("inputs,words", [
    ({"ids": ["a1"]}, "sample.prefix-names needs prefix."),
    ({"prefix": "X"}, "sample.prefix-names needs ids."),
    ({"ids": ["a1"], "prefix": "X", "level": "look"}, "level is not an input of sample.prefix-names."),
    ({"ids": "a1", "prefix": "X"}, "ids must be a list with at least one object id."),
    ({"ids": [], "prefix": "X"}, "ids must be a list with at least one object id."),
    ({"ids": [1], "prefix": "X"}, "ids must hold object ids as text."),
    ({"ids": ["a1"], "prefix": 7}, "prefix must be some text."),
    ({"ids": ["a1"], "prefix": "  "}, "prefix must be some text."),
])
def test_inputs_off_the_manifest_are_refused(scene, inputs, words):
    before = scene.to_dict()
    r = failed(scene, "sample", "prefix-names", inputs, code="bad-values")
    assert r["error"]["message"] == words
    assert scene.to_dict() == before


def test_an_absent_optional_input_may_be_null(scene):
    assert done(scene, "sample", "count-by-layer", {"layer": None})["succeeded"]
    assert act(scene, "extension.run", {"extension": "sample", "command": "count-by-layer", "inputs": None})["ok"]


def test_typed_inputs(scene, extension):
    extension("typed", [cmd("echo", "look", [("n", "number", False), ("i", "integer", False), ("b", "boolean", False),
                                             ("f", "file", False), ("o", "object-id", False)])],
              "COMMANDS = {'echo': lambda ctx, inputs: inputs}\n")
    assert done(scene, "typed", "echo", {"n": 1.5, "i": 3, "b": False, "f": "C:/a.png", "o": "a1"})["value"] == \
        {"n": 1.5, "i": 3, "b": False, "f": "C:/a.png", "o": "a1"}
    for bad in [{"n": True}, {"n": "1"}, {"i": 1.0}, {"i": True}, {"b": 1}, {"f": ""}, {"o": ["a1"]}]:
        failed(scene, "typed", "echo", bad, code="bad-values")


@pytest.mark.parametrize("values,code,words", [
    ({"extension": "Sample", "command": "count-by-layer"}, "bad-values", "extension must be the id of an Extension."),
    ({"extension": None, "command": "count-by-layer"}, "bad-values", "extension must be the id of an Extension."),
    ({"extension": "sample", "command": 7}, "bad-values", "command must be the id of one of its commands."),
    ({"extension": "sample", "command": "count-by-layer", "level": "look"}, "bad-values", "level is not a value of extension.run."),
    ({"extension": "sample", "command": "count-by-layer", "inputs": []}, "bad-values", "inputs must be a list of names with values."),
    ({"extension": "nothing", "command": "x"}, "unknown-action", "There is no Extension called nothing in Max."),
    ({"extension": "sample", "command": "erase-all"}, "unknown-action", "The Extension sample has no command called erase-all."),
])
def test_values_off_the_contract_are_refused(scene, values, code, words):
    r = act(scene, "extension.run", values)
    assert not r["ok"] and r["error"] == {"code": code, "message": words}


def test_a_declared_command_the_module_does_not_offer(scene, extension):
    extension("half", [cmd("there", "look"), cmd("missing", "look")], "COMMANDS = {'there': lambda ctx, inputs: 1}\n")
    assert done(scene, "half", "there")["value"] == 1
    assert failed(scene, "half", "missing", code="unknown-action")["error"]["message"] == "The Extension half does not offer missing in Max."


# ----- levels: the manifest's, enforced in Max -----


def test_a_look_command_cannot_write_or_create(scene, extension):
    extension("peek", [cmd("write", "look"), cmd("make", "look"), cmd("settings", "look")], """
        COMMANDS = {
            "write": lambda ctx, inputs: ctx.set_property("a1", "Name", "X"),
            "make": lambda ctx, inputs: ctx.create_layer("NEW"),
            "settings": lambda ctx, inputs: ctx.set_render_setting("Noise limit", "0.5"),
        }
    """)
    before = scene.to_dict()
    for command in ("write", "make", "settings"):
        r = failed(scene, "peek", command)
        assert r["error"]["message"] == "peek.%s is a Look command, so it cannot change the scene." % command
        assert r["undo"] == "cancelled"
    assert scene.to_dict() == before


def test_an_add_command_makes_new_things_and_cannot_change_what_was_there(scene, extension):
    extension("maker", [cmd("make", "add"), cmd("touch", "add"), cmd("settings", "add")], """
        def make(ctx, inputs):
            light = ctx.create_light("Key", "Free Area", [0, 0, 300], {"Intensity": 20})
            ctx.set_property(light, "Intensity", 25)
            cam = ctx.create_camera("Cam", "Physical", [0, -500, 160])
            ctx.create_material("Paint", "Physical Material", {"Roughness": 0.4})
            ctx.create_layer("Sthyra_Extra")
            return [light, cam]

        def touch(ctx, inputs):
            ctx.create_object("Box1", "Box", [0, 0, 0])
            ctx.set_property("a1", "Bump amount", "0.9")

        COMMANDS = {"make": make, "touch": touch, "settings": lambda ctx, inputs: ctx.set_render_setting("Noise limit", "0.5")}
    """)
    value = done(scene, "maker", "make")
    light, cam = value["value"]
    assert [(c["kind"], c["name"]) for c in value["created"]] == [("object", "Key"), ("object", "Cam"), ("material", "Paint"), ("layer", "Sthyra_Extra")]
    assert value["changeRecord"] == []
    assert scene.get_objects([light])[0]["props"]["Intensity"] == "25"
    before = scene.to_dict()
    for command in ("touch", "settings"):
        r = failed(scene, "maker", command)
        assert r["error"]["message"] == "maker.%s is an Add command, so it cannot change what was already in the scene." % command
    assert scene.to_dict() == before


def test_every_change_write_is_recorded_with_before_and_after(scene, extension):
    extension("changer", [cmd("all", "change", declares={"changeKinds": ["transform", "assign-material", "reshape", "set-aside", "render-settings"],
                                                           "properties": ["Noise limit"]})], """
        def everything(ctx, inputs):
            ctx.transform(["a1"], position=[10, 0, 0], rotation=[0, 0, 90])
            ctx.assign_material("a2", "Glass")
            ctx.add_modifier("a3", "Shell", {"Outer": 2})
            ctx.set_aside("a2")
            ctx.set_render_setting("Noise limit", 0.005)
            ctx.say("Done.")
            ctx.file_created("C:/Projects/Test/out.json")

        COMMANDS = {"all": everything}
    """)
    before = scene.to_dict()
    value = done(scene, "changer", "all")
    assert value["changeRecord"] == [
        {"object": "a1", "property": "Position", "before": "0, 0, 0", "after": "10, 0, 0"},
        {"object": "a1", "property": "Rotation", "before": "0, 0, 0", "after": "0, 0, 90"},
        {"object": "a2", "property": "Material", "before": "Concrete", "after": "Glass"},
        {"object": "a3", "property": "Modifiers", "before": "", "after": "Shell"},
        {"object": "a2", "property": "Layer", "before": "ARCH", "after": "Sthyra_Set_Aside"},
        {"object": "render-settings", "property": "Noise limit", "before": "0.01", "after": "0.005"},
    ]
    assert value["created"] == [{"kind": "layer", "id": "Sthyra_Set_Aside", "name": "Sthyra_Set_Aside"}]
    assert value["messages"] == ["Done."] and value["filesCreated"] == ["C:/Projects/Test/out.json"]
    scene.undo_last()
    assert scene.to_dict() == before


# ----- failures leave nothing behind -----


def test_a_command_that_fails_halfway_leaves_the_scene_as_it_was(scene, extension):
    extension("broken", [cmd("halfway", "change"), cmd("odd-code", "change"), cmd("said-no", "change")], """
        from sthyra_max.scene_api import ActionError

        def halfway(ctx, inputs):
            ctx.set_property("a1", "Name", "One")
            ctx.set_property("a2", "Name", "Two")
            raise RuntimeError("secret detail")

        def odd_code(ctx, inputs):
            ctx.set_property("a1", "Name", "One")
            raise ActionError("gone", "Pretends Max went away.")

        def said_no(ctx, inputs):
            ctx.set_property("a1", "Name", "One")
            ctx.fail("The photo was too small.")

        COMMANDS = {"halfway": halfway, "odd-code": odd_code, "said-no": said_no}
    """)
    before = scene.to_dict()
    r = failed(scene, "broken", "halfway")
    assert r["error"]["message"] == "broken.halfway did not finish in Max, and its undo step was cancelled."
    assert r["undo"] == "cancelled" and "secret" not in json.dumps(r)
    assert failed(scene, "broken", "odd-code")["error"] == {"code": "failed", "message": "Pretends Max went away."}
    assert failed(scene, "broken", "said-no")["error"] == {"code": "failed", "message": "The photo was too small."}
    assert scene.to_dict() == before


def test_the_stand_ins_injected_failure_cancels_the_command(scene):
    before = scene.to_dict()
    scene.arm_failure(2)
    r = failed(scene, "sample", "prefix-names", {"ids": ["a1", "a2", "a3"], "prefix": "X_"})
    assert r["undo"] == "cancelled"
    assert scene.to_dict() == before


def test_an_answer_that_is_not_json_fails(scene, extension):
    extension("odd", [cmd("set", "look"), cmd("nan", "look")],
              "COMMANDS = {'set': lambda ctx, inputs: {1, 2}, 'nan': lambda ctx, inputs: float('nan')}\n")
    for command in ("set", "nan"):
        assert failed(scene, "odd", command)["error"]["message"] == "odd.%s answered with something Max cannot put into words." % command


# ----- selection: set for the command, then the artist's put back (Appendix A, point 2) -----


def test_the_selection_is_set_for_a_command_and_put_back(scene, extension):
    extension("selector", [cmd("apply", "change", [("ids", "object-ids", True)]), cmd("apply-fails", "change", [("ids", "object-ids", True)])], """
        def apply(ctx, inputs):
            with ctx.selected(inputs["ids"]) as chosen:
                seen = ctx.selection()
                for object_id in ctx.selection():
                    ctx.set_property(object_id, "Name", "Picked")
            return {"seen": seen, "chosen": chosen}

        def apply_fails(ctx, inputs):
            with ctx.selected(inputs["ids"]):
                raise RuntimeError("halfway")

        COMMANDS = {"apply": apply, "apply-fails": apply_fails}
    """)
    events = []
    scene.on("selection-changed", events.append)
    value = done(scene, "selector", "apply", {"ids": ["a2", "a3"]})
    assert value["value"] == {"seen": ["a2", "a3"], "chosen": ["a2", "a3"]}
    assert [i["object"] for i in value["changeRecord"]] == ["a2", "a3"]
    assert scene.selection() == ["a1"]
    assert events[-1] == {"ids": ["a1"]}
    failed(scene, "selector", "apply-fails", {"ids": ["a2"]})
    assert scene.selection() == ["a1"]
    assert failed(scene, "selector", "apply", {"ids": ["zz"]}, code="unknown-object")["undo"] == "cancelled"


class NoSelectScene:
    """A scene without a way to set the selection, as PymxsSceneApi is today. Not the stand-in scene."""

    def __init__(self, scene):
        self._scene = scene

    def __getattr__(self, name):
        if name == "select":
            raise AttributeError(name)
        return getattr(self._scene, name)


def test_a_scene_that_cannot_set_the_selection_refuses_such_a_command(scene, extension):
    extension("selector", [cmd("apply", "change", [("ids", "object-ids", True)])], """
        def apply(ctx, inputs):
            with ctx.selected(inputs["ids"]):
                pass

        COMMANDS = {"apply": apply}
    """)
    r = act(NoSelectScene(scene), "extension.run", {"extension": "selector", "command": "apply", "inputs": {"ids": ["a1"]}})
    assert r["error"]["code"] == "failed" and "cannot do that" in r["error"]["message"]


# ----- reading the scene a page at a time -----


def test_all_objects_reads_in_pages(extension):
    world = small_world()
    world["objects"] = [{"id": f"o{i}", "name": f"Obj_{i}", "layer": "ARCH"} for i in range(1203)]
    big = MemorySceneApi(world)
    calls = []
    real = big.list_objects
    big.list_objects = lambda offset, limit, search, layer: calls.append((offset, limit)) or real(offset, limit, search, layer)
    extension("reader", [cmd("count", "look")], "COMMANDS = {'count': lambda ctx, inputs: len(ctx.all_objects(layer='ARCH'))}\n")
    assert done(big, "reader", "count")["value"] == 1203
    assert calls == [(0, 500), (500, 500), (1000, 500)]


# ----- finding and loading the module -----


def test_a_package_module_with_its_own_imports(scene, extension):
    home = extension("packaged", [cmd("hello", "look")], None, folder="src", module="packaged")
    (home / "src" / "packaged").mkdir(parents=True)
    (home / "src" / "packaged" / "__init__.py").write_text("from .words import hello\nCOMMANDS = {'hello': hello}\n")
    (home / "src" / "packaged" / "words.py").write_text("def hello(ctx, inputs):\n    return 'hello'\n")
    assert done(scene, "packaged", "hello")["value"] == "hello"
    assert str(home / "src") in sys.path


def test_the_module_is_loaded_once(scene, extension):
    home = extension("counted", [cmd("n", "look")], "LOADS = [1]\nCOMMANDS = {'n': lambda ctx, inputs: len(LOADS)}\n")
    assert done(scene, "counted", "n")["value"] == 1
    assert done(scene, "counted", "n")["value"] == 1
    assert home.is_dir()


@pytest.mark.parametrize("folder,source,words", [
    ("../outside", "COMMANDS = {}\n", "The Python folder of bad is outside its own folder."),
    (".", None, "The Extension bad has no Python module called bad."),
    (".", "raise RuntimeError('at import')\n", "The Extension bad could not be loaded in Max."),
])
def test_a_module_that_cannot_be_loaded_fails(scene, extension, folder, source, words):
    if folder == "../outside":
        home = extension("bad", [cmd("x", "look")], None, folder=".")
        manifest = json.loads((home / "extension.json").read_text())
        manifest["python"]["folder"] = folder
        (home / "extension.json").write_text(json.dumps(manifest))
        (home.parent / "outside").mkdir()
        (home.parent / "outside" / "bad.py").write_text(source)
    else:
        extension("bad", [cmd("x", "look")], source, folder=folder)
    assert failed(scene, "bad", "x")["error"]["message"] == words


def test_a_manifest_max_cannot_read(scene, extension):
    raw = copy.deepcopy(SAMPLE)
    raw["id"] = "garbled"
    raw["commands"][0]["inputs"][0]["type"] = "anything"
    extension("garbled", [], "COMMANDS = {}\n", raw=raw)
    assert failed(scene, "garbled", "count-by-layer")["error"]["message"] == "Max cannot read the extension.json of garbled."


# ----- the stand-ins for the world's six Extensions -----


STANDINS = ["matforge", "maxslim", "maxoptimizer", "maxrescue", "maxgaffer", "maxdirector"]
KIND_PROPERTY = {"assign-material": "Material", "reshape": "Shape", "set-property": "Value"}


def standin_manifests():
    return {e: json.loads((extension_host.STANDIN_EXTENSIONS / e / "extension.json").read_text()) for e in STANDINS}


def test_every_stand_in_command_gives_the_samples_effect(scene):
    for ext, manifest in standin_manifests().items():
        for command in manifest["commands"]:
            action = f"{ext}.{command['id']}"
            if command["level"] == "change":
                prop = command["declares"]["properties"][0]
                value = done(scene, ext, command["id"], {"ids": ["a1", "a2"], "property": prop, "value": "After"})
                assert [(i["object"], i["property"], i["after"]) for i in value["changeRecord"]] == [("a1", prop, "After"), ("a2", prop, "After")], action
                # With no property named, the one its kind fixes (the sample's default), which it also declares.
                default = done(scene, ext, command["id"], {"ids": ["a3"], "value": "Again"})
                kind_property = KIND_PROPERTY[command["declares"]["changeKinds"][0]]
                assert default["changeRecord"][0]["property"] == kind_property, action
                assert kind_property in command["declares"]["properties"], action
                assert done(scene, ext, command["id"])["changeRecord"] == [], action
                assert failed(scene, ext, command["id"], {"ids": ["a1"]}, code="bad-values")["undo"] == "cancelled"
            else:
                before = scene.to_dict()
                reply = run(scene, ext, command["id"], {"ids": ["a1"]})
                assert reply["ok"] and reply["undo"] == "none", action
                rows = reply["value"]["value"]["rows"]
                if action == "matforge.find-closest":
                    assert rows == [{"label": "Closest material", "value": "Travertine, honed"}, {"label": "Alike", "value": "92%"}]
                else:
                    assert rows == [{"label": action, "value": "Done on sample data"}]
                assert scene.to_dict() == before, action


def test_stand_ins_are_offered_only_on_the_stand_in_scene(scene):
    other = NoSelectScene(scene)
    for ext in STANDINS:
        r = act(other, "extension.run", {"extension": ext, "command": "x", "inputs": {}})
        assert r["error"] == {"code": "unknown-action", "message": f"There is no Extension called {ext} in Max."}
    # The repository's Extensions are found on any scene.
    assert act(other, "extension.run", {"extension": "sample", "command": "count-by-layer"})["ok"]
    assert extension_host.STANDIN_EXTENSIONS not in extension_host.folders_for(other)
    assert extension_host.folders_for(scene)[-1] == extension_host.STANDIN_EXTENSIONS
