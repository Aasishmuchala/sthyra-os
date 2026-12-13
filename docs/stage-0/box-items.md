# What the workstation must prove: every marker in the code

Written by T26 from the code on 2026-12-12. Each row is one line that the marker count finds in `guard/src`, `max` and `app/electron`: `grep -rhn "\[box\]\|\[win\]\|\[key\]\|\[vendor\]" guard/src max app/electron | wc -l` in a Claude Code shell, which skips the files git ignores and binary files; outside it, `git grep --untracked -I -n -e <the same pattern> -- guard/src max app/electron | wc -l` counts the same lines (a plain `grep -r` also reads `max/.venv` and `__pycache__`). There are 136 rows: 122 markers and 14 lines the count matches that are not markers (listed last).

Tags: `[box]` needs 3ds Max on the workstation, `[win]` needs Windows, `[key]` needs the studio key or a service's key, `[vendor]` needs a vendor's written answer. A marker sits on code that no test here can prove; tested code carries none. When a row is proved, remove its marker in the code and its row here together, so the count and this list stay equal.

The rows are grouped by the eleven questions of the [architecture](../plan/02-architecture.md), section 14, then by what else they need. Line numbers are as of this writing; search for the sentence if the file has moved on.

## The eleven questions

### 1. Does the carrier stay stable on a scene that needs 170 GB or more?

| File and line | Tag | What to prove |
|---|---|---|
| `max/sthyra_max/pymxs_scene.py:434` | `[box]` | question 1: opening a scene by script with no dialogs, on a scene that needs 170 GB or more. |

### 2. How long does a Recovery Point take on that scene?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/areas/render.py:329` | `[box]` | question 2: saving the frozen copy of the heavy scene holds the Guard for as long as 3ds Max takes; measure it on the workstation and let the lock go during the save if it is long. |
| `guard/src/sthyra_guard/areas/scene_versions.py:192` | `[box]` | Stage 4 A3: saving a heavy scene takes long in 3ds Max and the Guard holds its lock until it is saved; measure it, and if it is long let the lock go and check the Project again afterwards (P2). |
| `guard/src/sthyra_guard/core/recovery.py:211` | `[box]` | Stage 0 question 2: how long `scene.save-copy` takes on a 900 MB scene, and that it leaves the scene open and its undo steps as they were. |
| `guard/src/sthyra_guard/core/recovery.py:423` | `[box]` | Stage 0 question 2: that 3ds Max opens the scene file again after it was replaced on disk, with no dialog. |
| `max/sthyra_max/pymxs_scene.py:427` | `[box]` | question 2: a copy saved without renaming the open scene, and how long it takes on a heavy scene. |

### 3. How long does the Locked Set check take with thousands of objects?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/core/after_check.py:13` | `[box]` | Stage 0 question 3: how long `scene.fingerprints` takes on a 4,812-object scene in 3ds Max, twice per step. |
| `max/sthyra_max/pymxs_scene.py:198` | `[box]` | 4.5 / question 3: paging over thousands of objects stays fast; layer counts match Max's layer manager. |
| `max/sthyra_max/pymxs_scene.py:314` | `[box]` | question 3: the fingerprint list (position, rotation, scale, counts, box, modifiers, parent) is stable across a save and reopen, and the check is fast with thousands of objects. |

### 4. Does a material saved to a library file come back identical?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/core/apply.py:138` | `[box]` | Stage 0 question 4: that `material.save-to-file` writes a .mat that `material.load-from-file` reads back with every map path and value as it was. |
| `max/sthyra_max/pymxs_scene.py:230` | `[box]` | question 4: maps found through the material's texture slots match what Max's asset tracker lists. |
| `max/sthyra_max/pymxs_scene.py:341` | `[box]` | question 4: a new material that no object uses stays alive until saved to a library file. |
| `max/sthyra_max/pymxs_scene.py:575` | `[box]` | question 4: a material saved to a library file comes back identical, maps included. |
| `max/sthyra_max/pymxs_scene.py:586` | `[box]` | question 4: the loaded material equals the one that was saved and keeps its name. |

