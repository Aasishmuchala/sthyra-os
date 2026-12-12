"""The Guard's state and its event stream: a port of app/src/guard/sample/store.ts.

The state is the sample's `State` as plain JSON-shaped dicts and lists, with the same keys, so a ported rule reads
`k.state["changes"]` where the sample reads `k.state.changes`. Memory is a cache; disk is the record: the whole state
is written back after every method (storage/state_files.py), and History is appended to disk at once.

Departures from store.ts, each because real infrastructure replaces sample state:
- `scene` is not part of the state. The scene lives in 3ds Max (or the stand-in) and is read through the Max link;
  which objects are locked lives in `lockedObjects`, the `objects` of each Project's locked-set.json.
- `quoteSendsPicture` and `quoteAction` (in the sample's Core) are kept in the state, so a restart keeps them.
- A listener that raises cannot make the method that emitted fail.
"""

from __future__ import annotations

import logging
import threading
from typing import Any, Callable, NotRequired, TypedDict

from .clock import Clock, iso_from_ms
from .ids import next_id as _next_id
from .storage.history import HistoryStore

log = logging.getLogger("sthyra_guard")

# The keys of the sample's State, in its order, then the Guard's own.
SAMPLE_STATE_KEYS: tuple[str, ...] = (
    "seats",
    "projects",
    "spendLines",
    "maxStatus",
    "maxWindows",
    "maxRunning",
    "scene",
    "explorer",
    "tasks",
    "taskChange",
    "messages",
    "plans",
    "quotes",
    "changes",
    "records",
    "sessions",
    "rules",
    "lockedSets",
    "shots",
    "pictures",
    "renderJobs",
    "pool",
    "library",
    "holding",
    "samplePictures",
    "pictureMatches",
    "maxPlugins",
    "extensions",
    "connectors",
    "keys",
    "roles",
    "defaultSetting",
    "defaultCapCents",
    "defaultsConfirmations",
    "theme",
    "sampleFolders",
    "folderScans",
    "recoveryPoints",
    "standards",
    "proposals",
    "scriptEffects",
    "sequence",
    "areas",
    "counters",
)
GUARD_STATE_KEYS: tuple[str, ...] = ("lockedObjects", "quoteSendsPicture", "quoteAction")


class State(TypedDict):
    """The sample's State (store.ts) without `scene`, plus the Guard's own keys. Values are JSON-shaped."""

    seats: list[dict[str, Any]]
    projects: list[dict[str, Any]]
    spendLines: dict[str, list[dict[str, Any]]]
    maxStatus: dict[str, dict[str, Any]]
    maxWindows: list[dict[str, Any]]
    maxRunning: bool
    explorer: list[dict[str, Any]]
    tasks: list[dict[str, Any]]
    taskChange: dict[str, str]
    messages: list[dict[str, Any]]
    plans: list[dict[str, Any]]
    quotes: list[dict[str, Any]]
    changes: list[dict[str, Any]]
    records: list[dict[str, Any]]
    sessions: list[dict[str, Any]]
    rules: list[dict[str, Any]]
    lockedSets: dict[str, dict[str, Any]]
    shots: list[dict[str, Any]]
    pictures: list[dict[str, Any]]
    renderJobs: list[dict[str, Any]]
    pool: list[dict[str, Any]]
    library: list[dict[str, Any]]
    holding: list[dict[str, Any]]
    samplePictures: list[dict[str, Any]]
    pictureMatches: dict[str, list[dict[str, Any]]]
    maxPlugins: list[dict[str, Any]]
    extensions: list[dict[str, Any]]
    connectors: list[dict[str, Any]]
    keys: list[dict[str, Any]]
    roles: list[dict[str, Any]]
    defaultSetting: str
    defaultCapCents: int
    defaultsConfirmations: int
    theme: str
    sampleFolders: list[dict[str, Any]]
    folderScans: dict[str, dict[str, Any]]
    recoveryPoints: list[dict[str, Any]]
    standards: list[dict[str, Any]]
    proposals: list[dict[str, Any]]
    scriptEffects: dict[str, list[dict[str, Any]]]
    sequence: dict[str, int]
    areas: dict[str, Any]
    counters: dict[str, int]
    # The Guard's own: per Project, the locked objects {id: {name, fingerprint}} of locked-set.json.
    lockedObjects: dict[str, dict[str, dict[str, Any]]]
    quoteSendsPicture: dict[str, bool]
    quoteAction: dict[str, str]


