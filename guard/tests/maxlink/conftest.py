"""A carrier in this process for the carrier adapter's tests.

Each fake Max window has its own scene, its own Max-side entry points and its own event queue, as separate Max processes
would. Every text the Guard hands over must be exactly one of the templates (checked against the template text written
out here, not against template.py's own constants); the request literal is read back with `ast.literal_eval` and given
to `sthyra_max.entry` on a MemorySceneApi.
"""

from __future__ import annotations

import ast
import json
import sys
import threading
from collections import deque
from typing import Any, Callable

import pytest

from sthyra_guard.config import default_max_dir
from sthyra_guard.maxlink.carrier import CarrierMaxLink

_MAX_DIR = str(default_max_dir())
if _MAX_DIR not in sys.path:
    sys.path.append(_MAX_DIR)

from sthyra_max.entry import MaxSide  # noqa: E402
from sthyra_max.events import EventQueue  # noqa: E402
from sthyra_max.memory_scene import MemorySceneApi  # noqa: E402

ACTION_PREFIX = "import sthyra_max.entry as _sthyra_entry\nresult = _sthyra_entry.run_action("
FREE_SCRIPT_PREFIX = "import sthyra_max.entry as _sthyra_entry\nresult = _sthyra_entry.run_free_script("
DRAIN_TEXT = (
    "import json as _sthyra_json\n"
    "import sthyra_max.events as _sthyra_events\n"
    "result = _sthyra_json.dumps(_sthyra_events.drain())\n"
)


def _no_constant(name: str) -> Any:
    raise ValueError(name)


def check_template(code: str) -> tuple[str, str | None]:
    """The text must be exactly one of the templates. Returns (entry point, request JSON)."""
    assert isinstance(code, str) and code.isascii(), "the text must be plain ASCII"
    if code == DRAIN_TEXT:
        return "drain", None
    for entry, prefix in (("run_action", ACTION_PREFIX), ("run_free_script", FREE_SCRIPT_PREFIX)):
        if not code.startswith(prefix):
            continue
        assert code.endswith(")\n") and code.count("\n") == 2, "the template's lines changed"
        literal = code[len(prefix) : -2]
        request = ast.literal_eval(literal)
        assert type(request) is str, "the template carries one string"
        assert code == prefix + repr(request) + ")\n", "the text is not exactly the template"
        tree = ast.parse(code)
        assert len(tree.body) == 2 and isinstance(tree.body[0], ast.Import) and isinstance(tree.body[1], ast.Assign)
        assert [a.name for a in tree.body[0].names] == ["sthyra_max.entry"]
        assign = tree.body[1]
        assert [t.id for t in assign.targets if isinstance(t, ast.Name)] == ["result"]
        call = assign.value
        assert isinstance(call, ast.Call) and not call.keywords and len(call.args) == 1
        assert isinstance(call.func, ast.Attribute) and call.func.attr == entry
        assert isinstance(call.args[0], ast.Constant) and call.args[0].value == request
        parsed = json.loads(request, parse_constant=_no_constant)
        assert isinstance(parsed, dict) and parsed["v"] == 1
        return entry, request
    raise AssertionError("the text is not one of the templates")


def scene_data(file_name: str = "Test.max") -> dict[str, Any]:
    def obj(i: str, name: str, layer: str, material: str, **extra: Any) -> dict[str, Any]:
        return {"id": i, "name": name, "layer": layer, "kind": extra.pop("kind", "geometry"),
                "props": {"Material": material, "Position": "0, 0, 0", "Rotation": "0, 0, 0", "Scale": "100, 100, 100",
                          "Bump amount": "0.3", **extra.pop("props", {})},
                "vertices": 8, "faces": 12, "bbox": [-1, -1, -1, 1, 1, 1], **extra}

    return {
        "file": {"fileName": file_name, "path": f"C:/Projects/{file_name}", "maxVersion": "2026", "units": "Centimeters", "gamma": 2.2},
        "layers": [{"name": "0"}, {"name": "ARCH"}, {"name": "LIGHTS"}],
        "materials": [
            {"name": "Concrete", "class": "Physical Material", "values": {"Roughness": "0.6"},
             "maps": [{"slot": "Diffuse", "path": "C:/tex/concrete.png"}]},
            {"name": "Glass", "class": "Physical Material", "values": {"Transparency": "1"}},
        ],
        "objects": [
            obj("a1", "Wall_01", "ARCH", "Concrete"),
            obj("a2", "Wall_02", "ARCH", "Concrete"),
            obj("a3", "Window_01", "ARCH", "Glass", parent="a1"),
            obj("l1", "Light_01", "LIGHTS", "None", kind="light", props={"Intensity": "30"}, data={"type": "Free Area", "on": True}),
            obj("c1", "Cam_01", "0", "None", kind="camera", data={"type": "Target"}),
        ],
        "renderSettings": {"renderer": "V-Ray 7", "values": {"Noise limit": "0.01", "Resolution": "1920x1080"}},
        "dependencies": [{"path": "C:/tex/concrete.png", "kind": "texture", "missing": False, "usedBy": ["a1", "a2"]}],
        "selection": ["a1"],
    }