### 5. Does each existing tool run in real Max as its tests say?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/adapters/film_apps.py:53` | `[box][win]` | film apps: find each of the four apps and its version on the workstation; until then none is found. |
| `guard/src/sthyra_guard/adapters/film_apps.py:57` | `[box][win]` | film apps: open each app with the Project's folder loaded, as its own command line or file allows. |
| `guard/src/sthyra_guard/core/submit.py:508` | `[box]` | Stage 0 E1: an Extension's Look runs in 3ds Max through the Extension host (T14); these are the sample's rows until it does. |
| `guard/src/sthyra_guard/core/submit.py:512` | `[box]` | Stage 0 E1: as above, through the Extension host. |
| `max/startup/sthyra_startup.py:18` | `[box]` | Appendix A: the installed Extensions folder is where the workstation's Extensions are, and Max can read it. |
| `max/sthyra_max/pymxs_scene.py:223` | `[box]` | Appendix A point 2: `select` of the nodes found by handle replaces the selection with exactly them, and `clearSelection` empties it. |

### 6. Can a region render be started, timed and saved by script with V-Ray GPU?

| File and line | Tag | What to prove |
|---|---|---|
| `max/sthyra_max/pymxs_scene.py:297` | `[box]` | question 6: a region render of the camera's view can be started, timed and saved by script with V-Ray GPU, and a render that passes the time limit can be stopped. |

### 7. Can the Vantage live link be started by script?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/adapters/vantage.py:40` | `[box][win]` | question 7: find Vantage and its version on the workstation; until then it reads as not installed. |
| `guard/src/sthyra_guard/adapters/vantage.py:44` | `[box]` | question 7: whether the Vantage live link can be started by script for one Max window; the fallback is one click in 3ds Max. |

### 8. Does the documented function for listing a closed scene's files work fully on heavy scenes?

| File and line | Tag | What to prove |
|---|---|---|
| `max/sthyra_max/pymxs_scene.py:274` | `[box]` | question 8: the asset tracker's file list is complete on a heavy scene, including closed-scene reads. |

### 9. Does a failed action inside one undo step leave the scene exactly as it was?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/maxlink/carrier.py:161` | `[box]` | Stage 0 C4: a text that raises leaves nothing in the scene and no entry in Max's undo list. |
| `guard/src/sthyra_guard/maxlink/carrier.py:241` | `[box]` | question 9: the Max side's undo group runs inside the carrier's own undo step for the text; a committed group is one step under `undo_label` and a cancelled one leaves no entry (Stage 0 C4). |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:34` | `[box]` | Stage 0 C4: the name of the field that says a rollback was incomplete (CHANGELOG 2.0 says the reply says so). |
| `guard/src/sthyra_guard/maxlink/template.py:25` | `[box]` | question 9: a drain changes nothing in the scene, so the carrier's undo step around it must leave no entry in Max's undo list (otherwise `undo.last` would take back that empty step instead of the newest Sthyra step). |
| `max/sthyra_max/pymxs_scene.py:602` | `[box]` | question 9: one `pymxs.undo(True, label)` step, and a failed action cancelled with `max undo` leaves the scene exactly as it was. Two sources describe this differently. |
| `max/sthyra_max/pymxs_scene.py:623` | `[box]` | question 9: `max undo` takes back exactly the newest Sthyra step, and Max's list is not cleared under it. |

### 10. Can a file path be relinked by script and reversed?

| File and line | Tag | What to prove |
|---|---|---|
| `max/sthyra_max/pymxs_scene.py:544` | `[box]` | question 10: a file path can be relinked by script and reversed, including a change of file name. |

### 11. Which versions of Max, V-Ray and Vantage are installed today?

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/maxlink/carrier.py:98` | `[box][win]` | 5: the program file of the installed 3ds Max; STHYRA_MAX_EXE overrides it. |
| `max/sthyra_max/pymxs_scene.py:267` | `[box]` | 4.5 / question 11: the settings listed for the installed V-Ray version. |
| `max/sthyra_max/pymxs_scene.py:564` | `[box]` | 4.6 / question 11: a render setting written by name reads back the same on the installed V-Ray. |

## Everything else

