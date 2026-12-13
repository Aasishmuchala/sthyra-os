# Sthyra Guard

The Guard is the single checkpoint every action passes through before it reaches 3ds Max. This folder is the
Python Guard: a faithful port of the sample Guard in `app/src/guard/sample/`, on disk instead of in memory, reaching
3ds Max through the Max link (the stand-in on the Mac, the carrier on the workstation).

Python 3.13, managed with uv. Dependencies: `mcp`, `pillow`; tests: `pytest`.

## Run

```sh
uv sync --frozen
uv run pytest -q                                                    # the Guard's tests (S-py)
uv run pytest -q tests/test_walk.py                                 # ring 1 end to end on a real server
uv run python -m sthyra_guard serve --data-dir <folder> --port 0 --mode stand-in
uv run python -m sthyra_guard serve --data-dir <folder> --port 0 --mode carrier
uv run python -m sthyra_guard test-server --port 0                  # what the parity run talks to
uv run python -m sthyra_guard print-app-secret-path --data-dir <folder>
uv run python -m sthyra_guard claude-code-command --data-dir <folder>
uv run python -m sthyra_guard approval-url --data-dir <folder>
```

`serve` prints `GUARD READY port=<n> mode=<m>`, writes `<data>/guard.json` while it runs, and makes
`<data>/secrets/app-secret` and `mcp-secret` (mode 0600) on its first start. It answers only 127.0.0.1. The app starts
it for itself (`app/electron/guardProcess.ts`), or uses one already running for the same data folder and mode.
`test-server` prints `GUARD TEST READY port=<n>`; it has no secret and answers only 127.0.0.1.

### The two modes of `serve`

- **`--mode stand-in`** (the Mac): 3ds Max is the stand-in from `max/sthyra_max/standin/` (`world.scene_wiring.StandInLink`,
  window ids `mw-01`…). On a first start it writes the sample world (`contract/sample-world.json`) into the data
  folder; every later start loads from disk. The world's keys are shown in Settings and never used. The Extension
  list is the world's six (the stand-in's own, `max/sthyra_max/standin/extensions/`) and every Extension in the
  repository's `extensions/` folder, off until a person turns it on.
- **`--mode carrier`** (the workstation): 3ds Max is reached through the carrier
  (`CarrierMaxLink(MaxmcpCarrierClient())`, `maxlink/`), the Library is the workstation's own index
  (`WorkstationCatalog`, its indexed files found by `library.search` too), and both are closed when the Guard stops.
  The Extension list adds the Extensions of the repository's `extensions/` folder.
  Nothing of it can be proved on the Mac: see `docs/stage-0/box-items.md`.

### What `serve` answers

| Route | Who calls it | With |
|---|---|---|
| `/health` | the app, to see the Guard is up and whether a Change is applying | nothing |
| `/rpc/<member.method>`, `/rpc/_describe`, `/events`, `/media/<path>` | the app's main process (C2) | the app secret |
| `/mcp` | Claude Code on the workstation (Stage 0; `claude-code-command` prints the command) | the MCP secret, naming the Role |
| `/mcp/role/<role>` | the conversation loop's Roles (C7) | that Role's token from `ai.openTurn` |
| `/anthropic/<turnId>/v1/*` | the conversation loop's SDK (C8): the Guard adds the studio key and counts the spend | the turn's proxy token |
| `/approval/` | a browser on this machine (architecture 4.4) | the cookie set by the one-time address `approval-url` prints |

`tests/test_walk.py::test_serve_mounts_mcp_the_proxy_and_the_approval_page` starts `serve` and checks each of them
refuses a call without its secret.

### The parity run

From `app/`, with Node 22 (`app/.nvmrc`):

```sh
npm run test:parity -- --reporter=json --outputFile=../.router/logs/parity.json
node scripts/parity-report.mjs ../.router/logs/parity.json --require-all
```

