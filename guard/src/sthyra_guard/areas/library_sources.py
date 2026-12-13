"""Library sources, on member `library`: the Sources in detail, searching and downloading from them, pasted links,
filing a download by hand, one Holding Folder item in detail, and the linked Library folders.

A port of app/src/guard/sample/areas/librarySources.ts. Everything from outside enters through the Holding Folder:
no method here answers a Library item, and only `library.fileIntoLibrary` (rule HF, library/holding.py) moves a
checked file with a complete Licence Note into the Library. Its rules, order of operations, ids and sentences are the
sample's; what a request is (which Source, which result, which host) comes from the Guard's own tables (P1).

What real infrastructure changes:
- The Library is read and written through the Guard's `LibraryCatalog` (library/catalog_world.py): the sample world's
  in stand-in and test modes, the workstation's (T13's Connectors, the By Hand drop folder, T12's index) in carrier
  mode. A download, a pasted link and a file filed by hand arrive as a real file in the Holding Folder
  (`<data>/holding/<holdingId>/`); the world's arrive as small stand-in files with the right first bytes.
- The checks run on that file (library/holding.py): the file type by content, the virus scan through the Guard's
  scanner, the maps read from the pictures. They run after `applyStepMs` in a thread of their own, the slow part with
  the lock let go, and are decided again on live state when it is taken back (P2).
- A real file's checks that need 3ds Max (scripts blocked, asset checks) wait for the workstation's background 3ds Max;
  the world's own stand-in files pass them once a scene is attached, as in the sample.
- A file filed by hand from the world's list stays offered after it is filed (as in the sample); a real file in the
  drop folder is moved into the Holding Folder.
- `require_project_route` refuses an outside Source on an NDA Project. The area's own methods take no Project (the
  Library is the studio's), so they never name one.
- A discarded or filed item's folder leaves the Holding Folder with it.
"""

from __future__ import annotations

import logging
import re
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable

from ..core.rules import nda_reason
from ..core.text import js_string, js_trim, js_truthy
from ..errors import UNDEFINED
from ..library.catalog_world import Incoming, area_state, catalog_for
from ..library.holding import (
    ASSET_CHECK,
    NEEDS_MAX,
    FileFindings,
    decide,
    is_max_scene,
    kind_check,
    overall,
    read_entry,
    starting_checks,
)
from ..library.scanners import SampleScanner
from ..registry import LOAD_ORDER, on_load, rpc

if TYPE_CHECKING:
    from ..kernel import GuardKernel

log = logging.getLogger("sthyra_guard")

UNKNOWN_SOURCE = "This address is not a Source Sthyra OS knows. Download it yourself, then file it by hand."
NO_RECORD = {
    "route": "Not recorded",
    "licence": "Not recorded",
    "account": None,
    "termsReadAt": None,
    "whyThisClass": "Not recorded",
    "hosts": [],
    "fetches": "by-a-person",
}


# ---------------------------------------------------------------- reading a pasted address
def host_of(address: str) -> str | None:
    """The host of a pasted address, typed with or without a scheme: lower case, without credentials, port, a leading
    "www." or a trailing dot. None when there is no host to read."""
    rest = js_trim(address).lower()
    rest = re.sub(r"\A[a-z][a-z0-9+.-]*://", "", rest)
    rest = re.sub(r"\A//", "", rest)
    rest = re.split(r"[/?#\\]", rest)[0]
    at = rest.rfind("@")
    if at >= 0:
        rest = rest[at + 1 :]
    rest = re.sub(r":[0-9]*\Z", "", rest)
    rest = re.sub(r"\.+\Z", "", rest)
    if rest.startswith("www."):
        rest = rest[4:]
    return rest if re.fullmatch(r"[a-z0-9.-]+", rest) and "." in rest else None


_HEX = "0123456789abcdefABCDEF"


def decode_uri_component(segment: str) -> str:
    """JavaScript's `decodeURIComponent`: raises ValueError where it throws (a broken escape, bytes that are not UTF-8)."""
    out: list[str] = []
    pending = bytearray()
    i = 0
    while i < len(segment):
        char = segment[i]
        if char == "%":
            pair = segment[i + 1 : i + 3]
            if len(pair) != 2 or pair[0] not in _HEX or pair[1] not in _HEX:
                raise ValueError("broken escape")
            pending.append(int(pair, 16))
            i += 3
            continue
        if pending:
            out.append(pending.decode("utf-8"))
            pending.clear()
        out.append(char)
        i += 1
    if pending:
        out.append(pending.decode("utf-8"))
    return "".join(out)


