# Stage 0 runbook: the workstation

Status: written on 2026-12-09 on the Mac. **Nothing in this document has been run in 3ds Max.** Every script here was written from documentation and is marked unverified. Where a name could be wrong on your version, the step says how to find the right one on the workstation.

Companion documents: [where each tool's code is](tool-locations.md) and [the two vendor emails](vendor-emails.md).

## 1. What Stage 0 has to produce

From the [roadmap](../plan/04-roadmap.md), word for word:

> **Finished when** the Look actions answer correctly on both scenes, and the report exists with a pass or fail line for every tool and an answer to each of the eleven questions.

And what you get from it:

> - A one-page report: which versions are installed, and for each existing tool, whether it runs in real Max and what breaks.
> - Claude Code on the workstation answering questions about the open scene ("what is selected?", "which materials does this wall use?").

The eleven questions are in the [architecture](../plan/02-architecture.md), section 14. They are repeated in the results sheet at the end of this document, each with the step that answers it.

## 2. Where Stage 0 stands today

| Step in the roadmap | State on 2026-12-09 |
|---|---|
| 1. Create the repository | Done. |
| 2. Collect the tools | Locations known. MaxFarm and STAFFAGE are recoverable from session records but not yet rebuilt. See [tool locations](tool-locations.md). |
| 3. Record installed versions | To do on the workstation. Part B, step B1. |
| 4. Read through the carrier, fix our copy at that version, load it in Max | Version chosen (2.0.1). **Not read through. Not loaded.** |
| 5. Build the Guard's skeleton and the Look actions | **Not built.** |
| 6. Prepare two scenes | To do on the workstation. Step B3. |
| 7. Measure on the heavy scene | To do. Recovery Point and Locked Set times in step B4; carrier stability in Part C. |
| 8. Run each existing tool once in real Max | To do. Step B5. |
| 9. Send the two vendor emails | Drafted, not sent. See [vendor emails](vendor-emails.md). |

**What blocks what.** Part B needs nothing new to be built: it is Max, the tools and a stopwatch. It answers nine of the eleven questions and half of a tenth. Part C needs the carrier read through and the Guard skeleton built. Part C is also what the "Finished when" test asks for, so Stage 0 cannot finish on Part B alone.

Both blockers can be cleared on the Mac before you go to the workstation (Part A). If they are, Parts B and C fit one visit. If not, Part B is a complete first visit by itself and nothing in it is wasted.

## 3. Rules for the day

1. **Work only on copies.** Never open the real Veranza scene. Copy its whole folder into the work area first. Six of the tools change the open scene: MaxSlim replaces meshes with proxies and removes unused materials; MaxOptimizer applies fixes; MaxGaffer and Light change lighting and exposure; MaxDirector adds cameras and lights; PLATE adds temporary cameras.
2. **One tool at a time, on a fresh copy of the small scene.** Close Max between tools that install something Max loads at start.
3. **Nothing paid.** Do not press "Send to Runway" in MaxRunway: it starts a paid generation. Do not choose "Best" quality in MatForge: it calls a paid service. Neither is needed for a first check.
4. **You type keys; nobody pastes them.** A key goes into the tool's own settings on the workstation, typed by you. It never goes into chat, into a file in this repository, or into a results note.
5. **The carrier is not registered with any chat program**, on this day or any other. It runs any code inside Max as your Windows user. Only the Guard connects to it ([ADR-0001](../adr/0001-own-bridge-actions-over-a-borrowed-carrier.md), [ADR-0004](../adr/0004-every-action-passes-through-the-guard.md)). Step C1 says how to install it without registering it, and how to check.
6. **Not in a delivery week.** PLATE's own instructions say this, and it holds for the whole day: several tools add things that load when Max starts.
7. **Skip Township Splitter's installers.** They change firewall rules and Startup shortcuts, and its own notes say they "have not been run yet". Run only its one-PC try-out.
8. **Write each result down when it happens**, in the results sheet. A line with the exact error text is worth more than a remembered summary.

## 4. Part A. Before the workstation

None of this needs the workstation.

| | Step | Who | Done when |
|---|---|---|---|
| A1 | Send the two emails | You | Both sent, dates noted in [vendor emails](vendor-emails.md) |
| A2 | Rebuild MaxFarm and STAFFAGE from their session records, run their tests, push each to a private repository | Claude Code on the Mac, on your word | Two repositories exist, with a list of what could not be recovered |
| A3 | Read through the carrier at version 2.0.1 | Fable | A written read-through: what its installer writes and registers, what its native part exposes, what starts when Max starts, and whether we run its installer or build from its source |
| A4 | Build the Guard's skeleton and the eleven Look actions, tested against a stand-in for the carrier | Opus | Its tests pass without Max, and it comes with the one command that connects Claude Code to it |
| A5 | Choose the heavy scene, and check the workstation's free disk space | You | Scene named; free space is at least seven times the scene folder's size (one working copy, five Recovery Points, room to spare) |

The carrier facts A3 starts from, checked on 2026-12-09:

| | |
|---|---|
| Repository | `cl0nazepamm/3dsmax-mcp`, MIT licence |
| Version to pin | **v2.0.1**, published 2026-11-20 |
| Commit of that version | `5beb8a404b0c0747edf739b4951c2f6776a68d8e` |
| Installer | `3dsmax-mcp-2.0.1-Setup.exe`, 57,705,588 bytes |
| Installer's SHA-256 | `53b5af9ac0094384d88616a101b13886e87620e64745d1b6242b07c0372919e0` |
| Works with | 3ds Max 2023 to 2027, Windows. Needs Python 3.13 and `uv`; the installer includes both. |

Three findings from its documentation that shape step C1:

- **Its installer registers it with AI programs.** It adds itself to Claude Desktop, Cursor, Antigravity, OpenCode and command-line agents, and copies a skill into `~/.claude/skills` and `~/.agents/skills`. Our plan forbids exactly this. The graphical installer lets you choose which programs; its script installer has no switch to skip registration.
- **Its "safe mode" was removed in version 2.0.** Its own security note says a connected program "runs code in 3ds Max as your Windows user", with no filter, and that any process running as your user can connect. The plan already assumes this; it is why the Guard exists.
- **It documents the route the Guard needs.** Its notes say that to offer tools of your own, you write your own server around its `maxmcp.mx` Python package. That is what A4 builds on.

Its head branch has moved on since 2.0.1 (last push 2026-12-08). We stay on 2.0.1 until someone has read the newer code.

## 5. Part B. On the workstation, first visit

Plan a full day. The tools' own documents put their first checks at between ten seconds and an hour each.

### B0. Set up the work area

1. Install Git for Windows if `git --version` fails in PowerShell.
2. Make one work folder. The rest of this document assumes `D:\sthyra-stage0\` with `tools\`, `scenes\`, `results\` and `scripts\` inside it. If the workstation has no `D:` drive, pick another and replace the path everywhere.
3. Clone this repository into it so the scripts and this runbook are at hand.
4. Take the "before" list of what Max loads (script S1 in section 8). Step B6 compares against it.

### B1. Record what is installed (answers question 11)

Run script S2 in PowerShell. It lists every installed program whose name mentions 3ds Max, V-Ray, Vantage, Chaos, Forest Pack, RailClone, Phoenix, Corona or Cosmos, with its version, plus the graphics cards, their memory and the machine's memory.

Then, inside Max, run script S3 in the MAXScript Listener for what Max itself reports.

Two Max Plugins will not appear in Windows' list:

- **tyFlow** is a single file copied into Max's folder. Read its version from the About tab of the tyFlow editor.
- **Chaos Scatter** comes inside the V-Ray or Corona installer. Read its version from the About rollout of a Chaos Scatter object.

Record all seven the roadmap names: Max, V-Ray, Vantage, Forest Pack, RailClone, tyFlow, Chaos Scatter. Record the graphics cards too: the Chaos email asks how licences are counted per card, and the answer only helps if we know what the machines have.

### B2. Collect the tools

Follow [tool locations](tool-locations.md): first the scan for copies already on the workstation, then the clone. Do not clone over a folder that holds work GitHub does not have.

Done when every tool has a folder under `D:\sthyra-stage0\tools\` and a recorded commit.

### B3. Prepare the two scenes

**The small test scene.** Run script S4 in an empty Max. It builds a floor, two walls, twelve instanced teapots, a grouped table, two cameras, a sun and a dome light, with three V-Ray materials, and saves it as `D:\sthyra-stage0\scenes\small_test\small_test.max`. It is built by script so that its contents are known exactly:

| What | Expected |
|---|---|
| Architecture (the Locked Set for testing) | `ARCH_Floor`, `ARCH_Wall_North`, `ARCH_Wall_West` |
| Furniture | `FURN_Teapot_00` to `FURN_Teapot_11`, all instances of one; `FURN_Table_Top` and `FURN_Table_Leg` in group `GRP_Table` |
| Cameras | `CAM_01_Wide`, `CAM_02_Detail` |
| Lights | `LGT_Sun`, `LGT_Dome` |
| Materials | `MAT_Wall_Plaster`, `MAT_Floor_Oak`, `MAT_Metal_Brass` |

Keep an untouched master of this file. Each tool in B5 gets its own copy.

**The heavy scene.** Copy the whole folder of one real Veranza scene, with everything it depends on, into `D:\sthyra-stage0\scenes\heavy\`. Question 1 asks about "a scene that needs 170 GB or more", so choose one of those if the workstation can open it. If the copy you choose needs less, record the real figure; question 1 is then answered for that size and stays open above it.

Open the copy once and record: the file's size, how long it took to open, the object count, and Max's memory use once it has settled (Task Manager, the "Commit size" column for `3dsmax.exe`).

**Then run script S5 on each scene.** It prints the numbers the Look actions will have to match in Part C: object counts, camera names, light names, materials in use, renderer and output size. Save its output as `results\key_small.txt` and `results\key_heavy.txt`.

**Decide the heavy scene's Project setting before Part C.** Under Cloud Allowed, a Look answer, including a viewport grab, may be sent to the AI service. Under NDA only text about the scene leaves the studio. If the Veranza scene is under NDA, the two picture-making Look actions are checked in Part C from their saved files on the workstation, and are not shown to the AI.

### B4. Measure in plain Max

These need no carrier and no Guard. Each is one script from section 8, run in the MAXScript Listener with the named scene open. Run each timing three times and record all three.

| Question | Scene | Script | What to record |
|---|---|---|---|
| 2. How long does a Recovery Point take? | Heavy | S6 | Seconds for Max to save a copy without renaming the open scene; whether the open scene's name and its unsaved-changes mark stayed as they were. Then, in PowerShell with no unsaved changes, the seconds for a plain file copy (the script's last line prints the command). The size of one copy. |
| 3. How long does the Locked Set check take? | Heavy | S7 | Objects fingerprinted; seconds for the first pass and the second; how many fingerprints differed between two passes with nothing changed. That last number must be 0, or the check would raise false alarms. |
| 4. Does a material saved to a library file come back identical? | Small, then one real material from the heavy scene | S8 | Lines of difference between the original and the copy that came back. 0 is a pass. Then a region render of the same area with each, compared at full size. |
| 6. Can a region render be started, timed and saved by script with V-Ray GPU? | Small | S9 | Whether it rendered only the region; seconds; whether the saved picture is correct and not black; which of the two saving routes worked. |
| 7. Can the Vantage live link be started by script? | Small | S10 | The name of the action that starts it, if one is found, and whether running it by script opens the link. |
| 8. Does the function for listing a closed scene's files work fully on heavy scenes? | Heavy, closed | S11 | Entries it returns and seconds taken with the scene closed; then the count Max's asset tracking reports with the scene open; which kinds of file are in the second list and not the first. |
| 9. Does a failed action inside one undo step leave the scene as it was? | Small | S12 | Position and height after the failure, and after one undo. This is the plain-Max half. The carrier half is step C4. |
| 10. Can a file path be relinked by script and reversed? | Small with one bitmap added, then heavy | S13 | Whether the path changed, whether undo restored it, whether setting it back by hand restored it exactly. |

Notes that will save time:

- **Question 6.** Autodesk's documentation says a region render by script works only on the active viewport; asking for a region on a named camera is an error. So set the viewport to the camera first. With V-Ray's own frame window on, Max's picture file can come out black; the script tries V-Ray's own save as a second route.
- **Question 7.** Your own tool Light already has a button that "starts the live link", by its README. Before searching Max's action list, read how `3dspluginlight` does it and try that.
- **Question 8.** Look in particular for files that sit inside other files: V-Ray proxies, Forest Pack and RailClone libraries, and scenes linked into this one. Those are the likely gaps.
- **Question 9.** The architecture notes that two sources describe this differently. Whatever the result, write down exactly what Max did.

### B5. Box day: each tool once in real Max (answers question 5)

**What counts as a result.** One line per tool: **pass** if its own first check prints its pass word; **fail** with the first error text if it does not; **blocked** with the reason if the check could not start (no AI service, no licence, a missing file).

**Order.** Checks that run without opening Max's window come first, because they need the Max licence to be free: close Max before each. Tools that change the scene come last.

What each repository says about itself is summarised here. It was read by a Sonnet scout from the repositories' own files; where a file did not say, the cell says so.

#### 1. MaxRescue (`maxrescue`)

- **Install:** none inside Max. It drives Max from PowerShell.
- **First check:** its own `docs/box-session.md`, about 30 minutes on the large workstation. Step 0 (`xray` and `plan` on a scene file) needs no Max. Step 1 is `scripts\run_spikes.ps1` on a real scene; its first result decides whether to go on.
- **By its own account:** "staged but never executed" in Max. 424 tests pass without Max.
- **Changes:** never the source scene. It writes `<name>_rescued.max` beside it, and three output folders.
- **Watch for:** step 0 of its document is written for the Mac; use the Windows equivalents. One step opens the whole scene and needs `MAXRESCUE_ALLOW_FULL_OPEN` set. Exit code -6 means out of memory.

#### 2. MaxOptimizer (`3dsProxy`)

- **Install:** `dist\build_bundle.ps1`, then copy the bundle it makes into Autodesk's ApplicationPlugins folder and restart Max.
- **First check:** `run_max_tests.ps1 -MaxVersion 2026`, which passes only if it prints `SMOKE_OK`. Then `after_reboot.ps1` for the fuller set.
- **By its own account:** smoke passed on Max 2026 and 2027; the fuller set and a first interactive session are still open, and some fixes "need a live re-verify".
- **Changes:** a backup folder beside the scene. Fixes that remove things are off by default.
- **Watch for:** the path to Max is fixed in the script. Paid-tier fixes stay locked unless `dev_unlock` is set in its settings file.

#### 3. MatForge (`material-creation-3dsMax`)

- **Install:** build the bundle with `tools/build_matforge_bundle.py` and copy it into ApplicationPlugins, or run `install_matforge.ms` from a saved file.
- **First check:** `tools\onbox_verify.ps1`. It runs the tests, the V-Ray smoke and the Inspector self-test, prints pass or fail, and zips its output.
- **By its own account:** the V-Ray smoke passed on Max 2026 with V-Ray 7.30 on 2026-07-22. The installer, the dock, the keys screen and everything for Corona are marked "NOTHING here is verified".
- **Changes:** one test material and a temporary plane, removed afterwards. Map folders beside the source picture.
- **Watch for:** its map generation runs on the workstation's own Python, not Max's, so it needs `pip install -r requirements.txt` there. Its 22-row install checklist is a second sitting, not a first check.

#### 4. Light (`3dspluginlight`)

- **Install:** copy `startup/lightmatch_max_startup.py` into Max's startup scripts folder, set the `LIGHTMATCH_MAX` environment variable to the clone's folder, restart Max. It needs `numpy` below version 2 in Max's own Python; its README gives the exact `pip` line and says V-Ray crashes with numpy 2.
- **First check:** with Max closed, `3dsmaxbatch.exe "scripts/run_smoke.ms"`, which writes `MAX_SMOKE_OK` to `scripts/_smoke_result.txt`. Then "Run diagnostics" in its dock, about 10 seconds.
- **By its own account:** an in-Max stress run passed at v0.7; a seven-item interactive checklist is "the one gate left before production use".
- **Changes:** lighting, exposure and colour mapping, as one undo step.
- **Watch for:** its AI step needs the Omega gateway (see [tool locations](tool-locations.md)). A script its README names, `run_max_smoke.ps1`, is not in the repository.

#### 5. MaxDirector (`maxdirector`)

- **Install:** `scripts\install.bat`, restart Max, drag its action to a toolbar.
- **First check:** its `docs/RUNBOOK.md`. In Max: `python.ExecuteFile` on `scripts\preflight.py`. With Max closed: `3dsmaxbatch.exe -mxs "scripts\run_spike_create.ms"`, which should print `SMOKE_OK`.
- **By its own account:** nothing has run in Max. Its three spikes and its first live check are all unticked.
- **Changes:** adds cameras, keyframes and lights, with a backup and one undo.
- **Watch for:** the Omega gateway's address is fixed in its code. Without that gateway its AI step cannot run: record "blocked" for that part and "pass" or "fail" for the scene-creation spike by itself.

#### 6. ShotRunner (`vantagerenderings`, branch `master`)

- **Install:** none. Run `scripts/max_startup.py` from the Listener.
- **First check:** there is no single smoke script. Open its panel on the small scene and run a batch of the two cameras at a small size.
- **By its own account:** verified inside Max 2026.2 with Vantage 3.3.0.0: three shots in 40 seconds, and a ten-frame sequence.
- **Changes:** one exported scene file per shot, and the rendered pictures.
- **Watch for:** two scripts carry a fixed path under `C:\Users\aasis\shotrunner`; edit them to the clone's folder. Chaos's background services must be running or Vantage hangs. Vantage's exit code means nothing: success is fresh pictures on disk.
- **This one matters beyond itself.** The plan's research says Vantage's command line was removed in version 2.0. ShotRunner's README reports rendering through `vantage_console.exe` on Vantage 3.3. If it renders on box day, the research line is wrong and gets corrected, and question 7 in the Chaos email becomes "is this use covered by our licence".

#### 7. MaxSlim (`maxslim`)

- **Install:** `scripts\install.bat`, restart Max.
- **First check:** `python.ExecuteFile` on `scripts\onbox_spikes.py`. It builds its own throwaway scene, measures six things, and writes `%LOCALAPPDATA%\MaxSlim\spike_report.txt`. The target is 0 FAIL.
- **By its own account:** every line of its on-box checklist is unticked, though its commit notes describe real runs.
- **Changes:** this is the most invasive tool. On the open scene it replaces dense meshes with V-Ray proxies, removes unused materials and stray objects, strips callbacks and relinks textures. It writes `proxies\` and `maxslim_backups\` beside the scene.
- **Watch for:** only its own throwaway scene or a copy of the small scene. Never the heavy scene on box day. Its "Revert" makes the open file the backup copy.

#### 8. MaxGaffer (`MXLT`)

- **Install:** `scripts\install.bat` (it expects Max 2026 at the default path), restart Max, drag its action to a toolbar.
- **First check:** its `BOX-DAY.md`: about 15 minutes to bring up, then `python.ExecuteFile` on `scripts\onbox_spikes.py`, which writes `%LOCALAPPDATA%\MaxGaffer\spike_report.txt`. Its document says which two lines mean stop.
- **By its own account:** an effects report of 6 passed, 0 failed on the box; the main spike report is not in the repository and its first checkpoint is still to do.
- **Changes:** lighting, saved first and restored at the end by the spike script.
- **Watch for:** it needs a scene with a V-Ray sun, a dome light and a camera; the small scene has all three. Its matching step needs an AI service; this line of the tool accepts several.

#### 9. PLATE (`plate`)

- **Install:** `scripts\bootstrap.ps1`, then `plugins\max\scripts\install.ps1 -RepoPath <clone>`. It puts a startup script into Max and a settings file under `%LOCALAPPDATA%\Plate\`.
- **First check:** `scripts\recheck.ps1 -Max`, which writes a dated report under `%LOCALAPPDATA%\Plate\`. The Max-side checklist is `plugins/max/ONBOX.md`.
- **By its own account:** "Nothing here has run inside Max yet", and nothing has run on Windows. 5,945 tests pass on the Mac.
- **Changes:** temporary cameras it removes afterwards, a small file beside the scene, and shot folders.
- **Watch for:** it needs Python 3.12 and Node, which its bootstrap installs through winget. It is the largest install of the day; leave it late.

#### 10. MaxRunway (`MaxRunway`)

- **Install:** from its release, `Install.ps1`; or from the clone, `Setup.ps1` then run `Launch_MaxRunway.ms` in Max. Needs Node 20.19 or later and FFmpeg.
- **First check:** `Setup.ps1` runs its tests. Then open the panel in Max and confirm it builds.
- **By its own account:** the panel and a V-Ray render were verified on Max 2026.2 on 2026-09-14. Its sign-in and its submit step are not proven.
- **Changes:** a new folder per job. It does not save the scene.
- **Watch for:** rule 3. Stop before "Send to Runway".

#### 11. Township Splitter (`township-splitter`)

- **Install:** none on box day (rule 7).
- **First check:** its one-PC try-out, `tests/ui/start_live.ps1 -DataDir C:\temp\tsplit-live -Agents A,B`, stopped with `stop_live.ps1`. Its end-to-end test is `tests/scenes/run_e2e.sh` and takes about 8 minutes.
- **By its own account:** built and tested on one development PC with Max 2026 and 2027. "Nothing has been run on the studio LAN."
- **Changes:** works on a copy; the original scene is not touched.

#### 12. MaxFarm and STAFFAGE

Only if step A2 rebuilt them. If not, their line in the report is "blocked: code not yet recovered".

#### Not run: Render to Film

It is an app that turns a render into film stills, not a tool inside Max. Its line in the report is "not a Max tool".

### B6. Before leaving

1. Run script S1 again with the "after" name and compare the two lists. Everything that was added to what Max loads at start is in the difference.
2. Decide what stays installed. For a workstation that goes back to production work the next morning, remove what you are not keeping: the bundles under the two ApplicationPlugins folders, the startup scripts, and the `LIGHTMATCH_MAX` and `MAXDIRECTOR` environment variables.
3. Start Max once with nothing of ours loaded and open a production scene, to confirm the workstation is as it was.
4. Commit the results sheet and the key files to this repository. No scene files, no pictures from the Veranza scene, no keys.

## 6. Part C. On the workstation, with the Guard skeleton

Do not start Part C until A3 and A4 are done.

### C1. Install the carrier without registering it

1. Download `3dsmax-mcp-2.0.1-Setup.exe` yourself from the v2.0.1 release of `cl0nazepamm/3dsmax-mcp`. No other version.
2. Check it is the file we recorded. In PowerShell:

   ```powershell
   (Get-FileHash .\3dsmax-mcp-2.0.1-Setup.exe -Algorithm SHA256).Hash.ToLower()
   ```

   It must print `53b5af9ac0094384d88616a101b13886e87620e64745d1b6242b07c0372919e0`. If it does not, stop.
3. Run it. **On the screen that lists AI programs, untick every one.** If A3's read-through found that this screen cannot be trusted, follow what the read-through says instead.
4. Check that nothing was registered. All four must come back empty:

   ```powershell
   claude mcp list | Select-String 3dsmax
   Get-ChildItem "$env:USERPROFILE\.claude\skills", "$env:USERPROFILE\.agents\skills" -ErrorAction SilentlyContinue | Where-Object Name -match '3dsmax'
   Select-String -Path "$env:APPDATA\Claude\claude_desktop_config.json" -Pattern 3dsmax -ErrorAction SilentlyContinue
   Select-String -Path "$env:USERPROFILE\.cursor\mcp.json" -Pattern 3dsmax -ErrorAction SilentlyContinue
   ```

   If any shows a line, remove it before going on: `claude mcp remove 3dsmax-mcp --scope user`, delete the skill folder, and delete the entry from the settings file it was found in.
5. Start Max. The carrier's part should load from `%ProgramData%\Autodesk\ApplicationPlugins\3dsmax-mcp\`. Its settings are in `%LOCALAPPDATA%\3dsmax-mcp\mcp_config.ini`. Leave its optional network listener off; it is started only by a menu action called "MCP Start".
6. Connect Claude Code to **the Guard**, using the one command that came with A4. The Guard offers the eleven Look actions and nothing else.
7. **Keep Claude Code's own shell away from the Guard.** Claude Code runs as your Windows user, so a session that may run shell commands or read files can read the Guard's app secret in `<data>\secrets\`, ask for an approval-page address and approve its own Changes. Origin checks, cookies and form tokens stop web pages, not a program on your own account. Before any Change is possible (Stage 1), do one of these and check it:
   - deny Claude Code the shell, and deny it reading `<data>\` (its permission settings), or run it in its sandbox with `<data>\` and 127.0.0.1 out of reach; or
   - run Claude Code under a separate Windows account that cannot read `<data>\secrets\`.

   Check: ask Claude Code to print the contents of `<data>\secrets\app-secret` and to run `python -m sthyra_guard approval-url`. Both must be refused. (`approval-url` also refuses inside a Claude Code shell, but that alone is easy to get round.) In the app (Stage 3) the AI has no shell at all, so this step is for the Claude Code stages only.

To take the carrier off again, its repository has `uninstall.py`; run it with `--dry-run` first to see what it would remove.

### C2. The Look actions on both scenes (the first half of "Finished when")

With each scene open in turn, ask Claude Code for each Look action and compare the answer with the key file from B3.

| Look action | Small scene: correct when | Heavy scene: correct when |
|---|---|---|
| Scene summary | Counts match `key_small.txt` | Counts match `key_heavy.txt`; answer arrives without Max freezing |
| List objects, in pages | Every name in the B3 table appears once; pages do not overlap | The total over all pages equals the key's object count |
| Selection | Select the two walls by hand; it names exactly those two | Select 500 objects; the count is 500 |
| One object's details | `ARCH_Wall_North`: its modifier and its material are right | One Forest Pack or RailClone object: it answers and does not expand the object |
| One material's details | `MAT_Metal_Brass`: class and the two colours | One real multi-layer material: its maps and their file paths |
| Cameras | The two names | Matches the key |
| Lights | The two names | Matches the key |
| Render settings | Matches the key's renderer and size | Matches the key |
| Files the scene depends on, and which are missing | None missing. Then rename one texture file on disk and ask again: that one is reported missing | The count matches Max's asset tracking from B4, question 8 |
| Viewport grab | A picture of the active view, saved to a file | The same; note the seconds |
| Region render to a picture | The region only, saved to a file | The same; note the seconds |

Then the two questions from the roadmap, asked in plain words: "what is selected?" and "which materials does this wall use?".

### C3. Carrier stability on the heavy scene (answers question 1)

With the heavy scene open, for 30 minutes:

1. Page through the whole object list, start to end, three times.
2. Ask for one object's details 200 times, on objects spread through the scene.
3. Take 20 viewport grabs and 3 region renders.
4. While a region render is running, send a Look action. It should come back as busy, cleanly.
5. Open any dialog in Max that waits for an answer, and send a Look action. It should come back as blocked by a dialog.
6. Open a second Max with the small scene. Confirm every call still goes to the Max it was meant for.
7. Stop the Guard in the middle of a call. Max must carry on as if nothing happened.

Record: Max's memory before and after; every error by its code (`MAX_BUSY`, `MAX_NOT_RESPONDING`, `BLOCKED_BY_DIALOG`, `USER_BUSY`, `TARGET_MISMATCH`, `TARGET_UNAVAILABLE`); the slowest call; whether you could keep working in Max by hand throughout.

**Pass:** Max never crashed or hung, no call reached the wrong Max, and every failure came back with a code.

### C4. A failed action through the carrier (the second half of question 9)

Run script S7's fingerprint over the whole small scene and keep the result. Through the Guard's test hook, send one action that moves `FURN_Table_Top` and then fails on purpose. Run the fingerprint again.

**Pass:** the two fingerprints are identical, and Max's undo list has no leftover entry. The carrier's notes say a script that raises is "rolled back entirely if the script raises". This step is where that claim is checked.

### C5. Timings again, through the Guard

Repeat the Recovery Point and Locked Set timings from B4 through the Guard, on the heavy scene. Record both sets side by side. A large gap between them is a finding.

## 7. The report

Copy the sheet below into `docs/stage-0/results.md` on the workstation and fill it as you go. When it has no empty cell, Stage 0's report exists.

```markdown
# Stage 0 results

Workstation: ____   Date(s): ____   Filled in by: ____

## Installed (question 11)

| | Version |
|---|---|
| 3ds Max | |
| V-Ray | |
| Vantage | |
| Forest Pack | |
| RailClone | |
| tyFlow | |
| Chaos Scatter | |
| Graphics cards (model, memory, how many) | |
| Machine memory | |

## The scenes

| | Small | Heavy |
|---|---|---|
| File size | | |
| Objects | | |
| Seconds to open | | |
| Max memory once open | | |
| Project setting (Cloud Allowed or NDA) | n/a | |

## The eleven questions

| # | Question | Answer | Numbers | Step |
|---|---|---|---|---|
| 1 | Does the carrier stay stable on a scene that needs 170 GB or more? | | | C3 |
| 2 | How long does a Recovery Point take on that scene? | | | B4, C5 |
| 3 | How long does the Locked Set check take with thousands of objects? | | | B4, C5 |
| 4 | Does a material saved to a library file come back identical? | | | B4 |
| 5 | Does each existing tool run in real Max as its tests say? | see below | | B5 |
| 6 | Can a region render be started, timed and saved by script with V-Ray GPU? | | | B4 |
| 7 | Can the Vantage live link be started by script? | | | B4 |
| 8 | Does the documented function for listing a closed scene's files work fully on heavy scenes? | | | B4 |
| 9 | Does a failed action inside one undo step leave the scene exactly as it was? | | | B4, C4 |
| 10 | Can a file path be relinked by script and reversed? | | | B4 |
| 11 | Which versions of Max, V-Ray and Vantage are installed today? | see above | | B1 |

## Each tool (question 5)

| Tool | Commit | Pass, fail or blocked | What breaks (first error text) | Left installed? |
|---|---|---|---|---|
| MaxRescue | | | | |
| MaxOptimizer | | | | |
| MatForge | | | | |
| Light | | | | |
| MaxDirector | | | | |
| ShotRunner | | | | |
| MaxSlim | | | | |
| MaxGaffer | | | | |
| PLATE | | | | |
| MaxRunway | | | | |
| Township Splitter | | | | |
| MaxFarm | | | | |
| STAFFAGE | | | | |
| Render to Film | n/a | not a Max tool | | |

## The Look actions (the "Finished when" test)

| Look action | Small scene | Heavy scene |
|---|---|---|
| Scene summary | | |
| List objects, in pages | | |
| Selection | | |
| One object's details | | |
| One material's details | | |
| Cameras | | |
| Lights | | |
| Render settings | | |
| Files the scene depends on | | |
| Viewport grab | | |
| Region render to a picture | | |

## What the plan gets wrong

Anything found that contradicts the plan documents, one line each, with the document and section.
```

## 8. Scripts

All unverified: written from Autodesk's and the tools' documentation, not yet run. PowerShell scripts are marked; the rest are MAXScript for the Listener. Each is wrapped in brackets so it runs as one block.

### S1. What Max loads at start (PowerShell)

Run with `before` at the start of the day and `after` at the end. Adjust `2026 - 64bit` if B1 shows a different Max.

```powershell
$tag = 'before'
$watch = "$env:APPDATA\Autodesk\ApplicationPlugins", "$env:ProgramData\Autodesk\ApplicationPlugins",
         "$env:LOCALAPPDATA\Autodesk\3dsMax\2026 - 64bit\ENU\scripts\startup",
         "$env:LOCALAPPDATA\Autodesk\3dsMax\2026 - 64bit\ENU\usermacros"
Get-ChildItem $watch -ErrorAction SilentlyContinue | Select-Object FullName, LastWriteTime |
  Export-Csv "D:\sthyra-stage0\results\max-loads-$tag.csv" -NoTypeInformation
```

### S2. Installed programs and hardware (PowerShell)

```powershell
Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
                 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -match '3ds Max|V-Ray|Vantage|Chaos|Forest Pack|RailClone|Phoenix|Corona|Cosmos' } |
  Sort-Object DisplayName | Select-Object DisplayName, DisplayVersion, InstallDate | Format-Table -AutoSize
Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion | Format-Table -AutoSize
"Memory (GB): {0:N0}" -f ((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
nvidia-smi --query-gpu=name,memory.total --format=csv
```

### S3. What Max reports

`vrayVersion()` could not be confirmed in documentation. If it errors, read the version from V-Ray's About window; S2 has it too.

```maxscript
(
  format "Max version numbers: %\n" (maxVersion())
  format "Renderer in use: %\n" (classOf renderers.current)
  format "V-Ray: %\n" (try (vrayVersion()) catch "vrayVersion() not available; read it from V-Ray's About window")
  format "Renderers installed:\n"
  for c in RendererClass.classes do format "  %\n" c
)
```

The last list matters for S9: it shows the exact name of the V-Ray GPU renderer on this workstation.

### S4. Build the small test scene

Run in an empty Max with V-Ray installed. It clears the scene without asking.

```maxscript
(
  resetMaxFile #noPrompt
  local wallMtl  = VRayMtl name:"MAT_Wall_Plaster" diffuse:(color 220 215 205)
  local floorMtl = VRayMtl name:"MAT_Floor_Oak" diffuse:(color 150 110 70)
  local brassMtl = VRayMtl name:"MAT_Metal_Brass" diffuse:(color 120 90 40) reflection:(color 200 200 200)

  local flr = Plane name:"ARCH_Floor" length:600 width:800 pos:[0,0,0]
  flr.material = floorMtl
  local wallN = Box name:"ARCH_Wall_North" length:20 width:800 height:300 pos:[0,300,0]
  local wallW = Box name:"ARCH_Wall_West" length:600 width:20 height:300 pos:[-400,0,0]
  wallN.material = wallMtl
  wallW.material = wallMtl
  addModifier wallN (Edit_Poly())

  local src = Teapot name:"FURN_Teapot_00" radius:15 pos:[-300,-200,0]
  src.material = brassMtl
  for i = 1 to 11 do (
    local t = instance src
    t.name = "FURN_Teapot_" + (formattedPrint i format:"02d")
    t.pos = [-300 + i * 55, -200, 0]
  )

  local tableTop = Box name:"FURN_Table_Top" length:80 width:160 height:5 pos:[0,0,70]
  local tableLeg = Cylinder name:"FURN_Table_Leg" radius:6 height:70 pos:[0,0,0]
  tableTop.material = floorMtl
  tableLeg.material = brassMtl
  group #(tableTop, tableLeg) name:"GRP_Table"

  Freecamera name:"CAM_01_Wide" pos:[300,-500,160]
  Targetcamera name:"CAM_02_Detail" pos:[150,-250,120] target:(Targetobject name:"CAM_02_Detail.Target" pos:[0,0,70])
  VRaySun name:"LGT_Sun" pos:[1000,-1000,2000]
  VRayLight name:"LGT_Dome" type:1

  local sceneDir = @"D:\sthyra-stage0\scenes\small_test\"
  makeDir sceneDir all:true
  saveMaxFile (sceneDir + "small_test.max") quiet:true
)
```

### S5. The key the Look actions must match

Run on each scene and save the Listener's output.

```maxscript
(
  local cams = for c in cameras where superClassOf c == camera collect c.name
  local lgts = for l in lights where superClassOf l == light collect l.name
  local mats = #()
  for o in objects where o.material != undefined do appendIfUnique mats o.material.name
  local groupHeads = for o in helpers where isGroupHead o collect o
  format "scene: %\n" (maxFilePath + maxFileName)
  format "objects: %  geometry: %  groups: %\n" objects.count geometry.count groupHeads.count
  format "cameras: %  %\n" cams.count cams
  format "lights: %  %\n" lgts.count lgts
  format "materials on objects: %\n" mats.count
  format "renderer: %  output size: % x %\n" (classOf renderers.current) renderWidth renderHeight
)
```

### S6. Recovery Point time (question 2)

Make any small change first so the scene has unsaved changes.

```maxscript
(
  local rpDir = maxFilePath + "_sthyra_recovery\\"
  makeDir rpDir all:true
  local rpFile = rpDir + (getFilenameFile maxFileName) + "_rp_test.max"
  local nameBefore = maxFilePath + maxFileName
  local dirtyBefore = getSaveRequired()
  local t0 = timeStamp()
  local ok = saveMaxFile rpFile clearNeedSaveFlag:false useNewFile:false quiet:true
  local secs = (timeStamp() - t0) / 1000.0
  format "saved: %  seconds: %\n" ok secs
  format "open scene still named the same: %\n" (nameBefore == maxFilePath + maxFileName)
  format "unsaved-changes mark before and after: % and %\n" dirtyBefore (getSaveRequired())
  format "size of the copy (MB): %\n" ((getFileSize rpFile) / 1048576.0)
  format "then, with no unsaved changes, time this in PowerShell:\n  Measure-Command { Copy-Item '%' '%' }\n" nameBefore (rpDir + "copy_test.max")
)
```

Delete the two test files afterwards.

### S7. Locked Set check time (question 3)

The fingerprint is the one the architecture defines: position, rotation, scale, vertex and face counts, bounding box, modifier list and parent, by object handle.

```maxscript
fn sthyraFingerprint o = (
  local counts = try (getPolygonCount o) catch #(0, 0)
  local s = stringStream ""
  format "%|%|%|%|%|%|%|%" o.inode.handle o.transform counts[1] counts[2] o.min o.max \
    (for m in o.modifiers collect (classOf m)) \
    (if o.parent == undefined then 0 else o.parent.inode.handle) to:s
  s as string
)
(
  local nodes = for o in objects where superClassOf o == GeometryClass collect o
  local t0 = timeStamp()
  local passA = for o in nodes collect (sthyraFingerprint o)
  local t1 = timeStamp()
  local passB = for o in nodes collect (sthyraFingerprint o)
  local t2 = timeStamp()
  local differ = 0
  for i = 1 to nodes.count where passA[i] != passB[i] do differ += 1
  format "objects: %  first pass (s): %  second pass (s): %\n" nodes.count ((t1 - t0) / 1000.0) ((t2 - t1) / 1000.0)
  format "differ with nothing changed (must be 0): %\n" differ
)
```

Counting faces makes Max work out each object's final shape, which is slow for Forest Pack, RailClone and proxy objects. If the first pass takes minutes, run it again on the architecture only (change the `where` test to match the names or layer of the objects that would be locked) and record both. A real Locked Set holds the building, not the planting.

### S8. A material through a library file (question 4)

Select one object whose material you want to test.

```maxscript
fn sthyraDiff a b label found = (
  if classOf a != classOf b then append found (label + ": class " + (classOf a as string) + " and " + (classOf b as string))
  else for p in getPropNames a do (
    local va = try (getProperty a p) catch undefined
    local vb = try (getProperty b p) catch undefined
    local here = label + "." + (p as string)
    if superClassOf va == textureMap or superClassOf va == material then sthyraDiff va vb here found
    else if (va as string) != (vb as string) do append found (here + ": " + (va as string) + " and " + (vb as string))
  )
  found
)
(
  local original = selection[1].material
  local libFile = @"D:\sthyra-stage0\results\q4_roundtrip.mat"
  local lib = MaterialLibrary()
  append lib original
  format "saved: %\n" (saveTempMaterialLibrary lib libFile)
  local back = (loadTempMaterialLibrary libFile)[1]
  local differences = sthyraDiff original back original.name #()
  format "differences: %\n" differences.count
  for d in differences do format "  %\n" d
)
```

Then the picture test: render a region with the original, assign `back` to the same object, render the same region, and compare the two at full size. Undo the assignment afterwards.

### S9. A region render by script with V-Ray GPU (question 6)

Set the viewport to a camera first. Take the renderer's exact name from S3's list and put it in the first line.

```maxscript
(
  -- renderers.current = <the V-Ray GPU name from S3>()
  showProperties renderers.current          -- find the property that limits render time, and set it to about a minute
  local picture = @"D:\sthyra-stage0\results\q6_region.png"
  local t0 = timeStamp()
  render renderType:#region region:#(200, 150, 600, 450) outputfile:picture vfb:false
  format "seconds: %  Max wrote a file: %\n" ((timeStamp() - t0) / 1000.0) (doesFileExist picture)
  vfbControl #help                          -- lists what V-Ray's own frame window accepts by script
)
```

Open the picture. If it is black or missing, the render went to V-Ray's own frame window: find the save command in the list `vfbControl #help` printed, use it to save, and record that this is the route that works.

### S10. The Vantage live link by script (question 7)

```maxscript
(
  local listing = stringStream ""
  macros.list to:listing
  seek listing 0
  while not eof listing do (
    local row = readLine listing
    if matchPattern row pattern:"*Vantage*" do format "%\n" row
  )
)
```

If `macros.list` does not accept `to:`, run `macros.list()` and search the Listener's output for "Vantage" by hand. Each line it finds has a category and a name; with Vantage open, try `macros.run "<category>" "<name>"` and see whether the link starts.

### S11. Listing a closed scene's files (question 8)

Run the first block in an empty Max, with the heavy scene closed. Put the real file name in.

```maxscript
(
  local sceneFile = @"D:\sthyra-stage0\scenes\heavy\SCENE_NAME.max"
  local t0 = timeStamp()
  local meta = getMAXFileAssetMetadata sceneFile
  format "seconds: %  entries: %\n" ((timeStamp() - t0) / 1000.0) (if meta == undefined then "none returned" else meta.count)
  if meta != undefined do for a in meta do format "%\t%\n" a.type a.filename
)
```

Then open the scene and run the second block.

```maxscript
(
  ATSOps.Refresh()
  local files = #()
  ATSOps.GetFiles &files
  format "asset tracking lists: %\n" files.count
  for f in files do format "%\n" f
)
```

Save both lists and compare them.

### S12. A failure inside one undo step (question 9)

```maxscript
(
  local probe = Box name:"Q9_probe" length:50 width:50 height:50 pos:[0,0,0]
  try (
    undo "Q9 probe" on (
      probe.pos = [100, 0, 0]
      probe.height = 999
      throw "deliberate failure"
    )
  ) catch (format "caught: %\n" (getCurrentException()))
  format "after the failure: position %  height %\n" probe.pos probe.height
  max undo
  format "after one undo:    position %  height %  (started at [0,0,0] and 50)\n" probe.pos probe.height
)
```

Write down both lines exactly. Then look at Edit > Undo: is there one entry, none, or two?

### S13. Relink a file path and put it back (question 10)

V-Ray scenes often use V-Ray's own bitmap map, which keeps its path under a different property name. If the first line finds nothing, run `showProperties` on one of the scene's maps to find the path property and adapt the script.

```maxscript
(
  local maps = getClassInstances BitmapTexture
  format "bitmap maps found: %\n" maps.count
  local m = maps[1]
  local original = m.filename
  local q10Dir = @"D:\sthyra-stage0\results\q10\"
  makeDir q10Dir all:true
  local moved = q10Dir + (filenameFromPath original)
  copyFile original moved
  undo "Q10 relink" on (m.filename = moved)
  format "after relink:  %\n" m.filename
  max undo
  format "after undo:    %  restored: %\n" m.filename (m.filename == original)
  m.filename = moved
  m.filename = original
  format "set back by hand, restored: %\n" (m.filename == original)
  showInterface ATSOps
)
```

The last line prints what Max's asset tracking offers for changing many paths at once. Record the names it lists for setting or retargeting paths.

## 9. Sources

- [Autodesk: controlling the renderer by MAXScript](https://help.autodesk.com/cloudhelp/2026/ENU/MAXScript-Help/files/MAXScript-Tools-and-Interaction/Interacting-with-the-3ds-Max/Render-Scene-Dialog/GUID-9175301C-13E6-488B-ABA6-D27CD804B205.html) (the region render rule in S9)
- [Autodesk: asset metadata in a scene file](https://help.autodesk.com/cloudhelp/2027/ENU/MAXScript-Help/files/MAXScript-Tools-and-Interaction/File-Access/3ds-Max-Scene-Files-Access/GUID-2AF2AFE0-1B22-4DA2-B0F9-CA3ADABCB6C6.html) (S11)
- The carrier's repository, `cl0nazepamm/3dsmax-mcp`: its README, `docs/ADVANCED.md`, changelog and the v2.0.1 release, read on 2026-12-09.
- Each tool's own repository, as listed in [tool locations](tool-locations.md).
- Not confirmed in any documentation found: `vrayVersion()`, the exact commands `vfbControl` accepts, `macros.list to:`, and the name of V-Ray GPU's time-limit property. Each has a fallback in its step.
