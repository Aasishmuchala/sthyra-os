"""The Extension contract: extension.json checked by hand, with plain messages."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any, Callable

import pytest

from sthyra_guard.extensions.manifest import ManifestError, parse_manifest, read_manifest


def refused(raw: Any) -> str:
    with pytest.raises(ManifestError) as caught:
        parse_manifest(raw)
    return caught.value.message


def edited(base: dict[str, Any], change: Callable[[dict[str, Any]], None]) -> dict[str, Any]:
    raw = copy.deepcopy(base)
    change(raw)
    return raw


def test_the_sample_extension_is_read_whole(sample_dir: Path) -> None:
    m = read_manifest(sample_dir / "extension.json")
    assert (m.id, m.name, m.version) == ("sample", "Sthyra Sample", "1.0.0")
    assert [(c.id, c.level) for c in m.commands] == [("count-by-layer", "look"), ("add-marker", "add"), ("prefix-names", "change")]
    prefix = m.command("prefix-names")
    assert prefix is not None
    assert prefix.declares.change_kinds == ("set-property",) and prefix.declares.properties == ("Name",)
    assert prefix.change_kind == "set-property"
    assert [(i.name, i.type, i.required) for i in prefix.inputs] == [("ids", "object-ids", True), ("prefix", "text", True)]
    assert m.command("count-by-layer").change_kind is None  # type: ignore[union-attr]
    assert m.needs.as_text() == ["3ds Max 2026"]
    assert m.python.module == "sthyra_sample" and m.python.folder == "python"
    assert m.command("nothing") is None


def test_every_stand_in_manifest_is_read(standin_dir: Path) -> None:
    folders = sorted(p for p in standin_dir.iterdir() if (p / "extension.json").is_file())
    assert [p.name for p in folders] == ["matforge", "maxdirector", "maxgaffer", "maxoptimizer", "maxrescue", "maxslim"]
    for folder in folders:
        assert read_manifest(folder / "extension.json").id == folder.name


def test_needs_read_as_the_hub_lists_them(sample_manifest: dict[str, Any]) -> None:
    raw = edited(sample_manifest, lambda r: r["needs"].update({"renderer": "V-Ray 7", "maxPlugins": [{"name": "Forest Pack", "version": "9.0 or later"},
                                                                                    {"name": "tyFlow", "version": None}]}))
    assert parse_manifest(raw).needs.as_text() == ["V-Ray 7", "3ds Max 2026", "Forest Pack 9.0 or later", "tyFlow"]


@pytest.mark.parametrize(
    ("change", "words"),
    [
        (lambda r: r.pop("id"), "extension.json needs id."),
        (lambda r: r.update(extra=1), "a field the contract does not have: extra"),
        (lambda r: r.update(id="Sample"), "id must be lowercase letters"),
        (lambda r: r.update(id="sam.ple"), "id must be lowercase letters"),
        (lambda r: r.update(version="one"), "version must be numbers with dots"),
        (lambda r: r.update(version=1), "version must be numbers with dots"),
        (lambda r: r.update(name=""), "name must be some text."),
        (lambda r: r.update(summary=7), "summary must be some text."),
        (lambda r: r.update(commands=[]), "commands must hold at least one command."),
        (lambda r: r.update(commands={}), "commands must be a list."),
        (lambda r: r["commands"].append(copy.deepcopy(r["commands"][0])), "commands names count-by-layer twice."),
        (lambda r: r["commands"][0].update(level="Look"), "commands[0].level must be look, add or change."),
        (lambda r: r["commands"][0].pop("returns"), "commands[0] needs returns."),
        (lambda r: r["commands"][0].update(runsAnything=True), "commands[0] has a field the contract does not have: runsAnything."),
        (lambda r: r["commands"][0]["declares"].update(changeKinds=["set-property"]), "a Look command changes nothing"),
        (lambda r: r["commands"][1]["declares"].update(properties=["Name"]), "an Add command changes nothing"),
        (lambda r: r["commands"][2]["declares"].update(changeKinds=[]), "declares at least one kind of Change"),
        (lambda r: r["commands"][2]["declares"].update(changeKinds=["free-script"]), "changeKinds[0] must be one of"),
        (lambda r: r["commands"][2]["declares"].update(properties=[]), "a command that sets named properties names them."),
        (lambda r: r["commands"][2]["declares"].update(properties=["Name", "Name"]), "names Name twice."),
        (lambda r: r["commands"][2]["declares"].pop("properties"), "commands[2].declares needs properties."),
        (lambda r: r["commands"][2]["inputs"][0].update(type="objects"), "commands[2].inputs[0].type must be one of"),
        (lambda r: r["commands"][2]["inputs"][0].update(required="yes"), "commands[2].inputs[0].required must be true or false."),
        (lambda r: r["commands"][2]["inputs"][0].update(name="1ids"), "commands[2].inputs[0].name must be letters"),
        (lambda r: r["commands"][2]["inputs"].append({"name": "ids", "type": "text", "required": False}), "names ids twice."),
        (lambda r: r["commands"][0].update(priceCents=35), "a paid command names the Connector it pays through."),
        (lambda r: r["commands"][0].update(priceCents=True, connector="higgsfield"), "priceCents must be a whole number"),
        (lambda r: r["commands"][0].update(priceCents=0, connector="higgsfield"), "priceCents must be a whole number"),
        (lambda r: r["commands"][0].update(priceCents=2.5, connector="higgsfield"), "priceCents must be a whole number"),
        (lambda r: r["commands"][0].update(connector="higgsfield"), "uses the Connector higgsfield, which sendsOut does not name."),
        (lambda r: r["commands"][0].update(longRunning="no"), "commands[0].longRunning must be true or false."),
        (lambda r: r["needs"].update(maxPlugins=[{"name": "V-Ray", "build": 1}]), "needs.maxPlugins[0] has a field"),
        (lambda r: r["needs"].update(gpu="any"), "needs has a field the contract does not have: gpu."),
        (lambda r: r.update(sendsOut=[{"service": "Higgsfield"}]), "sendsOut[0] needs data."),
        (lambda r: r["python"].update(module="sthyra-sample"), "python.module must be the name of a Python module"),
        (lambda r: r["python"].update(folder="../elsewhere"), "python.folder must be a folder inside the Extension's own folder."),
        (lambda r: r["python"].update(folder="/abs"), "python.folder must be a folder inside the Extension's own folder."),
        (lambda r: r["python"].update(folder="C:\\abs"), "python.folder must be a folder inside the Extension's own folder."),
        (lambda r: r["python"].update(folder="a\\..\\..\\b"), "python.folder must be a folder inside the Extension's own folder."),
    ],
)
def test_a_manifest_off_the_contract_is_refused_in_plain_words(
    sample_manifest: dict[str, Any], change: Callable[[dict[str, Any]], None], words: str
) -> None:
    assert words in refused(edited(sample_manifest, change))


def test_not_an_object_is_refused() -> None:
    assert refused([]) == "extension.json must be an object with named fields."


def test_a_paid_command_through_a_named_connector_is_read(sample_manifest: dict[str, Any]) -> None:
    def paid(r: dict[str, Any]) -> None:
        r["sendsOut"] = [{"service": "Higgsfield", "connector": "higgsfield", "data": "The reference photo"}]
        r["commands"][1].update(connector="higgsfield", priceCents=35)

    command = parse_manifest(edited(sample_manifest, paid)).command("add-marker")
    assert command is not None and (command.connector, command.price_cents) == ("higgsfield", 35)


def test_unreadable_files_are_refused(tmp_path: Path, sample_manifest: dict[str, Any]) -> None:
    with pytest.raises(ManifestError, match="There is no extension.json"):
        read_manifest(tmp_path / "extension.json")
    for text in ["{", '{"id": NaN}', '{"id": Infinity}']:
        (tmp_path / "extension.json").write_text(text, encoding="utf-8")
        with pytest.raises(ManifestError, match="not JSON the Guard can read"):
            read_manifest(tmp_path / "extension.json")
    (tmp_path / "extension.json").write_text(json.dumps(sample_manifest), encoding="utf-8")
    assert read_manifest(tmp_path / "extension.json").id == "sample"