def decode_or_raw(segment: str) -> str:
    """A segment with its escapes read, or as typed when an escape is broken ("oak_100%")."""
    try:
        return decode_uri_component(segment)
    except (ValueError, UnicodeDecodeError):
        return segment


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def names_in(address: str) -> list[str]:
    """The parts of an address after the host that may name the asset: path segments (last first) and query values."""
    rest = re.sub(r"\A[a-z][a-z0-9+.-]*://", "", js_trim(address), flags=re.IGNORECASE)
    slash = re.search(r"[/?#]", rest)
    if slash is None:
        return []
    tail = rest[slash.start() :]
    pieces = tail.split("#")[0].split("?")
    path_part = pieces[0]
    query = pieces[1] if len(pieces) > 1 else ""
    segments = [s for s in path_part.split("/") if s]
    values = [(pair.split("=") + [""])[1] if "=" in pair else "" for pair in query.split("&")]
    found = [decode_or_raw(s) for s in [*reversed(segments), *values]]
    return [s for s in found if len(_squash(s)) >= 4]


# ---------------------------------------------------------------- Sources
def connector_of(k: GuardKernel, source_id: Any) -> dict[str, Any]:
    connector = next((c for c in k.state["connectors"] if c["id"] == source_id and c.get("sourceClass") is not None), None)
    if connector is None:
        k.fail("not-found", f"There is no Source {js_string(source_id)}.")
    return connector  # type: ignore[return-value]


def detail_of(k: GuardKernel, connector: dict[str, Any]) -> dict[str, Any]:
    extra = area_state(k)["extras"].get(connector["id"]) or NO_RECORD
    return {
        "id": connector["id"],
        "name": connector["name"],
        "sourceClass": connector["sourceClass"],
        "state": "signed-out" if connector["state"] == "not-connected" else connector["state"],
        "stateText": connector["stateText"],
        "itemCount": sum(1 for i in k.state["library"] if i.get("sourceId") == connector["id"]),
        **extra,
    }


def fetch_problem(connector: dict[str, Any]) -> tuple[str, str] | None:
    """Whether a program may fetch from this Source now; the Guard's refusal when it may not (ADR-0009)."""
    if connector.get("sourceClass") == "by-hand" or connector.get("state") == "waiting-written-answer":
        return (
            "no-official-route",
            f"{connector['name']} has no official route for programs. Download it yourself, then file it by hand.",
        )
    if connector.get("sourceClass") == "account" and connector.get("state") != "signed-in":
        return ("connector-unavailable", f"{connector['name']} is signed out. Sign in from the Hub, then ask again.")
    return None


def require_fetch(k: GuardKernel, connector: dict[str, Any], artist_present: Any) -> None:
    problem = fetch_problem(connector)
    if problem:
        k.fail(*problem)
    if connector.get("sourceClass") == "account":
        if artist_present is not True:
            k.fail(
                "artist-must-be-present",
                f"{connector['name']} is an Account Source: one asset at a time, with you present. Say you are here and that this is the one asset you want.",
            )
        waiting = next((h for h in k.state["holding"] if h.get("sourceId") == connector["id"] and h["state"] == "checking"), None)
        if waiting is not None:
            k.fail(
                "one-at-a-time",
                f"{waiting['fileName']} from {connector['name']} is still being checked. {connector['name']} gives one asset at a time; ask again when its checks finish.",
            )


def require_project_route(k: GuardKernel, connector: dict[str, Any], project_id: str | None) -> None:
    """NDA, enforced in the Guard: on an NDA Project an outside Source that is not available on NDA is refused."""
    if project_id is None:
        return
    project = k.project(project_id)
    if project.get("setting") == "nda" and not connector.get("availableOnNda"):
        k.fail("nda", nda_reason(project["name"], connector["name"]))


def _artist(options: Any) -> Any:
    return options.get("artistPresent") if isinstance(options, dict) else None


def result_view(k: GuardKernel, r: dict[str, Any]) -> dict[str, Any]:
    in_library = bool(r.get("seededInLibrary")) or any(
        i.get("sourceId") == r["sourceId"] and (i["name"] == r["name"] or (r.get("fileName") is not None and i["name"] == r["fileName"]))
        for i in k.state["library"]
    )
    return {
        "id": r["id"],
        "sourceId": r["sourceId"],
        "name": r["name"],
        "kind": r["kind"],
        "media": r.get("media"),
        "licence": r["licence"],
        "detail": r["detail"],
        "sizeBytes": r["sizeBytes"],
        "inLibrary": in_library,
    }