### The carrier and the Max link (Stage 0 A3, C1 to C4; architecture 5)

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/cli_approval.py:50` | `[box]` | Stage 0 C1: prove Claude Code's shell on the workstation has CLAUDECODE set (it does in Claude Code on this Mac), and that the shell is denied or kept from <data>/secrets/ there. |
| `guard/src/sthyra_guard/cli_claude.py:65` | `[box]` | Stage 0 C1: prove Claude Code on the workstation connects with exactly this command and lists the two Guard tools. |
| `guard/src/sthyra_guard/core/max_area.py:493` | `[box]` | Stage 0 A3: a window opened through the carrier answers under the carrier's own instance id. |
| `guard/src/sthyra_guard/core/scene_values.py:88` | `[box]` | Stage 0 C2: confirm these ranges against what 3ds Max and V-Ray accept on the workstation. |
| `guard/src/sthyra_guard/maxlink/carrier.py:31` | `[box]` | 5: how often the Max windows are asked for their queued events; each ask is one short call on Max's main thread. |
| `guard/src/sthyra_guard/maxlink/carrier.py:140` | `[box]` | Stage 0 C3 step 5: a call held by a dialog does not run once the dialog closes (C3 treats it as refused). |
| `guard/src/sthyra_guard/maxlink/carrier.py:173` | `[box]` | Stage 0 C2: the carrier gives back the `result` variable (a str) unchanged; a dict is read the same way. |
| `guard/src/sthyra_guard/maxlink/carrier.py:284` | `[box]` | 5: a Max started here appears in the carrier's list once its startup file has run. |
| `guard/src/sthyra_guard/maxlink/carrier.py:299` | `[box]` | 5: Max's callbacks have queued the artist's own selection, open, save and reset by the time this runs. |
| `guard/src/sthyra_guard/maxlink/carrier.py:420` | `[box]` | Stage 0 C2: `ran_in` says where the text ran; with where="max" it is always "max". |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:60` | `[box]` | Stage 0 C2: whether the reply arrives as JSON text or as a dict. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:83` | `[box]` | Stage 0 C2: an error given as a bare string, either a code or a sentence. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:88` | `[box]` | Stage 0 C3: whether these flags sit in the error or beside it. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:103` | `[box]` | Stage 0 C1: the list sits under `result`, and under `instances` inside it or as the result itself. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:146` | `[box]` | Stage 0 A3: `maxmcp.mx` is the module a separate Python process imports (ADVANCED.md names the package). |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:148` | `[box]` | Stage 0 A3: the carrier's tools are reached as `mx.tools.<name>(**arguments)` from outside a script too. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:156` | `[box]` | Stage 0 C1: `list_max_instances()` takes no arguments, names each window's pid, and does not move the selection (it is called outside the lock, so a long run elsewhere does not hold up the window list). |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:170` | `[box]` | Stage 0 C3: `select_max_instance(pid=...)` aims every later call at that window. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:175` | `[box]` | Stage 0 C2: `run_python(code=, timeout_s=, where="max", expected_pid=)` from a separate process. |
| `guard/src/sthyra_guard/maxlink/carrier_client.py:195` | `[box]` | Stage 0 C2: `mx.MaxToolError` is raised before anything reaches Max (CHANGELOG 2.0). |
| `guard/src/sthyra_guard/maxlink/template.py:19` | `[box]` | Stage 0 C2: the carrier hands back the text's `result` variable (CHANGELOG 2.0 names it), a str, unchanged; and Max's startup file has put `sthyra_max` on the path of Max's own Python. |

