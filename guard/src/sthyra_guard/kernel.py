"""The kernel of the Guard: a port of app/src/guard/sample/kernel.ts, every Kernel and Core member, on the stores.

One GuardKernel per world (a test world, or the one Guard of `serve`); nothing here is kept at module level.
A handler gets the kernel as `k` and reads the state as the sample does (`k.state["changes"]`); anything that does
work in the scene goes through `k.submit`. Names are the sample's in snake case.

Concurrency: every handler runs in a worker thread holding `k.lock`, a re-entrant lock. `k.unlocked()` lets it go
for a long wait on 3ds Max; a handler checks again what its decision rests on after it holds the lock again (P2).

Departures from kernel.ts, each because real infrastructure replaces sample state:
- `reply` answers at once: the sample's `latencyMs` is not imitated (`latency_ms` is 0).
- `wait(ms)` lets the lock go while it sleeps.
- `submit` and `quote` are installed by core/submit.py when the Guard is loaded (`install_submit`, `install_quote`).
- The scene is read through the Max link for the Project's attached window (`objects.list`, `object.details`),
  merged with the Locked Set file; while 3ds Max cannot be reached, the last scene read stands. `add_objects`
  takes the ids from the counter as the sample does, then hands the objects to `scene_writer` when one is installed.
- `max_refresher`, when installed, brings the Max windows in the state up to date before a connection is read.
"""

from __future__ import annotations

import threading
import time
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Iterator

from . import registry
from .clock import Clock, month_of
from .config import GuardConfig
from .errors import GuardError
from .jsonio import clone, js_string
from .maxlink.protocol import OBJECTS_PAGE, MaxLink
from .state import Store

if TYPE_CHECKING:
    from .storage import Stores
    from .storage.state_files import StateFiles

SubmitHook = Callable[["GuardKernel", dict[str, Any]], dict[str, Any]]
QuoteHook = Callable[["GuardKernel", dict[str, Any]], dict[str, Any]]
SceneWriter = Callable[["GuardKernel", str, list[dict[str, Any]]], list[dict[str, Any]]]


class KernelLock:
    """A re-entrant lock that can be let go completely for a while (`unlocked`) by the thread holding it."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._local = threading.local()

    @property
    def depth(self) -> int:
        return getattr(self._local, "depth", 0)

    def __enter__(self) -> KernelLock:
        self._lock.acquire()
        self._local.depth = self.depth + 1
        return self

    def __exit__(self, *exc: object) -> None:
        self._local.depth = self.depth - 1
        self._lock.release()

    def held(self) -> bool:
        return self.depth > 0

    @contextmanager
    def unlocked(self) -> Iterator[None]:
        depth = self.depth
        for _ in range(depth):
            self._lock.release()
        self._local.depth = 0
        try:
            yield
        finally:
            for _ in range(depth):
                self._lock.acquire()
            self._local.depth = depth


class _Task:
    """`k.task`: add and update Tasks."""

    def __init__(self, k: GuardKernel) -> None:
        self._k = k

    def add(self, input: dict[str, Any]) -> dict[str, Any]:
        k = self._k
        task = {
            "id": k.store.next_id("other", "task"),
            "projectId": input["projectId"],
            "title": input["title"],
            "role": input.get("role"),
            "state": _default(input.get("state"), "waiting"),
            "progress": input.get("progress"),
            "startedAt": k.now(),
            "detail": input.get("detail"),
            "link": input.get("link"),
        }
        if task["detail"] is None:
            del task["detail"]
        k.state["tasks"].insert(0, task)
        link = task["link"]
        if isinstance(link, dict) and link.get("kind") == "change":
            k.state["taskChange"][task["id"]] = link["id"]
        k.store.emit(["tasks"], input["projectId"])
        return task

    def update(self, id: str, patch: dict[str, Any]) -> dict[str, Any]:
        k = self._k
        task = next((t for t in k.state["tasks"] if t["id"] == id), None)
        if task is None:
            k.fail("not-found", f"There is no Task {js_string(id)}.")
        task.update(patch)
        k.store.emit(["tasks"], task["projectId"])
        return task


class _Member:
    def __init__(self, k: GuardKernel, member: str) -> None:
        self._k = k
        self._member = member

    def __getattr__(self, method: str) -> Callable[..., Any]:
        if method.startswith("_"):
            raise AttributeError(method)
        name = f"{self._member}.{method}"
        return lambda *args: self._k.call(name, list(args))


class GuardFacade:
    """`k.guard()`: another area's public methods, called from inside a method (`k.guard().library.folders()`)."""

    def __init__(self, k: GuardKernel) -> None:
        self._k = k

    def __getattr__(self, member: str) -> _Member:
        if member.startswith("_"):
            raise AttributeError(member)
        return _Member(self._k, member)