It runs the sample Guard's vector files against this Guard (`test-server`, started by
`test-support/parity.globalSetup.ts`) through the real wire client (plan C9). The last line reads
`parity: <p> passed, 0 waiting on unbuilt methods, 0 other failures, <l> local-only`; `--require-all` fails the run
when any method is still unbuilt. Each run keeps its own list of unbuilt methods beside its report.

## Layout

| Path | What it is |
|---|---|
| `errors.py` | `GuardError`, the `GuardErrorCode` list, `UNDEFINED` (a method that answers nothing) |
| `clock.py`, `ids.py`, `jsonio.py` | ISO times as `toISOString`, the sample's id counters, strict JSON and atomic writes |
| `config.py`, `secrets.py` | the data folder of C6, the mode, the app and MCP secrets |
| `state.py`, `kernel.py` | ports of `sample/store.ts` and `sample/kernel.ts`: one `GuardKernel` per world |
| `registry.py`, `areas/_stubs.py` | which handler answers each `member.method`; the Guard does not start while any method is left on its stub |
| `storage/` | C6: History (append-only, per Seat per month), Changes, Recovery Points, Projects, the workstation |
| `storage/state_files.py` | the whole state to disk and back: one write path, one load path |
| `world/` | the sample world onto disk, and loading a Guard from disk |
| `server/` | C2 on 127.0.0.1: `/health`, `/rpc`, `/events`, `/media`, the test server's `/_test`; in serve mode `/mcp`, `/anthropic`, `/approval` |
| `maxlink/` | C3: the Max link every implementation follows (`protocol.py`), and the carrier's (`carrier.py`, `carrier_client.py`) |

## Adding to the Guard

- **A method.** In a module under `sthyra_guard/core/` or `sthyra_guard/areas/`, bind it with
  `@rpc("member.method")`. The handler is `def handler(k, *args)`: synchronous, under the world's lock, arguments in
  the order of `client.ts`; an optional argument defaults to `None` (a `null` from the wire means absent). Answer
  through `k.reply(fn)`; answer `UNDEFINED` where TypeScript answers `undefined`. Only `GuardError` says what was
  refused; anything else is answered as "The Guard could not finish this request". No shared file is edited: every
  module there is imported at start, and a real handler wins over its stub. The method must be in
  `contract/guard-client.methods.json` or `contract/guard-app-internal.methods.json`, and every method there must
  have its real handler, or the Guard does not start (`registry.check`).
- **What an area does when the Guard is assembled** (scripted requests, listeners): `@on_load(LOAD_ORDER[...])`.
  `k.world_created` is true when the world was written just now; `k.options` holds the world's options.
- **State.** Read and change `k.state` as the sample does. It is written back to disk after every method, only the
  files whose text changed. A new top-level key is kept too. History: `k.store.append_history(...)`, written and
  fsynced before it returns. Per-Project files of an area: `k.stores.area_store(name, scope="project")`.
- **The scene.** `k.objects(project_id)` and `k.scene_object(...)` read through `k.max_link` for the Project's
  attached window, merged with the Locked Set file (`k.state["lockedObjects"]`). `k.unlocked()` lets the lock go for
  a long wait on 3ds Max; check again what a decision rests on after it (P2).
- **The stand-in.** `sthyra_guard/world/scene_wiring.py` provides `scene_sink(scene)` (once, when a world is written)
  and `max_link_for(config, kernel)` (on every load in stand-in and test modes).
- **Routes.** `sthyra_guard/server/mcp.py`, `anthropic_proxy.py` and `approval_page.py` each provide
  `mount(app, ctx)`; `create_app` calls them in serve modes when they exist. `ServerThread(create_app(ctx))` runs a
  server on 127.0.0.1 in a test.
- **Words.** Every sentence a person can read uses `GLOSSARY.md`; `tests/test_conventions.py` applies rule 3's
  banned words (`contract/banned-words.json`) to string literals and comments.