### The Max-side package in real 3ds Max (architecture 4.4 to 4.8)

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/areas/delivery.py:239` | `[box]` | delivery: gather the scene and the files it depends on into the pack with 3ds Max's own archive (paths remapped); until then they are listed. |
| `guard/src/sthyra_guard/areas/scene_health.py:1018` | `[box]` | Stage 10 A4: a drawing revision is the world's data. Importing a DWG by script beside the model, and whether its names and layers survive the import, wait for a one-day probe on the workstation. |
| `guard/src/sthyra_guard/core/apply.py:194` | `[box]` | 4.6: in 3ds Max a material the scene lacks comes from the Studio Library's .mat file; until then a plain material of that name is made. |
| `guard/src/sthyra_guard/core/apply.py:253` | `[box]` | 4.6: which modifier class a reshape adds in 3ds Max; the stand-in takes the Change's own words. |
| `guard/src/sthyra_guard/library/holding.py:54` | `[box]` | architecture 8 (Sources): open a downloaded scene file in a background 3ds Max with its embedded scripts blocked, as a background job, and say what it found. Until that is proven on the workstation the check waits. |
| `guard/src/sthyra_guard/library/holding.py:57` | `[box]` | architecture 8 (asset checks): count polygons, read scale, format, proxy and renderer fit of a downloaded asset in a background 3ds Max. Until that is proven on the workstation the check waits. |
| `max/startup/sthyra_startup.py:21` | `[box]` | 4.4: Max runs this file at startup (from its startup scripts folder) on the installed Max's Python. |
| `max/startup/sthyra_startup.py:23` | `[box]` | 6: real Max has no table of known Free Scripts; the Guard sends the code and Max runs it. Until that path is built and proven, the table is empty. |
| `max/sthyra_max/pymxs_scene.py:190` | `[box]` | 4.5: the summary's fields (units text, gamma, version number) read the way Stage 0's Max reports them. |
| `max/sthyra_max/pymxs_scene.py:213` | `[box]` | 4.5: handles from a saved Locked Set still find their objects after the scene is saved and reopened. |
| `max/sthyra_max/pymxs_scene.py:217` | `[box]` | 4.5: the selection read is the artist's current selection, in Max's order. |
| `max/sthyra_max/pymxs_scene.py:251` | `[box]` | 4.5: camera type names read the same as the Add action's type names. |
| `max/sthyra_max/pymxs_scene.py:256` | `[box]` | 4.5: light properties vary by light class; Stage 0 lists which ones V-Ray and Physical lights expose. |
| `max/sthyra_max/pymxs_scene.py:288` | `[box]` | 4.5: the viewport grab keeps the artist's viewport as it was and writes a picture of the active view. |
| `max/sthyra_max/pymxs_scene.py:335` | `[box]` | 4.7: the scene's unsaved-changes flag is right after edits made by scripts or other add-ons in Max. |
| `max/sthyra_max/pymxs_scene.py:357` | `[box]` | 4.5: the light classes named by the Add action exist in the installed Max and V-Ray. |
| `max/sthyra_max/pymxs_scene.py:369` | `[box]` | 4.5: the camera classes named by the Add action exist in the installed Max and V-Ray. |
| `max/sthyra_max/pymxs_scene.py:381` | `[box]` | 4.5: each simple shape takes its size from the size list the way the stand-in's counts assume. |
| `max/sthyra_max/pymxs_scene.py:396` | `[box]` | 4.5: a layer made by script shows in the layer manager and survives a save. |
| `max/sthyra_max/pymxs_scene.py:403` | `[box]` | 4.5: a merge brings in the file's objects, selects exactly those, and names that clash are renamed. |
| `max/sthyra_max/pymxs_scene.py:421` | `[box]` | 4.5: Save As renames the open scene and clears its unsaved flag. |
| `max/sthyra_max/pymxs_scene.py:441` | `[box]` | 4.6: assigning keeps the old material alive long enough for the Change Record to save it to a file. |
| `max/sthyra_max/pymxs_scene.py:461` | `[box]` | 4.6: a property set by name reaches the same value the panel shows, for lights, materials and objects. |
| `max/sthyra_max/pymxs_scene.py:484` | `[box]` | 4.6: moving, turning and scaling by script use world units and degrees, and a parent's move carries children. |
| `max/sthyra_max/pymxs_scene.py:500` | `[box]` | 4.6: a modifier added on top of the stack, never collapsed, with a name that does not clash. |
| `max/sthyra_max/pymxs_scene.py:523` | `[box]` | 4.6: removing a modifier by name puts the stack back exactly as it was before the Change. |
| `max/sthyra_max/pymxs_scene.py:533` | `[box]` | 4.6: an object moved to the hidden, frozen Sthyra layer is still found by its handle and returns whole. |
| `max/sthyra_max/pymxs_scene.py:631` | `[box]` | 4.8: the four Max callbacks fire on the artist's own actions and on Sthyra's, and are removed on exit. |

### Windows: the data folder, secrets, keys, processes and packaging

| File and line | Tag | What to prove |
|---|---|---|
| `app/electron/conversation/options.ts:74` | `[win]` | 11, C8: prove the SDK's process starts on Windows with PATH and these three folders only (SystemRoot and TEMP may be needed). |
| `app/electron/guardProcess.ts:204` | `[win]` | T27: the packaged app runs the bundled Guard with the bundled uv and Python, and no process group exists. |
| `app/electron/guardProcess.ts:292` | `[win]` | T27: stop the bundled Guard's whole process tree on Windows (taskkill /T), proved on the workstation. |
| `app/electron/paths.ts:88` | `[win]` | C6: confirm %LOCALAPPDATA%\Sthyra OS\ on the workstation, with the secrets/ ACL set by the Guard. |
| `app/electron/paths.ts:175` | `[win]` | T27: the bundled uv.exe and Python 3.13 runtime under <resources>/guard/runtime/, placed on the workstation (packaging step 2). |
| `app/electron/paths.ts:181` | `[win]` | T27: an environment made offline from the wheelhouse (packaging step 3), proved by a first start on the workstation. |
| `guard/src/sthyra_guard/__main__.py:80` | `[win]` | C6: prove on the workstation that this reports a running Guard as alive and an ended one as not. |
| `guard/src/sthyra_guard/areas/projects_area.py:78` | `[win]` | linked folders: a NAS folder that does not answer can hold this check for long on Windows; give it a time limit. |
| `guard/src/sthyra_guard/config.py:21` | `[win]` | C6: confirm %LOCALAPPDATA% is the folder the installer and the Electron app agree on. |
| `guard/src/sthyra_guard/keys/store.py:50` | `[win]` | architecture 11: the Guard with the carrier on the workstation keeps the studio's keys in the credential store. |
| `guard/src/sthyra_guard/keys/windows.py:38` | `[box][win]` | architecture 11: advapi32's CredWriteW, CredReadW, CredDeleteW and CredFree load and bind with these CREDENTIALW and FILETIME layouts. |
| `guard/src/sthyra_guard/keys/windows.py:84` | `[box][win]` | architecture 11: CredWriteW keeps the key under "Sthyra OS/<keyId>" for this account, across restarts. |
| `guard/src/sthyra_guard/keys/windows.py:104` | `[box][win]` | architecture 11: CredDeleteW forgets the key; a key that is not there is not an error. |
| `guard/src/sthyra_guard/keys/windows.py:119` | `[box][win]` | architecture 11: CredReadW finds the key stored, it reads back byte for byte, and CredFree frees it at once. |
| `guard/src/sthyra_guard/library/scanners.py:65` | `[box][win]` | architecture 8 (Sources): confirm on the workstation where MpCmdRun.exe is (it can also sit under ProgramData\Microsoft\Windows Defender\Platform\<version>\), and that it exits 0 when nothing is found and 2 when a threat is found, and how long a 1 GB download takes. |
| `guard/src/sthyra_guard/library/scanners.py:69` | `[box][win]` | as above: the exit code for "nothing found" |
| `guard/src/sthyra_guard/library/scanners.py:70` | `[box][win]` | as above: the exit code for "a threat was found" |
| `guard/src/sthyra_guard/library/scanners.py:75` | `[box][win]` | architecture 8 (Sources): run Microsoft Defender's scan of one file or folder on the workstation. |
| `guard/src/sthyra_guard/secrets.py:36` | `[win]` | C6: restrict the secret files to the person's account with an ACL; mode bits do not do it there. |

### The studio key and paid services

| File and line | Tag | What to prove |
|---|---|---|
| `app/electron/conversation/options.ts:183` | `[key]` | 7: confirm the Role model aliases (fable, opus, sonnet) resolve for the studio key's account. |
| `app/electron/conversation/options.ts:207` | `[key]` | 7: confirm the Coordinator's model alias resolves for the studio key's account. |
| `guard/src/sthyra_guard/adapters/desk.py:41` | `[key]` | Desk: read the Project's deadlines and tasks from Sthyra Desk at its address, with the key the owner stores, and find which Desk project links this one (a Project is linked from Desk); until then none is linked. |
| `guard/src/sthyra_guard/adapters/picture_provider.py:75` | `[key]` | Stage 9: Higgsfield and Runway are asked here once the studio stores each key and their calls are written; until then no Quote is made for a picture. |
| `guard/src/sthyra_guard/adapters/picture_provider.py:83` | `[key]` | Stage 9: send the source picture and the instruction to the service, write its answer at order.dest. |
| `guard/src/sthyra_guard/areas/delivery.py:358` | `[key]` | Desk: hand the pictures to Sthyra Desk for the client's review, with its address and key; until then the hand-off is recorded here only. |
| `guard/src/sthyra_guard/areas/pictures.py:329` | `[key]` | C7: confirm both limits against the live model with the studio key (Anthropic documents 1568 px and 5 MB). |
| `guard/src/sthyra_guard/core/ai_turns.py:102` | `[key]` | C8: confirm with live calls before the first paid use that no call's usage passes its reservation: a picture counts at most PICTURE_TOKENS_MOST tokens, the API's framing at most PROMPT_FRAME_TOKENS, and the model writes at most max_tokens. What the API adds around the text a body carries (turn markers, the tool-use preamble of a few hundred tokens). |
| `guard/src/sthyra_guard/core/model_prices.py:42` | `[key]` | C8: confirm before the first paid use: Anthropic's published prices as read on 12 Dec 2026 (platform.claude.com/docs/en/about-claude/pricing), US cents per million tokens. Columns: base input, 5-minute cache write, 1-hour cache write, cache read, output. |
| `guard/src/sthyra_guard/library/catalog_world.py:786` | `[key]` | Sketchfab: its official route on the studio's account, one asset at a time with the artist present, needs the studio's key and a Connector of its own. Until then a person downloads. |
| `guard/src/sthyra_guard/server/anthropic_proxy.py:79` | `[key]` | C8: the studio key and a live conversation through this address are proved with the key the owner stores; the workstation must reach it directly (no proxy setting is read). |

### Vendors' answers and the render manager trial

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/adapters/render_manager.py:72` | `[vendor]` | Pulze RenderFlow trial: its job, queue and Pool calls are written here once the trial confirms them. |
| `guard/src/sthyra_guard/adapters/render_manager.py:79` | `[box]` | Pool: whether a Pool workstation renders the frozen .max as it is or needs a V-Ray scene exported from it first; prove one job from a frozen copy on the workstation before this sends anything. |
| `guard/src/sthyra_guard/areas/render.py:42` | `[vendor]` | Chaos licence counting: how many render licences one send takes is counted once Chaos answers in writing. |
| `guard/src/sthyra_guard/connectors/ambientcg.py:20` | `[vendor]` | ambientCG: confirm the host that `rawLink` redirects to and that v2 stays served (its page says v2 gets no updates; v3 exists under /api/v3/assets with answer fields the documentation does not show). |
| `guard/src/sthyra_guard/connectors/polyhaven.py:23` | `[vendor]` | Poly Haven: confirm the hosts the live answers name for files (the download host) and thumbnails, and whether the API asks for a particular client name; these hosts are written from the documentation and memory. |
| `guard/src/sthyra_guard/core/quotes.py:9` | `[vendor]` | The vendors' terms set those prices; no Connector in the sample world carries one yet. Until one does: - in carrier mode the request is refused `invalid-amount`: the Guard has no price it can vouch for; - in stand-in and test modes the request's amount stands, as the sample's vectors send it (a departure named in the hand-back of T7: the plan's price rule and the vectors P1 to P3 cannot both hold without a price list). |