def source_for_host(k: GuardKernel, host: str) -> dict[str, Any] | None:
    extras = area_state(k)["extras"]
    for connector in k.state["connectors"]:
        if connector.get("sourceClass") is None:
            continue
        hosts = (extras.get(connector["id"]) or {}).get("hosts") or []
        if any(host == h or host.endswith(f".{h}") for h in hosts):
            return connector
    return None


def read_link(k: GuardKernel, address: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    trimmed = js_trim(address)
    if not trimmed:
        k.fail("invalid-input", "Paste an address first.")
    host = host_of(trimmed)
    connector = source_for_host(k, host) if host else None
    if connector is None:
        return (
            {"address": trimmed, "sourceId": None, "sourceName": None, "sourceClass": None, "allowed": False, "reason": UNKNOWN_SOURCE},
            None,
        )
    problem = fetch_problem(connector)
    if problem:
        reason = problem[1]
    elif connector["sourceClass"] == "open":
        reason = f"{connector['name']} is an Open Source. Sthyra OS may fetch this by itself, into the Holding Folder."
    else:
        reason = f"{connector['name']} is an Account Source. Sthyra OS fetches it on the studio's account, one asset at a time, with you present."
    check = {
        "address": trimmed,
        "sourceId": connector["id"],
        "sourceName": connector["name"],
        "sourceClass": connector["sourceClass"],
        "allowed": problem is None,
        "reason": reason,
    }
    return check, connector


# ---------------------------------------------------------------- the Holding Folder's checks
def max_connected(k: GuardKernel) -> bool:
    if not k.state["maxRunning"]:
        return False
    projects = {p["id"]: p for p in k.state["projects"]}
    return any(
        w.get("attachedToProjectId") is not None
        and w.get("state") == "connected"
        and js_truthy((projects.get(w["attachedToProjectId"]) or {}).get("attachedScene"))
        for w in k.state["maxWindows"]
    )


def _snapshot(k: GuardKernel, holding_id: str) -> tuple[Path, str, str, Any, bool] | None:
    """What reading an item's file needs: (entry, file name, kind, scanner, inspect). None when it is gone."""
    item = next((h for h in k.state["holding"] if h["id"] == holding_id), None)
    made = area_state(k)["made"].get(holding_id)
    if item is None or made is None:
        return None
    catalog = catalog_for(k)
    entry_name = made.get("entry") or made["fileName"]
    scanner = SampleScanner() if made.get("standIn", True) else catalog.scanner(k)
    return catalog.holding(k).entry(holding_id, entry_name), made["fileName"], item["kind"], scanner, bool(made.get("inspect"))


def settle(k: GuardKernel, holding_id: str, findings: FileFindings | None = None) -> None:
    """Runs every check that can run now (the sample's `settle`). A scene file's checks wait for 3ds Max."""
    area = area_state(k)
    item = next((h for h in k.state["holding"] if h["id"] == holding_id), None)
    made = area["made"].get(holding_id)
    if item is None or made is None:
        return
    if findings is None:
        snap = _snapshot(k, holding_id)
        if snap is None:
            return
        entry, file_name, kind, scanner, inspect = snap
        findings = read_entry(entry, file_name, kind, scanner, inspect=inspect)
    if made.get("inspect") and findings.facts is not None:
        area["facts"][holding_id] = findings.facts
    facts = area["facts"].get(holding_id) or []
    item["checks"] = decide(
        item["checks"],
        findings,
        facts,
        file_name=made["fileName"],
        connected=max_connected(k),
        stand_in=bool(made.get("standIn", True)),
    )
    item["state"] = overall(item["checks"])
    made["settled"] = True
    k.store.emit(["library"])


def _settle_later(k: GuardKernel, holding_id: str, delay_s: float) -> None:
    """Runs the checks in a thread of their own: the file is read and scanned with the lock let go, then the checks
    are decided on the state as it is when the lock is taken again (P2: the item may have been discarded meanwhile)."""

    def run() -> None:
        try:
            with k.lock:
                snap = _snapshot(k, holding_id)
            if snap is None:
                return
            entry, file_name, kind, scanner, inspect = snap
            findings = read_entry(entry, file_name, kind, scanner, inspect=inspect)
            with k.lock:
                if _snapshot(k, holding_id) is None:
                    return
                settle(k, holding_id, findings)
                if k.config.data_dir.is_dir():
                    k.persist()
        except Exception as error:  # noqa: BLE001 - checks that cannot run leave the item checking, never the Guard down
            log.warning("holding checks did not finish: %s", type(error).__name__)

    timer = threading.Timer(delay_s, run)
    timer.daemon = True
    timer.start()


def schedule_settle(k: GuardKernel, holding_id: str, delay_ms: float) -> None:
    made = area_state(k)["made"].get(holding_id) or {}
    slow = not made.get("standIn", True) and catalog_for(k).scanner(k).slow
    if delay_ms > 0 or slow:
        _settle_later(k, holding_id, max(0.0, float(delay_ms)) / 1000)
    else:
        settle(k, holding_id)


def resume_waiting(k: GuardKernel) -> None:
    """A checking item whose checks waited on 3ds Max runs them once a scene is attached."""
    if not max_connected(k):
        return
    for holding_id, made in list(area_state(k)["made"].items()):
        item = next((h for h in k.state["holding"] if h["id"] == holding_id), None)
        if (
            made.get("settled")
            and item is not None
            and item["state"] == "checking"
            and any(c["state"] == "waiting" and c.get("detail") == NEEDS_MAX for c in item["checks"])
        ):
            schedule_settle(k, holding_id, 0)


def _arrive(k: GuardKernel, fetch: Callable[[Path], Incoming], recheck: Callable[[], None]) -> tuple[Path, Incoming]:
    """Fetches into a fresh staging folder beside the Holding Folder. After a fetch that let the lock go, what allowed
    it is checked again (P2); a refusal leaves nothing behind."""
    catalog = catalog_for(k)
    holding = catalog.holding(k)
    staging = holding.staging()
    try:
        incoming = fetch(staging)
        if catalog.slow:
            recheck()
    except BaseException:
        holding.drop_staging(staging)
        raise
    return staging, incoming


def receive(
    k: GuardKernel,
    staging: Path,
    incoming: Incoming,
    *,
    kind: str,
    source_id: str,
    source_name: str,
    origin: str,
    licence_note: dict[str, Any],
) -> dict[str, Any]:
    """A new Holding item for a file that has arrived: its own folder, its checks started, its Licence Note."""
    catalog = catalog_for(k)
    holding = catalog.holding(k)
    area = area_state(k)
    holding_id = k.store.next_id("other", "hold")
    try:
        placed = holding.place(holding_id, incoming.entry)
    finally:
        holding.drop_staging(staging)
    item = {
        "id": holding_id,
        "fileName": incoming.file_name,
        "sourceId": source_id,
        "sourceName": source_name,
        "arrivedAt": k.now(),
        "sizeBytes": incoming.size_bytes,
        "kind": kind,
        "checks": starting_checks(incoming.file_name, kind),
        "state": "checking",
        "licenceNote": licence_note,
        "origin": origin,
    }
    k.state["holding"].insert(0, item)
    area["facts"][holding_id] = list(incoming.facts or [])
    made: dict[str, Any] = {
        "fileName": incoming.file_name,
        "settled": False,
        "entry": placed.name,
        "standIn": incoming.stand_in,
        "inspect": incoming.facts is None,
    }
    for name, value in (("title", incoming.title), ("sourceUrl", incoming.source_url), ("author", incoming.author), ("media", incoming.media)):
        if value is not None:
            made[name] = value
    area["made"][holding_id] = made
    schedule_settle(k, holding_id, k.apply_step_ms)
    k.store.emit(["library"])
    return item


def _account_of(k: GuardKernel, connector: dict[str, Any]) -> str | None:
    if connector.get("sourceClass") != "account":
        return None
    return (area_state(k)["extras"].get(connector["id"]) or {}).get("account")


def holding_of(k: GuardKernel, holding_id: Any) -> dict[str, Any]:
    item = next((h for h in k.state["holding"] if h["id"] == holding_id), None)
    if item is None:
        k.fail("not-found", f"There is no Holding Folder item {js_string(holding_id)}.")
    return item  # type: ignore[return-value]


def needs_max(item: dict[str, Any], name: str) -> bool:
    return name.startswith("Opened with") or name == "Polygon count" or (name == ASSET_CHECK and is_max_scene(item["fileName"]))


def facts_visible(k: GuardKernel, item: dict[str, Any]) -> bool:
    if item["id"] not in area_state(k)["made"]:
        return True
    own = next((c for c in item["checks"] if c["name"] == kind_check(item["kind"])), None)
    return own is not None and own["state"] == "passed"


# ---------------------------------------------------------------- methods
@rpc("library.source")
def library_source(k: GuardKernel, source_id: Any) -> Any:
    return k.reply(lambda: detail_of(k, connector_of(k, source_id)))


@rpc("library.searchSource")
def library_search_source(k: GuardKernel, source_id: Any, text: Any) -> Any:
    def answer() -> Any:
        connector = connector_of(k, source_id)
        problem = fetch_problem(connector)
        if problem:
            k.fail(*problem)
        words = [w for w in re.split(r"\s+", js_trim(text).lower()) if w]
        return [result_view(k, r) for r in catalog_for(k).search(k, connector, words)]

    return k.reply(answer)


@rpc("library.download")
def library_download(k: GuardKernel, result_id: Any, options: Any = None) -> Any:
    def answer() -> Any:
        result = next((r for r in area_state(k)["results"] if r["id"] == result_id), None)
        if result is None:
            k.fail("not-found", f"There is no search result {js_string(result_id)}.")
        connector = connector_of(k, result["sourceId"])
        artist = _artist(options)
        require_fetch(k, connector, artist)
        catalog = catalog_for(k)
        staging, incoming = _arrive(
            k,
            lambda staging: catalog.fetch(k, connector, result, staging),
            lambda: require_fetch(k, connector_of(k, result["sourceId"]), artist),
        )
        return receive(
            k,
            staging,
            incoming,
            kind=incoming.kind,
            source_id=connector["id"],
            source_name=connector["name"],
            origin="one-at-a-time" if connector["sourceClass"] == "account" else "by-itself",
            licence_note={"source": connector["name"], "licence": incoming.licence, "account": _account_of(k, connector), "date": k.now()},
        )

    return k.reply(answer)


@rpc("library.checkLink")
def library_check_link(k: GuardKernel, address: Any) -> Any:
    return k.reply(lambda: read_link(k, address)[0])


@rpc("library.fetchLink")
def library_fetch_link(k: GuardKernel, address: Any, options: Any = None) -> Any:
    def answer() -> Any:
        _, connector = read_link(k, address)
        if connector is None:
            k.fail("unknown-source", UNKNOWN_SOURCE)
        artist = _artist(options)
        require_fetch(k, connector, artist)
        names = names_in(address)
        catalog = catalog_for(k)
        staging, incoming = _arrive(
            k,
            lambda staging: catalog.fetch_link(k, connector, js_trim(address), names, staging),
            lambda: require_fetch(k, connector_of(k, connector["id"]), artist),
        )
        return receive(
            k,
            staging,
            incoming,
            kind=incoming.kind,
            source_id=connector["id"],
            source_name=connector["name"],
            origin="pasted-link",
            licence_note={"source": connector["name"], "licence": incoming.licence, "account": _account_of(k, connector), "date": k.now()},
        )

    return k.reply(answer)


@rpc("library.byHandFiles")
def library_by_hand_files(k: GuardKernel) -> Any:
    return k.reply(
        lambda: [{"fileName": f["fileName"], "sizeBytes": f["sizeBytes"], "kind": f["kind"]} for f in catalog_for(k).by_hand_files(k)]
    )


@rpc("library.fileByHand")
def library_file_by_hand(k: GuardKernel, input: Any) -> Any:
    def answer() -> Any:
        catalog = catalog_for(k)
        file = next((f for f in catalog.by_hand_files(k) if f["fileName"] == input.get("fileName")), None)
        if file is None:
            k.fail("invalid-input", "Choose a downloaded file first.")
        licence = js_trim(input["licence"])
        if not licence:
            k.fail("invalid-input", "Write the licence the file came with.")
        if js_truthy(input.get("sourceId")):
            connector = next((c for c in k.state["connectors"] if c["id"] == input["sourceId"] and c.get("sourceClass") is not None), None)
            if connector is None:
                k.fail("invalid-input", "Choose a Source from the list, or name another Source.")
            source_id, source_name = connector["id"], connector["name"]
        else:
            other = input.get("otherSourceName")
            other = js_trim(other) if other is not None else ""
            if not other:
                k.fail("invalid-input", "Say where the file came from: choose a Source, or name another Source.")
            source_id, source_name = "other", other
        given = input.get("account")
        account = (js_trim(given) or None) if given is not None else None
        staging, incoming = _arrive(k, lambda staging: catalog.take_by_hand(k, file, staging), lambda: None)
        return receive(
            k,
            staging,
            incoming,
            kind=input["kind"],
            source_id=source_id,
            source_name=source_name,
            origin="by-hand",
            licence_note={"source": source_name, "licence": licence, "account": account, "date": k.now()},
        )

    return k.reply(answer)


@rpc("library.holdingItem")
def library_holding_item(k: GuardKernel, holding_id: Any) -> Any:
    def answer() -> Any:
        resume_waiting(k)
        item = holding_of(k, holding_id)
        connected = max_connected(k)
        made = item["id"] in area_state(k)["made"]
        detail = []
        for check in item["checks"]:
            max_needed = needs_max(item, check["name"])
            waits_for_max = max_needed and check["state"] == "waiting" and not connected and made
            detail.append(
                {"name": check["name"], "state": check["state"], "detail": NEEDS_MAX if waits_for_max else check["detail"], "needsMax": max_needed}
            )
        facts = (area_state(k)["facts"].get(item["id"]) or []) if facts_visible(k, item) else []
        return {**item, "facts": facts, "checkDetail": detail}

    return k.reply(answer)


@rpc("library.setHoldingLicenceNote")
def library_set_holding_licence_note(k: GuardKernel, holding_id: Any, note: Any) -> Any:
    def answer() -> Any:
        item = holding_of(k, holding_id)
        account = note.get("account")
        item["licenceNote"] = {
            "source": js_trim(note["source"]),
            "licence": js_trim(note["licence"]),
            "account": (js_trim(account) or None) if account is not None else None,
            "date": note.get("date") if js_truthy(note.get("date")) else k.now(),
        }
        k.store.emit(["library"])
        return item

    return k.reply(answer)


@rpc("library.folders")
def library_folders(k: GuardKernel) -> Any:
    return k.reply(lambda: catalog_for(k).folders(k))


@rpc("library.linkFolder")
def library_link_folder(k: GuardKernel, path: Any) -> Any:
    def answer() -> Any:
        trimmed = js_trim(path)
        if not trimmed:
            k.fail("invalid-input", "Choose a folder to link.")
        catalog = catalog_for(k)
        if any(js_string(f["path"]).lower() == trimmed.lower() for f in catalog.folders(k)):
            k.fail("invalid-state", f"{trimmed} is already linked.")
        folder = catalog.link(k, trimmed)
        k.store.emit(["library"])
        return folder

    return k.reply(answer)


@rpc("library.unlinkFolder")
def library_unlink_folder(k: GuardKernel, folder_id: Any) -> Any:
    def answer() -> Any:
        if not catalog_for(k).unlink(k, folder_id):
            k.fail("not-found", f"There is no linked folder {js_string(folder_id)}.")
        k.store.emit(["library"])
        return UNDEFINED

    return k.reply(answer)


# ---------------------------------------------------------------- when the Guard is assembled
def _prune(k: GuardKernel) -> None:
    """A discarded or filed item leaves the Holding Folder with its folder, and the area forgets the file it held."""
    keep = {h["id"] for h in k.state["holding"]}
    catalog_for(k).holding(k).prune(keep)
    made = area_state(k)["made"]
    for holding_id in [i for i in made if i not in keep]:
        made.pop(holding_id, None)
        area_state(k)["facts"].pop(holding_id, None)


@on_load(LOAD_ORDER["librarySources"])
def library_sources_on_load(k: GuardKernel) -> None:
    area_state(k)

    def listen(event: dict[str, Any]) -> None:
        topic = event.get("topic")
        if topic == "max":
            with k.lock:
                resume_waiting(k)
        elif topic == "library":
            with k.lock:
                _prune(k)

    k.store.subscribe(listen)
    _prune(k)


__all__ = [
    "UNKNOWN_SOURCE",
    "decode_uri_component",
    "fetch_problem",
    "host_of",
    "max_connected",
    "names_in",
    "read_link",
    "receive",
    "require_fetch",
    "require_project_route",
    "resume_waiting",
    "settle",
]
