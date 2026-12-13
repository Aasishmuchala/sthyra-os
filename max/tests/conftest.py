import socket
from pathlib import Path

import pytest

from sthyra_max.memory_scene import MemorySceneApi

LOOPBACK = {"127.0.0.1", "::1", "localhost"}


@pytest.fixture(autouse=True)
def _loopback_only(monkeypatch):
    """No test reaches outside this machine."""
    real_connect, real_connect_ex = socket.socket.connect, socket.socket.connect_ex

    def guard(address):
        if isinstance(address, tuple) and address and address[0] not in LOOPBACK:
            raise OSError("Tests may only connect to this machine.")

    monkeypatch.setattr(socket.socket, "connect", lambda self, address: (guard(address), real_connect(self, address))[1])
    monkeypatch.setattr(socket.socket, "connect_ex", lambda self, address: (guard(address), real_connect_ex(self, address))[1])


def small_world() -> dict:
    def obj(i, name, layer, material, **extra):
        return {"id": i, "name": name, "layer": layer, "kind": extra.pop("kind", "geometry"),
                "props": {"Material": material, "Position": "0, 0, 0", "Rotation": "0, 0, 0", "Scale": "100, 100, 100",
                          "Bump amount": "0.3", **extra.pop("props", {})},
                "vertices": 8, "faces": 12, "bbox": [-1, -1, -1, 1, 1, 1], **extra}

    return {
        "file": {"fileName": "Test.max", "path": "C:/Projects/Test.max", "maxVersion": "2026", "units": "Centimeters", "gamma": 2.2},
        "layers": [{"name": "0"}, {"name": "ARCH"}, {"name": "LIGHTS"}],
        "materials": [
            {"name": "Concrete", "class": "Physical Material", "values": {"Roughness": "0.6"},
             "maps": [{"slot": "Diffuse", "path": "C:/tex/concrete.png"}, {"slot": "Bump", "path": "C:/tex/concrete_bump.png"}]},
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
        "dependencies": [
            {"path": "C:/tex/concrete.png", "kind": "texture", "missing": False, "usedBy": ["a1", "a2"]},
            {"path": "C:/tex/concrete_bump.png", "kind": "texture", "missing": True, "usedBy": ["a1", "a2"]},
        ],
        "selection": ["a1"],
    }


@pytest.fixture
def scene():
    return MemorySceneApi(small_world())


@pytest.fixture
def tmp(tmp_path: Path) -> Path:
    return tmp_path