def _default(value: Any, fallback: Any) -> Any:
    """`value ?? fallback`."""
    return fallback if value is None else value


class GuardKernel:
    def __init__(
        self,
        *,
        config: GuardConfig,
        stores: Stores,
        state_files: StateFiles,
        state: dict[str, Any],
        history: dict[str, list[dict[str, Any]]],
        clock: Clock,
        options: dict[str, Any] | None = None,
        max_link: MaxLink | None = None,
    ) -> None:
        self.config = config
        self.stores = stores
        self.state_files = state_files
        self.state = state
        self.options: dict[str, Any] = dict(options or {})
        self._clock = clock
        self.store = Store(state, stores.history, clock, history=history, seat_id=self._seat_id)
        self.lock = KernelLock()
        self.latency_ms = 0
        self.apply_step_ms: int = _default(self.options.get("applyStepMs"), 700)
        self.max_link: MaxLink | None = max_link
        self.max_refresher: Callable[[GuardKernel], None] | None = None
        self.scene_writer: SceneWriter | None = None
        self.task = _Task(self)
        # Every registered scripted request, in the order registered: {"group", "request"}.
        self.registered: list[dict[str, Any]] = []
        # onRan callbacks of Quotes made through `quote`. Kept in memory only: a callback is code.
        self.quote_ran: dict[str, Callable[[dict[str, Any]], None]] = {}
        # Pictures a Look made, by (project id, file name), for the MCP picture rule (T7 fills it, T9 reads it).
        self.pictures: dict[tuple[str, str], Path] = {}
        # Per-Guard values a ported area keeps in memory, as the sample's closures do.
        self.runtime: dict[str, Any] = {}
        # True when this Guard was loaded from a world written just now (POST /_test/worlds or a first start).
        self.world_created = False
        self._change_listeners: list[Callable[[dict[str, Any]], None]] = []
        self._quote_listeners: list[Callable[[dict[str, Any]], None]] = []
        self._submit: SubmitHook | None = None
        self._quote: QuoteHook | None = None
        self._scene_cache: dict[str, list[dict[str, Any]]] = {}
        state.setdefault("lockedObjects", {})
        state.setdefault("quoteSendsPicture", {})
        state.setdefault("quoteAction", {})

    # ------------------------------------------------------------------ calling methods
    @property
    def fail_areas(self) -> list[str]:
        return list(self.options.get("failAreas") or [])

    def call(self, name: str, args: list[Any]) -> Any:
        """Runs the handler bound to `name` under the lock: what `/rpc` and `k.guard()` both do."""
        member = name.split(".", 1)[0]
        if member != "tools" and member in self.fail_areas:
            raise GuardError("invalid-state", "The Guard did not answer.")
        found = registry.binding(name)
        if found is None:
            raise GuardError("not-found", "The Guard has no such method.")
        with self.lock:
            return found.fn(self, *args)

    def guard(self) -> GuardFacade:
        return GuardFacade(self)

    def persist(self) -> None:
        """Writes the state back to disk: only the files whose text changed."""
        with self.lock:
            self.state_files.save(self.state, month_of(self.now()))

    @contextmanager
    def unlocked(self) -> Iterator[None]:
        with self.lock.unlocked():
            yield

    def subscribe(self, listener: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        return self.store.subscribe(listener)

    def describe_clock(self) -> dict[str, object]:
        return self._clock.describe()

    def applying(self) -> bool:
        """Whether this process is writing a Change to 3ds Max now (the claims core/apply.py keeps in `apply.live`).
        A Change left `applying` by a Guard that stopped, or waiting for 3ds Max to come back, is not a write in
        progress: its entry is on disk, so the Guard may stop and settle it when it starts again."""
        live = self.runtime.get("apply.live") or set()
        return any(c.get("state") == "applying" and c.get("id") in live for c in self.state["changes"])

    def _seat_id(self) -> str:
        seats = self.state["seats"]
        seat = next((s for s in seats if s.get("current")), seats[0] if seats else None)
        return seat["id"] if seat else "seat-01"

    # ------------------------------------------------------------------ Kernel
    def now(self) -> str:
        return self.store.now_iso()

    def now_ms(self) -> int:
        return self._clock.now_ms()

    def clock(self) -> datetime:
        return datetime(1970, 1, 1, tzinfo=UTC) + timedelta(milliseconds=self._clock.now_ms())

    def reply(self, fn: Callable[[], Any]) -> Any:
        """Runs `fn` and answers a copy. Every public method answers through it."""
        return clone(fn())

    def wait(self, ms: float) -> None:
        if ms > 0:
            with self.unlocked():
                time.sleep(ms / 1000)

    def fail(self, code: str, message: str, details: dict[str, Any] | None = None) -> Any:
        raise GuardError(code, message, details)

    def person(self) -> dict[str, Any]:
        seats = self.state["seats"]
        return next((s for s in seats if s.get("current")), seats[0])["person"]

    def project(self, id: str) -> dict[str, Any]:
        found = next((p for p in self.state["projects"] if p["id"] == id), None)
        if found is None:
            self.fail("not-found", f"There is no Project with the id {js_string(id)}.")
        return found

    def require_not_archived(self, project_id: str) -> dict[str, Any]:
        from .core.rules import project_archived_reason

        p = self.project(project_id)
        if p.get("archived"):
            self.fail("project-archived", project_archived_reason(p["name"]))
        return p

    def require_max(self, project_id: str) -> None:
        problem = self.max_problem(project_id)
        if problem:
            self.fail("max-unavailable", problem["reason"], {"refusalCode": problem["code"]})

    def objects(self, project_id: str) -> list[dict[str, Any]]:
        """The Project's scene table, live: read through the Max link, with the Locked Set file's marks."""
        locked = self.state["lockedObjects"].get(project_id, {})
        return [self._scene_object(project_id, row, locked) for row in self._scene_rows(project_id)]

    def submit(self, request: dict[str, Any]) -> dict[str, Any]:
        """The very path `tools.submit` takes. Call it inside a handler."""
        if self._submit is None:
            raise RuntimeError("core/submit.py installs the submit path when the Guard is loaded")
        return self._submit(self, request)

    def quote(self, input: dict[str, Any]) -> dict[str, Any]:
        """Builds a Quote under the NDA, Connector and cap rules; `onRan` runs when it is accepted."""
        if self._quote is None:
            raise RuntimeError("core/submit.py installs the Quote path when the Guard is loaded")
        return self._quote(self, input)

    def install_submit(self, hook: SubmitHook) -> None:
        self._submit = hook

    def install_quote(self, hook: QuoteHook) -> None:
        self._quote = hook

    def say(self, project_id: str, author: dict[str, Any], blocks: list[dict[str, Any]]) -> dict[str, Any]:
        message = {
            "id": self.store.next_id("message", "msg"),
            "projectId": project_id,
            "at": self.now(),
            "author": author,
            "blocks": blocks,
        }
        self.state["messages"].append(message)
        self.store.emit(["conversation"], project_id)
        return message

    def touch(self, project_id: str, text: str) -> None:
        p = next((x for x in self.state["projects"] if x["id"] == project_id), None)
        if p is None:
            return
        p["lastActivityAt"] = self.now()
        p["lastActivityText"] = text
        self.store.emit(["projects"], project_id)

    def on_change(self, listener: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        self._change_listeners.append(listener)
        return lambda: self._change_listeners.remove(listener) if listener in self._change_listeners else None

    def on_quote(self, listener: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        self._quote_listeners.append(listener)
        return lambda: self._quote_listeners.remove(listener) if listener in self._quote_listeners else None

    def register_requests(self, group: str, requests: list[Any]) -> None:
        """Adds scripted requests under a group. Each has `id`, `projectId`, `label`, `role` (optional) and `run`."""
        for request in requests:
            self.registered.append({"group": group, "request": request})

    def change(self, id: str) -> dict[str, Any]:
        found = next((c for c in self.state["changes"] if c["id"] == id), None)
        if found is None:
            self.fail("not-found", f"There is no Change {js_string(id)}.")
        return found

    def quote_of(self, id: str) -> dict[str, Any]:
        found = next((q for q in self.state["quotes"] if q["id"] == id), None)
        if found is None:
            self.fail("not-found", f"There is no Quote {js_string(id)}.")
        return found

    def session(self, project_id: str) -> dict[str, Any]:
        found = next((s for s in self.state["sessions"] if s["projectId"] == project_id), None)
        if found is None:
            found = {
                "id": self.store.next_id("other", "session"),
                "projectId": project_id,
                "startedAt": self.now(),
                "recoveryPoint": None,
                "standingApprovals": [],
                "state": "active",
                "recoveryPointId": None,
            }
            self.state["sessions"].append(found)
        return found

    def area(self, name: str, init: Callable[[], Any]) -> Any:
        """An area's own data, made on first use."""
        if name not in self.state["areas"]:
            self.state["areas"][name] = init()
        return self.state["areas"][name]

    def add_objects(self, project_id: str, objects: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Adds objects to a Project's scene (an Add) and answers them."""
        self.require_not_archived(project_id)
        added: list[dict[str, Any]] = []
        for o in objects:
            object_id = self.store.next_id("other", "obj")
            added.append(
                {
                    "id": object_id,
                    "projectId": project_id,
                    "name": o["name"],
                    "layer": o["layer"],
                    "locked": False,
                    "kind": _default(o.get("kind"), "geometry"),
                    "origin": _default(o.get("origin"), "merged-asset"),
                    "fingerprint": None,
                    "props": {
                        "Material": _default(o.get("material"), "None"),
                        "Layer": o["layer"],
                        "Position": "0, 0, 0",
                        "Rotation": "0, 0, 0",
                        "Scale": "100, 100, 100",
                        **(o.get("props") or {}),
                    },
                }
            )
        if self.scene_writer is not None:
            added = self.scene_writer(self, project_id, added)
        else:
            self._scene_cache.setdefault(project_id, []).extend(_row_of(o) for o in added)
        for o in added:
            self.record_scene_edit({"projectId": project_id, "kind": "add", "objectId": o["id"]})
        p = self.project(project_id)
        if p.get("objectCount") is not None:
            p["objectCount"] += len(added)
        # The attached window's count follows, so attaching the same scene again keeps the counts in step.
        window = next((w for w in self.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)
        if window is not None:
            window["objectCount"] = window.get("objectCount", 0) + len(added)
        self.store.emit(["scene", "projects"], project_id)
        return added

    def quote_sends_picture_out(self, quote_id: str) -> bool:
        return self.quote_sends_picture.get(quote_id) is True

    # ------------------------------------------------------------------ Core
    @property
    def quote_sends_picture(self) -> dict[str, bool]:
        """Quotes whose step sends a picture out, so acceptance can check NDA again with the same facts."""
        return self.state["quoteSendsPicture"]

    @property
    def quote_action(self) -> dict[str, str]:
        """The Extension Command each Quote was made for, so acceptance can check the Extension again."""
        return self.state["quoteAction"]

    def notify_change(self, change: dict[str, Any]) -> None:
        for listener in list(self._change_listeners):
            listener(change)

    def notify_quote(self, quote: dict[str, Any]) -> None:
        for listener in list(self._quote_listeners):
            listener(quote)

    def record_scene_edit(self, edit: dict[str, Any]) -> None:
        """Records a scene edit made outside any Change, marked in the order of writes."""
        self.state["counters"]["sequence"] += 1
        self.scene_edits().append({**edit, "seq": self.state["counters"]["sequence"]})

    def scene_edits(self) -> list[dict[str, Any]]:
        return self.area("sceneEdits", list)

    def mark(self, id: str) -> None:
        """The next number in the order of Recovery Points and applied Changes."""
        self.state["counters"]["sequence"] += 1
        self.state["sequence"][id] = self.state["counters"]["sequence"]

    def _in_project(self, file_name: str | None) -> bool:
        return file_name is not None and any(
            e.get("section") == "scenes" and e.get("name") == file_name for e in self.state["explorer"]
        )

    def _refresh_max(self) -> None:
        if self.max_refresher is not None:
            self.max_refresher(self)

    def instances_view(self) -> list[dict[str, Any]]:
        self._refresh_max()
        if not self.state["maxRunning"]:
            return []
        return [
            {
                "id": w["id"],
                "maxVersion": w["maxVersion"],
                "fileName": w["fileName"],
                "path": w["path"],
                "state": w["state"],
                "inProject": self._in_project(w["fileName"]),
                "attachedToProjectId": w.get("attachedToProjectId"),
                "openElsewhere": w.get("openElsewhere"),
            }
            for w in self.state["maxWindows"]
        ]

    def max_connection(self, project_id: str) -> str:
        p = self.project(project_id)
        self._refresh_max()
        if not self.state["maxRunning"] or not p.get("attachedScene"):
            return "not-connected"
        window = next((w for w in self.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)
        return _default(window.get("state") if window else None, "not-connected")

    def max_problem(self, project_id: str) -> dict[str, str] | None:
        """Why the Project's 3ds Max is not free, as a refusal, or None when it is free."""
        p = self.project(project_id)
        if not p.get("attachedScene"):
            return {"code": "max-not-connected", "reason": f"3ds Max is not connected. {p['name']} has no Attached Scene."}
        connection = self.max_connection(project_id)
        if connection == "connected":
            return None
        if connection == "busy":
            status = self.state["maxStatus"].get(project_id) or {}
            busy = _default(status.get("busyText"), "it is working.")
            return {
                "code": "max-busy",
                "reason": f"3ds Max is busy: {busy} Sthyra OS waits and never interrupts it. Ask again when it is free.",
            }
        if connection == "dialog-waiting":
            return {"code": "max-dialog", "reason": "A dialog is waiting in 3ds Max. Answer it there, then ask again."}
        if connection == "not-responding":
            return {"code": "max-not-responding", "reason": "3ds Max is not responding. Nothing was sent."}
        return {"code": "max-not-connected", "reason": "3ds Max is not running. Open it, then ask again."}

    def max_status_view(self, project_id: str) -> dict[str, Any]:
        p = self.project(project_id)
        stored = self.state["maxStatus"][project_id]
        connection = self.max_connection(project_id)
        stored["connection"] = connection
        stored["attachedScene"] = p.get("attachedScene")
        return {
            **stored,
            "connection": connection,
            "attachedScene": p.get("attachedScene"),
            "instances": self.instances_view(),
            "maxRunning": self.state["maxRunning"],
        }

    def locked_count(self, project_id: str) -> int:
        known = len(self.state["lockedObjects"].get(project_id, {}))
        meta = self.state["lockedSets"].get(project_id) or {}
        return known + _default(meta.get("unknownLocked"), 0)

    def project_view(self, project: dict[str, Any]) -> dict[str, Any]:
        return {**project, "lockedSetCount": self.locked_count(project["id"])}

    def scene_object(self, project_id: str, id: str) -> dict[str, Any]:
        rows = self._details(project_id, [id])
        if rows == "unknown":
            self.fail("not-found", f"There is no object {js_string(id)} in this Project's scene.")
        locked = self.state["lockedObjects"].get(project_id, {})
        if isinstance(rows, list):
            found = next((r for r in rows if r.get("id") == id), None)
            if found is not None:
                return self._scene_object(project_id, found, locked)
        found_object = next((o for o in self.objects(project_id) if o["id"] == id), None)
        if found_object is None:
            self.fail("not-found", f"There is no object {js_string(id)} in this Project's scene.")
        return found_object

    def live_items(self, change: dict[str, Any]) -> list[dict[str, Any]]:
        """A Change's items with the Locked Set and the before values as they are in the scene now."""
        objects = self._objects_by_id(change["projectId"], [i["objectId"] for i in change["items"]])
        out = []
        for item in change["items"]:
            o = objects.get(item["objectId"])
            if o is None:
                out.append(item)
                continue
            out.append({**item, "before": _default(o["props"].get(item["property"]), item["before"]), "locked": o["locked"]})
        return out

    def change_view(self, change: dict[str, Any]) -> dict[str, Any]:
        """A Change as it reads now: lock marks and Standing Approval eligibility from live state."""
        from .core.rules import standing_approval_eligibility

        live = self.live_items(change)
        items = [{**item, "locked": live[i]["locked"]} for i, item in enumerate(change["items"])]
        return {**change, "items": items, "standingApproval": standing_approval_eligibility(change["kind"], items)}

    def sync_tasks(self, change: dict[str, Any]) -> None:
        for task_id, change_id in list(self.state["taskChange"].items()):
            if change_id != change["id"]:
                continue
            task = next((t for t in self.state["tasks"] if t["id"] == task_id), None)
            if task is None:
                continue
            state = change["state"]
            if state == "awaiting-approval":
                task["state"] = "waiting"
                task["detail"] = "Waiting for your decision"
                task["progress"] = None
            elif state == "applying":
                progress = change.get("applyProgress")
                task["state"] = "running"
                task["progress"] = progress["step"] / (progress["of"] + 1) if progress else None
                if progress:
                    task["detail"] = progress["label"]
                else:
                    task.pop("detail", None)
            elif state == "awaiting-verdict":
                task["state"] = "done"
                task["progress"] = 1
                task["finishedAt"] = self.now()
                task["detail"] = "Waiting for Keep or Reverse"
            elif state == "kept":
                task["state"] = "done"
                task["progress"] = 1
                task["detail"] = "Kept"
            elif state == "reversed":
                task["state"] = "done"
                task["progress"] = 1
                task["detail"] = "Reversed by a Recovery Point" if change.get("reversedVia") == "recovery-point" else "Reversed"
            elif state == "rejected":
                task["state"] = "done"
                task["progress"] = None
                task["finishedAt"] = self.now()
                task["detail"] = "Rejected. Nothing changed in the scene."

    def add_task_for(self, change: dict[str, Any]) -> None:
        self.task.add(
            {
                "projectId": change["projectId"],
                "title": change["title"],
                "role": change["role"],
                "detail": "Waiting for your decision",
                "link": {"kind": "change", "id": change["id"]},
            }
        )
        self.sync_tasks(change)

    def record_refusal(self, project_id: str, refusal: dict[str, Any], who: dict[str, Any], about: str) -> None:
        self.store.append_history(
            {
                "projectId": project_id,
                "kind": "refusal",
                "summary": refusal["reason"],
                "person": who["person"]["name"],
                "role": who.get("role"),
                "level": who.get("level"),
                "changeId": who.get("changeId"),
            }
        )
        self.store.emit(["history"], project_id)
        self.touch(project_id, f"Refused by the Guard: {about}")

    # ------------------------------------------------------------------ the scene through the Max link
    def attached_instance(self, project_id: str) -> str | None:
        """The id of the Max window attached to the Project, if any."""
        window = next((w for w in self.state["maxWindows"] if w.get("attachedToProjectId") == project_id), None)
        return window["id"] if window else None

    def _reachable_instance(self, project_id: str) -> str | None:
        instance = self.attached_instance(project_id)
        if self.max_link is None or instance is None or not self.state["maxRunning"]:
            return None
        return instance

    def _scene_rows(self, project_id: str) -> list[dict[str, Any]]:
        instance = self._reachable_instance(project_id)
        if instance is not None:
            rows = self._read_all_rows(instance)
            if rows is not None:
                self._scene_cache[project_id] = rows
                return rows
        return self._scene_cache.get(project_id, [])

    def _read_all_rows(self, instance_id: str) -> list[dict[str, Any]] | None:
        assert self.max_link is not None
        rows: list[dict[str, Any]] = []
        offset = 0
        while True:
            result = self.max_link.call(instance_id, "objects.list", {"offset": offset, "limit": OBJECTS_PAGE})
            if not result.get("ok"):
                return None
            value = result.get("value") or {}
            page = value.get("rows") or []
            rows.extend(page)
            offset += len(page)
            if not page or offset >= _default(value.get("total"), 0):
                return rows

    def _details(self, project_id: str, ids: list[str]) -> list[dict[str, Any]] | str:
        """`object.details` for these ids: the rows, "unknown" when Max knows one of them not, else "unreachable"."""
        instance = self._reachable_instance(project_id)
        if instance is None or not ids:
            return "unreachable"
        assert self.max_link is not None
        result = self.max_link.call(instance, "object.details", {"ids": list(dict.fromkeys(ids))})
        if result.get("ok"):
            return list((result.get("value") or {}).get("rows") or [])
        error = result.get("error") or {}
        return "unknown" if error.get("code") == "unknown-object" else "unreachable"

    def _objects_by_id(self, project_id: str, ids: list[str]) -> dict[str, dict[str, Any]]:
        locked = self.state["lockedObjects"].get(project_id, {})
        rows = self._details(project_id, ids)
        if isinstance(rows, list):
            return {r["id"]: self._scene_object(project_id, r, locked) for r in rows}
        wanted = set(ids)
        return {o["id"]: o for o in self.objects(project_id) if o["id"] in wanted}

    @staticmethod
    def _scene_object(project_id: str, row: dict[str, Any], locked: dict[str, Any]) -> dict[str, Any]:
        entry = locked.get(row["id"])
        return {
            "id": row["id"],
            "projectId": project_id,
            "name": row.get("name"),
            "layer": row.get("layer"),
            "locked": entry is not None,
            "kind": _default(row.get("kind"), "geometry"),
            "origin": _default(row.get("origin"), "modelled"),
            "fingerprint": entry.get("fingerprint") if isinstance(entry, dict) else None,
            "props": dict(row.get("props") or {}),
        }


def _row_of(o: dict[str, Any]) -> dict[str, Any]:
    """A scene object as the Max link lists it (C4 Row)."""
    return {
        "id": o["id"],
        "name": o["name"],
        "layer": o["layer"],
        "kind": o["kind"],
        "origin": o["origin"],
        "props": dict(o["props"]),
        "parent": None,
        "modifiers": [],
    }


def locked_targets(k: GuardKernel, change: dict[str, Any]) -> list[str]:
    """The targets of a Change that the Locked Set refuses now: by its kind, or by the property each item writes."""
    from .core.rules import locked_write_block

    return locked_write_block(
        change["kind"],
        [{"name": i["objectName"], "locked": i["locked"], "property": i["property"]} for i in k.live_items(change)],
    )


def not_found(k: GuardKernel, what: str, id: str) -> Any:
    """What an area's by-id read answers until the area is built: nothing has that id yet."""
    return k.reply(lambda: k.fail("not-found", f"There is no {what} {js_string(id)}."))


__all__ = ["GuardFacade", "GuardKernel", "KernelLock", "locked_targets", "not_found"]