class NewHistoryEntry(TypedDict):
    projectId: str
    kind: str
    summary: str
    person: NotRequired[str | None]
    role: NotRequired[str | None]
    level: NotRequired[str | None]
    changeId: NotRequired[str | None]
    costCents: NotRequired[int]
    at: NotRequired[str]


def empty_state() -> dict[str, Any]:
    """A state with every key and nothing in it: what the Guard holds before anything is loaded."""
    return {
        "seats": [],
        "projects": [],
        "spendLines": {},
        "maxStatus": {},
        "maxWindows": [],
        "maxRunning": False,
        "explorer": [],
        "tasks": [],
        "taskChange": {},
        "messages": [],
        "plans": [],
        "quotes": [],
        "changes": [],
        "records": [],
        "sessions": [],
        "rules": [],
        "lockedSets": {},
        "shots": [],
        "pictures": [],
        "renderJobs": [],
        "pool": [],
        "library": [],
        "holding": [],
        "samplePictures": [],
        "pictureMatches": {},
        "maxPlugins": [],
        "extensions": [],
        "connectors": [],
        "keys": [],
        "roles": [],
        "defaultSetting": "cloud-allowed",
        "defaultCapCents": 10000,
        "defaultsConfirmations": 0,
        "theme": "light",
        "sampleFolders": [],
        "folderScans": {},
        "recoveryPoints": [],
        "standards": [],
        "proposals": [],
        "scriptEffects": {},
        "sequence": {},
        "areas": {},
        "counters": {"change": 1, "quote": 1, "message": 1, "history": 1, "other": 1, "sequence": 0},
        "lockedObjects": {},
        "quoteSendsPicture": {},
        "quoteAction": {},
    }


Listener = Callable[[dict[str, Any]], None]


class Store:
    """store.ts: History append and read, `emit`, `next_id`. History offers append and read, nothing else."""

    def __init__(
        self,
        state: dict[str, Any],
        history_store: HistoryStore,
        clock: Clock,
        *,
        history: dict[str, list[dict[str, Any]]] | None = None,
        seat_id: Callable[[], str],
    ) -> None:
        self.state = state
        self._history_store = history_store
        self._history: dict[str, list[dict[str, Any]]] = {pid: list(entries) for pid, entries in (history or {}).items()}
        self._clock = clock
        self._seat_id = seat_id
        self._listeners: list[Listener] = []
        self._listeners_lock = threading.Lock()

    def now_iso(self) -> str:
        return iso_from_ms(self._clock.now_ms())

    def now_ms(self) -> int:
        return self._clock.now_ms()

    def next_id(self, counter: str, prefix: str) -> str:
        return _next_id(self.state["counters"], counter, prefix)

    def append_history(self, entry: NewHistoryEntry | dict[str, Any]) -> dict[str, Any]:
        """The only way to write History: one entry, appended to disk and fsynced before it is answered."""
        project_id = entry["projectId"]
        entries = self._history.setdefault(project_id, [])
        seq = max((e["seq"] for e in entries), default=0) + 1
        at = entry.get("at")
        cost = entry.get("costCents")
        stored = {
            "id": self.next_id("history", "h"),
            "seq": seq,
            "projectId": project_id,
            "at": at if at is not None else self.now_iso(),
            "kind": entry["kind"],
            "summary": entry["summary"],
            "person": entry.get("person"),
            "role": entry.get("role"),
            "level": entry.get("level"),
            "changeId": entry.get("changeId"),
            "costCents": cost if cost is not None else 0,
        }
        self._history_store.append(stored, self._seat_id())
        entries.append(stored)
        return dict(stored)

    def read_history(self, project_id: str) -> list[dict[str, Any]]:
        """Copies of one Project's History, oldest first."""
        return [dict(e) for e in self._history.get(project_id, [])]

    def subscribe(self, listener: Listener) -> Callable[[], None]:
        with self._listeners_lock:
            self._listeners.append(listener)

        def unsubscribe() -> None:
            with self._listeners_lock:
                if listener in self._listeners:
                    self._listeners.remove(listener)

        return unsubscribe

    def emit(self, topics: list[str], project_id: str | None = None) -> None:
        for topic in topics:
            event: dict[str, Any] = {"topic": topic}
            if project_id is not None:
                event["projectId"] = project_id
            with self._listeners_lock:
                listeners = list(self._listeners)
            for listener in listeners:
                try:
                    listener(dict(event))
                except Exception as error:  # noqa: BLE001 - a listener cannot make the Guard's method fail
                    log.warning("event listener failed: %s", type(error).__name__)