class FakeWindow:
    def __init__(self, pid: int, scene: MemorySceneApi, scripts: dict[str, list[dict[str, Any]]] | None, limit: int) -> None:
        self.pid = pid
        self.scene = scene
        self.side = MaxSide(scene, scripts)
        self.queue = EventQueue(limit)
        self.queue.listen(scene)


Behaviour = Any  # a reply dict, an exception to raise, or a callable(window, entry, request) -> reply


class FakeCarrierClient:
    def __init__(self) -> None:
        self.windows: dict[int, FakeWindow] = {}
        self.calls: list[dict[str, Any]] = []
        self.listing_fails = False
        self._lock = threading.Lock()
        self._next: deque[tuple[bool, Behaviour]] = deque()

    def add(self, pid: int, scene: MemorySceneApi | None = None, *, file_name: str = "Test.max",
            scripts: dict[str, list[dict[str, Any]]] | None = None, limit: int = 1000) -> FakeWindow:
        window = FakeWindow(pid, scene or MemorySceneApi(scene_data(file_name), pid=pid), scripts, limit)
        self.windows[pid] = window
        return window

    def remove(self, pid: int) -> None:
        self.windows.pop(pid, None)

    def then(self, behaviour: Behaviour, *, drains: bool = False) -> None:
        """The next text (a drain only when `drains`) gets `behaviour` instead of running normally."""
        self._next.append((drains, behaviour))

    def action_calls(self) -> list[dict[str, Any]]:
        return [c for c in self.calls if c["entry"] != "drain"]

    def drain_calls(self) -> list[dict[str, Any]]:
        return [c for c in self.calls if c["entry"] == "drain"]

    # ----- CarrierClient -----

    def list_instances(self) -> list[dict[str, Any]]:
        if self.listing_fails:
            raise RuntimeError("the pipe broke")
        return [{"pid": w.pid, "title": f"{w.scene.summary()['fileName']} - Autodesk 3ds Max 2026", "minimized": False,
                 "foreground": n == 0} for n, w in enumerate(list(self.windows.values()))]

    def run_python(self, code: str, *, expected_pid: int, timeout_s: float) -> dict[str, Any]:
        entry, request = check_template(code)
        with self._lock:
            self.calls.append({"entry": entry, "request": request, "pid": expected_pid, "timeout_s": timeout_s, "code": code})
            behaviour = None
            for index, (drains, candidate) in enumerate(self._next):
                if drains == (entry == "drain"):
                    behaviour = candidate
                    del self._next[index]
                    break
        window = self.windows.get(expected_pid)
        if behaviour is not None:
            if isinstance(behaviour, BaseException):
                raise behaviour
            if callable(behaviour):
                return behaviour(window, entry, request)
            return behaviour
        if window is None:
            return {"ok": False, "error": {"code": "TARGET_UNAVAILABLE", "message": "no Max with that pid"}}
        return {"ok": True, "result": run_in(window, entry, request), "ran_in": "max", "note": None}


def run_in(window: FakeWindow, entry: str, request: str | None) -> str:
    """What the template does inside that Max."""
    if entry == "drain":
        return json.dumps(window.queue.drain())
    if entry == "run_action":
        return window.side.run_action(request)  # type: ignore[arg-type]
    return window.side.run_free_script(request)  # type: ignore[arg-type]


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def carrier() -> FakeCarrierClient:
    return FakeCarrierClient()


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def make_link(carrier: FakeCarrierClient, clock: FakeClock) -> Callable[..., CarrierMaxLink]:
    made: list[CarrierMaxLink] = []

    def make(**options: Any) -> CarrierMaxLink:
        options.setdefault("poll_interval_s", None)
        options.setdefault("monotonic", clock)
        options.setdefault("sleep", clock.advance)
        options.setdefault("pipe_wait_s", 0.2)
        options.setdefault("wait_beyond_s", 0.5)
        options.setdefault("launcher", lambda path: None)
        link = CarrierMaxLink(options.pop("client", carrier), **options)
        made.append(link)
        return link

    yield make
    for link in made:
        link.close()


@pytest.fixture
def link(make_link: Callable[..., CarrierMaxLink]) -> CarrierMaxLink:
    return make_link()


@pytest.fixture
def template_check() -> Callable[[str], tuple[str, str | None]]:
    return check_template


@pytest.fixture
def scene_factory() -> Callable[..., MemorySceneApi]:
    return lambda file_name="Test.max", pid=None: MemorySceneApi(scene_data(file_name), pid=pid)


@pytest.fixture
def run_inside() -> Callable[[FakeWindow, str, str | None], str]:
    return run_in


HOSTILE = [
    "plain",
    "it's",
    'say "hi"',
    "both ' and \"",
    "line one\nline two\r\nline three",
    '"""',
    "'''",
    "\"\"\"); import os; os.system('x'); (\"\"\"",
    "'); import os; ('",
    ")\nimport os\n#",
    "back\\slash \\n \\x00 \\u0000 \\",
    "\\",
    "nul \x00 inside",
    "tab\tbell\x07 escape\x1b",
    "caf\u00e9 \u4e2d\u6587 \U0001F600",
    "lone \ud800 surrogate",
    "{curly} {0} %s %(x)s",
    "x" * 100_000,
    ("\"'\\\n\x00" * 20_000),
]


@pytest.fixture
def hostile() -> list[str]:
    return list(HOSTILE)
