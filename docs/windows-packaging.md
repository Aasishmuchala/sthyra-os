# Windows packaging

What is ready on the Mac, and what only the Windows workstation can finish. Nothing here is signed, published or uploaded.

Tags: `[win]` needs the Windows workstation, `[box]` needs 3ds Max.

## What is ready

- `app/electron-builder.yml`: appId `studio.sthyra.os`, product name "Sthyra OS", the installer target (NSIS, x64), a Mac `dir` target for local checks, no signing, no publishing. The app's files are `dist/**`, `dist-electron/**` and `package.json`.
- `app/scripts/prepare-guard-bundle.mjs` (`node scripts/prepare-guard-bundle.mjs` from `app/`; `--skip-wheels` writes everything but the wheels). It writes `app/release/guard-bundle/`:
  - `guard/src`, `guard/pyproject.toml`, `guard/uv.lock` (and `guard/README.md`, which `pyproject.toml` names),
  - `max/`, `extensions/`, `contract/` (without `tests/`, `.venv/`, `__pycache__/`),
  - `requirements-win_amd64.txt`: `uv export --frozen --no-dev --no-emit-project`, with every environment marker decided for Windows by the script (pip reads markers for the Mac it runs on, so `pywin32` would otherwise be left out). Pinned, with hashes: 30 packages,
  - `wheels/`: the 30 Windows wheels (`win_amd64`, CPython 3.13, binary only) from `uvx pip download --no-deps`, one for each line above. Run it again after any change to `guard/uv.lock`.
- The installer copies that folder to `resources/guard/` next to the app.
- Chromium's own files (cache, cookies, window state) are pinned by `app/electron/main.ts` to `<appData>/sthyra-os` (`%APPDATA%\sthyra-os` on Windows), whatever the product name. The Guard's data folder is `%LOCALAPPDATA%\Sthyra OS\` (C6). They are different folders, so renaming the product to "Sthyra OS" does not put Chromium's files into the Guard's data folder. Keep `app.setPath('userData', …)` as it is.
- Checked on the Mac: `npx electron-builder --mac --dir` builds `app/release/mac-arm64/Sthyra OS.app` with the bundle under `Contents/Resources/guard/`.

## Not done on the Mac

- `npx electron-builder --win --x64 --dir -c.win.signAndEditExecutable=false` was not run (the Windows build was out of scope for this task). `[win]` run it on the workstation; if it stops for want of Windows tools, write the message here.
- `[win]` The packaged app does not yet start the bundled Guard. `app/electron/guardProcess.ts` and `app/electron/main.ts` (T10) start `uv run --project <app root>/..` / `guard`, which is the repository layout. In the installer the Guard sits at `resources/guard/guard/` (note the doubled name: the `guard/` target holds the bundle's own `guard/`), `contract/` at `resources/guard/contract/`, and `app.getAppPath()` is inside `app.asar`. A packaged branch is needed in `main.ts` (when `app.isPackaged`): the command, the app-internal methods file `resources/guard/contract/guard-app-internal.methods.json`, and `PYTHONPATH`/the wheelhouse as below.

## Steps on the Windows workstation, in order

1. `[win]` `npm install` in `app/` on Windows, so the Claude Agent SDK gets its win32 native binary (an optional dependency chosen by the installing platform). Then `[win]` make sure that binary is outside `app.asar` (`asarUnpack` in `electron-builder.yml`, and `pathToClaudeCodeExecutable` in the conversation options) and that a packaged conversation starts.
2. `[win]` Bundle `uv.exe` and a Python 3.13 runtime. This is not done on the Mac: copy a `uv.exe` (pinned to the version in `guard/pyproject.toml`'s `uv_build` range, 0.10.x) to `release/guard-bundle/runtime/uv.exe` and a Python 3.13 runtime (the python.org embeddable package or `uv python install 3.13` copied out) to `release/guard-bundle/runtime/python/`. Add them to the bundle script once the layout works. `STHYRA_UV` names a `uv.exe` outright.
3. `[win]` Install the Guard's requirements from the wheelhouse without a network: `runtime\python\python.exe -m pip install --no-index --find-links wheels -r requirements-win_amd64.txt --require-hashes` into the app's own environment, or `uv venv` and `uv pip install --offline --no-index --find-links …`. Then run the Guard with `PYTHONPATH=resources\guard\guard\src;resources\guard\max` and `python -m sthyra_guard serve …` (no `uv run`, which would try to sync).
4. `[win]` NSIS build: `npx vite build && npm run build:electron && npx electron-builder --win --x64`. Signing is left to this step: `signAndEditExecutable` and a certificate are decided on the workstation. Check that an install into `Program Files` and a per-user install both start.
5. `[win]` The Guard's first start from the installed app: a data folder is made at `%LOCALAPPDATA%\Sthyra OS\`, `guard.json` and the READY line appear, `/health` answers, the Guard stops with the app (the process tree, T10's `taskkill` marker), and a second start reuses a running Guard.
6. `[win]` ACLs on `secrets/`: the folder and its files are readable only by the signed-in Windows account (`guard/.../secrets.py`).
7. `[box][win]` The Windows credential store for the keys (`guard/.../keys/windows.py`): store, read for use and delete a test key under the real account.
8. `[box]` Install `max/startup/sthyra_startup.py` into 3ds Max's startup scripts folder (`scripts/startup/` of the Max folder in the signed-in account), with the installed `max/` folder on Max's Python path, and check that Max loads it and that the Guard sees the carrier. Confirm Max's embedded Python version first (3.11 assumed).