### Models and measurements of later stages

| File and line | Tag | What to prove |
|---|---|---|
| `guard/src/sthyra_guard/library/index/lookalike_gpu.py:10` | `[box]` | ADR-0010: set by the model chosen in Stage 2 |
| `guard/src/sthyra_guard/library/index/lookalike_gpu.py:13` | `[box]` | ADR-0010: load the Stage 2 model onto the workstation's GPU and prove its matches on the real Library. |
| `guard/src/sthyra_guard/pictures/preservation.py:22` | `[box]` | Stage 9: measure this pass mark on twenty real renders against the owner's own judgement (roadmap Stage 9, at least 18 of 20). |

## Lines the count matches that are not markers

Nothing to prove. They are counted because the check is a plain text search.

| File and line | Why it matches |
|---|---|
| `app/electron/preload.test.ts:41` | Python or TypeScript indexing by `key`, not a marker |
| `guard/src/sthyra_guard/connectors/polyhaven.py:111` | Python or TypeScript indexing by `key`, not a marker |
| `guard/src/sthyra_guard/core/apply.py:267` | Python or TypeScript indexing by `key`, not a marker |
| `guard/src/sthyra_guard/core/apply.py:269` | Python or TypeScript indexing by `key`, not a marker |
| `guard/src/sthyra_guard/core/rules.py:225` | Python or TypeScript indexing by `key`, not a marker |
| `max/sthyra_max/pymxs_scene.py:4` | names the tag in a sentence; the markers it means are listed above |
| `max/sthyra_max/pymxs_scene.py:163` | Python or TypeScript indexing by `key`, not a marker |
| `max/sthyra_max/pymxs_scene.py:240` | Python or TypeScript indexing by `key`, not a marker |
| `max/sthyra_max/pymxs_scene.py:330` | Python or TypeScript indexing by `key`, not a marker |
| `max/sthyra_max/pymxs_scene.py:331` | Python or TypeScript indexing by `key`, not a marker |
| `max/tests/fake_pymxs/__init__.py:4` | names the tag in a sentence; the markers it means are listed above |
| `max/tests/fake_pymxs/__init__.py:209` | Python or TypeScript indexing by `key`, not a marker |
| `max/tests/fake_pymxs/__init__.py:218` | Python or TypeScript indexing by `key`, not a marker |
| `max/tests/fake_pymxs/__init__.py:225` | Python or TypeScript indexing by `key`, not a marker |
