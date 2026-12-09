# Sthyra OS: architecture

Status: accepted design, 2026-12-09. Nothing here is built yet.

Anything marked **[box]** must be proven in real 3ds Max on the Windows workstation before it counts as true. Words with capitals (Guard, Change, Library) are defined in [GLOSSARY.md](../../GLOSSARY.md). The reasons behind each choice are in the [decision records](../adr/).

## 1. The shape

```
 Artist
   |  chat, approvals, before and after
   v
+----------------------- workstation (one Seat) ------------------------+
|                                                                       |
|  Sthyra OS app (Electron, TypeScript)      Claude Code (stage 0 only) |
|    - screens                                      |                   |
|    - conversation loop and Roles ----+            |                   |
|         |                            | tool calls, localhost          |
|         | approvals, events          v            v                   |
|  +------------------- Guard (Python service) --------------------+    |
|  | levels, Locked Set, approvals, Change Records, Recovery       |    |
|  | Points, History, keys, spend, jobs, Connectors, Library index |    |
|  +------+----------------------+-----------------------+---------+    |
|         | named pipe           | files                 | HTTPS        |
|         v                      v                       v              |
|  3ds Max process         Project folder,        outside services      |
|    - carrier             Library folders        (media, Sources,      |
|    - Sthyra Max-side     (NAS or drives)         Desk, render         |
|      package                                     manager)             |
|    - Extensions                                                       |
|    - V-Ray, Max Plugins                                               |
+-----------------------------------------------------------------------+
        conversation loop  --HTTPS-->  Anthropic API
```

Two rules hold the whole design together:

1. **Only the Guard talks to 3ds Max.**
2. **The AI can reach nothing except the Guard.** It has no file access to scenes, no shell on the workstation and no direct line to Max.

## 2. The parts

| Part | What it is | Language | First needed |
|---|---|---|---|
| **Guard** | One long-running local service per Seat. Every action passes through it. | Python | Stage 0 (skeleton), Stage 1 |
| **Carrier** | Our pinned copy of the MIT community bridge: a small plugin inside Max plus a named pipe per Max process. | C++ (theirs), read through by us | Stage 0 |
| **Sthyra Max-side package** | Our code loaded inside Max at startup. It holds the fixed list of Typed Actions and calls the Extensions. | Python (pymxs) | Stage 0 (Look only), Stage 1 |
| **Extensions** | Your existing Max tools, wrapped as they are. | Python | Stage 1 onward |
| **Conversation loop** | Runs the chat and the Roles on the Claude Agent SDK. | TypeScript | Stage 3 (Claude Code stands in before that) |
| **Sthyra OS app** | The screens: Projects, chat, approvals, results, Hub, Library, History. | Electron, TypeScript | Stage 3 |
| **Library index** | Thumbnails, tags and look-alike search over linked folders, built by a model on the workstation. | Python | Stage 2 |
| **Connectors** | Signed-in links to outside services, hosted by the Guard. | Python | Stage 2 onward |
| **Render manager** | Bought, not built. Sthyra OS submits and watches jobs. | Vendor product | Stage 8 |

## 3. How the parts talk

| From | To | How | What crosses |
|---|---|---|---|
| App screens | Guard | HTTP on localhost, plus a live event stream | Approvals, progress, History, results |
| Conversation loop (or Claude Code) | Guard | MCP over localhost HTTP, with a per-machine secret | Tool calls and their results |
| Conversation loop | Anthropic API | HTTPS | Chat text; images only on Cloud Allowed Projects |
| Guard | Carrier | Named pipe, one per Max process | One call: "run action X with these values" |
| Carrier | Max-side package | In-process, on Max's main thread | The same call, executed |
| Max-side package | Extensions, V-Ray, Max Plugins | Python and MAXScript calls | Scene operations |
| Max-side package | Guard | Events back through the pipe | Selection changed, file opened or saved, Max busy |
| Guard | Project and Library folders | File reads and writes | History, Change Records, Recovery Points, outputs |
| Guard | Outside services | HTTPS through a Connector | Only what the Project setting allows; keys never leave the Guard |

The Guard is one process that both the app and Claude Code connect to. That is why it speaks MCP over a local web port and not as a program each chat client starts for itself: it has to keep one connection to Max and one record of what happened.

## 4. The Guard

### 4.1 What it is responsible for

- Deciding the level of every request: Look, Add or Change.
- Refusing anything that would reshape, move or delete an object in the Locked Set.
- Building the before-and-after list for a Change and holding the Change until a person decides.
- Running the action in Max as one undo step, then checking what actually happened.
- Writing the Change Record and the History entry.
- Taking and restoring Recovery Points.
- Keeping keys, quoting costs and enforcing the monthly cap per Project.
- Applying the Project setting: on an NDA Project, no image, drawing or file goes to any outside service, and tool results sent to the AI contain text only.
- Reporting honestly when Max is busy, blocked by a dialog or gone.

### 4.2 Three kinds of request

| Kind | Example | How its level is known | How it is recorded |
|---|---|---|---|
| **Typed Action** | "assign this material to these objects" | Fixed in our own list | Exact, written by the Guard |
| **Extension Command** | MatForge "build material from photo" | Declared by the Extension | Handed back by the Extension in a common form, then checked by the Guard |
| **Free Script** | Code the AI writes for one occasion | Unknown, so always a Change at the strictest setting | Cannot be recorded; a Recovery Point stands in |

After any Extension Command or Free Script the Guard runs a cheap check of its own: object count, material assignments and the Locked Set are compared before and after. An Extension that changed more than it declared is caught here. **[box]** The cost of this check on a heavy scene must be measured.

### 4.3 The path of one Change

Example: "make the selected wall travertine, like this photo".

1. The AI reads the selection and its current material (Look; no approval).
2. The AI asks MatForge to build a material from the photo. This is an Add: it creates a new material and touches nothing. MatForge's paid step is quoted first, and the quote is shown.
3. The AI asks to assign the new material to the selection. This is a Change.
4. The Guard resolves the objects, confirms a material change is allowed on them, and builds the list: object, old material, new material.
5. The Guard renders the "before" region and shows the list. The request now waits.
6. The artist approves. Approval comes through the Guard's own window or the app, never through the AI (see 4.4).
7. The Guard runs the assignment in Max as one undo step and writes the Change Record.
8. The Guard renders the "after" region and shows both pictures side by side.
9. The artist chooses **Keep** or **Reverse**. Either way the choice goes into History, where later sessions can learn from it.

So there are two human decisions: permission to try, and the verdict on the result.

A waiting request must not depend on a tool call staying open for minutes. The tool returns "awaiting decision" with an id at once, and the AI then calls a short "check decision" tool. This works in any chat program.

### 4.4 Approval comes from a person

The AI can ask for a Change. It cannot approve one. Approval is given in a window the AI has no way to write to:

- **Stage 0 (Claude Code):** the Guard serves a small local page showing the list and the pictures, with Approve and Reject.
- **The app:** the same Guard service, shown as the app's approval screen.

Because the Guard owns this step, approval never depends on what a chat program can display or on its own permission prompts.

A **Standing Approval** is stored by the Guard, set by the artist in that same window, limited to one kind of Change on a named group of objects, and dropped when the session ends.

### 4.5 The Locked Set

- Stored per Project as a list of object handles (Max's persistent identifier for an object within a scene) with a fingerprint for each: position, rotation, scale, vertex and face counts, bounding box, modifier list, parent.
- Named by the artist at Project setup. The AI may propose ("these 312 objects look like the building"); nothing is locked or unlocked without the artist.
- Checked **before** a Change: a Typed Action aimed at a locked object's shape, position or existence is refused outright.
- Checked **after** every Extension Command and Free Script: fingerprints are recomputed. If one differs, the Guard undoes the step; if undo does not restore it, the Guard offers the Recovery Point.
- New CAD imports arrive locked.

### 4.6 Change Records: how each kind of Change is made reversible

| Kind of Change | What the record keeps | How it is reversed later |
|---|---|---|
| Material assigned | The objects, and the old material itself saved into a small library file | Old material loaded back and assigned again |
| Value changed (light, material value, render setting) | Property, value before, value after | The before value is written back |
| Object moved, turned or scaled | Position before and after | The before position is written back |
| Object removed | Nothing is deleted. The object is **set aside** on a hidden, frozen Sthyra layer | Returned to its original layer |
| Shape changed | The change is made as a modifier on top, or on a copy while the original is set aside. Nothing is collapsed | Modifier removed, or original returned |
| File paths relinked | Old path and new path for each file | Old paths written back |
| Extension Command or Free Script that cannot say what it did | Nothing reliable | Recovery Point |

Two details matter:

- Max discards a material that no object uses once the scene is saved and reopened. That is why the old material is saved to a file inside the Project's Sthyra folder, not just remembered. **[box]**
- If the artist has changed the same object again since, reversal does not overwrite silently. It shows which objects differ and asks.

Max's own undo is used for the immediate "undo that" within a session. It is not relied on for anything later, because Max clears its undo list on file operations and some plugins clear it too.

### 4.7 Recovery Points

- Taken at the start of an AI session and before any Change that a record cannot reverse (Free Scripts, true deletion, some Extension Commands).
- If the scene has no unsaved changes, the Recovery Point is an ordinary file copy made outside Max, which is fast. Otherwise Max saves a copy without renaming the open scene. **[box]** Save time on a heavy scene must be measured; it decides how often this is tolerable.
- Kept beside the scene in a recovery folder, last five by default, never inside the small Sthyra folder.
- Restoring one is itself a Change at the strictest setting.

### 4.8 When things go wrong

| Situation | What the Guard does |
|---|---|
| Max is busy (rendering, long operation) | Waits, tells the artist, never interrupts |
| A dialog is open in Max | Reports "a dialog is waiting in Max" and stops |
| An action fails halfway | Cancels the undo step so nothing partial remains, reports the error |
| Max stops responding or closes | Marks the session interrupted in History and offers the last Recovery Point when Max is back |
| An Extension changes more than it declared | Undoes the step, reports the Extension, offers the Recovery Point |
| The open scene is not part of the Project | Refuses to act until the artist attaches it |
| Spending would pass the Project's cap | Stops and asks the artist |

## 5. The bridge

- **Carrier.** Our own copy of `cl0nazepamm/3dsmax-mcp`, fixed at a version we have read. It already handles Max's single thread, several Max windows (one pipe each) and reports of "busy", "not responding" and "blocked by dialog". It also allows any Python to be run inside Max, so it is never registered with a chat program. Only the Guard connects to it.
- **Max-side package.** Loaded when Max starts. It exposes one entry point: "run action X with these values". The Guard never sends loose code through the carrier, except an approved Free Script through a second, separate entry point.
- **Events.** The Max-side package listens for selection changes, file open and save, and scene resets, and forwards them to the Guard, so the app can always show the Attached Scene, its file name and what is selected.
- **Several Max windows.** The Guard lists every running Max. An AI session attaches to exactly one, and that scene's file name appears in every plan and approval.
- **Second carrier.** Autodesk's own MCP server arrived in 3ds Max 2027.3 as a Tech Preview. Because approvals live in the Guard, swapping carriers later changes no rule ([ADR-0001](../adr/0001-own-bridge-actions-over-a-borrowed-carrier.md)).

### Typed Actions, first version

| Level | Actions |
|---|---|
| **Look** | scene summary; list objects (in pages, never the whole scene at once); selection; one object's details; one material's details; cameras; lights; render settings; files the scene depends on and which are missing; viewport grab; region render to a picture |
| **Add** | create material; create light; create camera; create simple object; merge an asset onto a Sthyra layer; create layer; save the scene as a new numbered version |
| **Change** | assign material; set a listed property; move, turn or scale; change render settings; relink file paths; set objects aside; reverse a Change; restore a Recovery Point; propose a Free Script |

"Set a listed property" is deliberately narrow: each property the AI may change is named in our list, with its allowed range. The list grows as Slices need it.

## 6. Extensions and the Hub

**The Extension contract** (hand-wired for the first three, then drawn into the SDK):

- A description: name, version, what it needs (renderer, Max Plugins, versions), which outside services it calls and what data leaves.
- A list of commands. Each has a level (Look, Add or Change), named inputs, and a statement of what it returns.
- Every command returns the same result shape: succeeded or failed, what it created, a Change Record in the common form (object, property, before, after), and messages for the artist.
- It reaches the scene only through the Max-side package, so the Guard's checks always apply.

**Your existing tools as Extensions:**

| Tool | Becomes | Stage | Where the code is (checked 2026-12-09) |
|---|---|---|---|
| MatForge | Material from a reference photo | 1 | GitHub `material-creation-3dsMax`, last pushed 2026-11-16 |
| MaxSlim | Scene slimming | 4 | GitHub `maxslim`, 2026-07-21 |
| MaxOptimizer | Scene optimising | 4 | GitHub `3dsProxy`, 2026-07-17 |
| MaxRescue | Memory reduction for heavy scenes | 4 | GitHub `maxrescue`, 2026-08-23 |
| MaxGaffer | Lighting match from a reference | 5 | GitHub `3DSL`, 2026-07-19; an older copy (v0.9.3) on the Mac |
| MaxDirector | Camera and shot proposals | 5 | GitHub `maxdirector`, 2026-07-14 |
| MaxFarm (Max-side part) | Camera move out to film | 9 | **Not found** on the Mac or on GitHub |
| PLATE | Separate app, opened with the Project loaded | 9 | GitHub `plate`, 2026-10-19 |
| STAFFAGE | Separate app, opened with the Project loaded | 9 | **Not found** on the Mac or on GitHub |
| Render to Film | Separate app, opened with the Project loaded | 9 | On the Mac, and GitHub `RENDERTOFILM`, 2026-11-02 |

The tool folders that my notes placed on the Mac's Desktop are gone from it. Stage 0 therefore starts by collecting every tool onto the Windows workstation and confirming that GitHub holds the latest version of each. Appendix A lists what the tools can be called with today, for the code that could be read.

**The Hub** shows three lists and never mixes them:

- **Max Plugins** found in the Attached Scene's Max: name, version, and whether each Extension that needs it is satisfied. Sthyra OS does not install, update or license these.
- **Extensions:** version, commands with their levels, recent runs, errors, on or off.
- **Connectors:** signed in or not, class of Source, what data it sends out, spend this month.

## 7. The AI

- **Conversation loop.** Built on the Claude Agent SDK ([ADR-0007](../adr/0007-claude-only-conversation-loop.md)). It holds the chat, calls Guard tools, runs Roles as sub-agents and saves sessions so work can resume.
- **What the AI is given at the start of a session:** the Project's identity and setting, its Standing Rules, a short scene summary, and a digest of recent History (what was kept, what was reversed and why). This is how "do not ask again what the Project already knows" is met.
- **Roles.** Each has its own instructions, its own tools and a ceiling. The ceiling is enforced twice: the Role is given only the tools at or below its ceiling, and the Guard checks the Role's identity on every call.

| Role | Ceiling | Does | Arrives |
|---|---|---|---|
| Coordinator | Look | Takes the request, plans, hands work to Roles, tracks production steps | Stage 1 |
| Material | Change, materials only | Builds, finds and assigns materials | Stage 1 |
| Technical | Look, later Change for path fixes | Scene health, missing files, version checks | Stage 1 |
| Creative Director | Look | Reviews results against references and Standing Rules | Stage 5 |
| Lighting | Change, lights only | Reads and sets lighting | Stage 5 |
| Asset | Add | Finds and places assets | Stage 7 |
| Rendering | Look, plus job submission | Prepares and submits renders | Stage 8 |
| Visualisation | No scene access | Finish and Concept pictures, film hand-off | Stage 9 |
| Landscape | Add | Planting | Stage 10 |
| Modelling | Add, later Change | Simple geometry, components | Stage 10 |

The brief's "Project Manager Agent" is the Coordinator. People, tasks and deadlines stay in Desk ([ADR-0002](../adr/0002-desk-keeps-clients-people-tasks-deadlines.md)).

- **Models.** The Coordinator and Creative Director use the most capable Claude model; working Roles use a cheaper one. The app lets you set this per Role.
- **Workflows.** A saved, named list of Typed Actions and Extension Commands with approval points. The AI writes one from a sentence; the artist runs it again later. No canvas in year one.
- **Standing Rules and History.** The AI may propose a Standing Rule; only a person confirms it. History is written by the Guard, never by the AI, and is append-only.

## 8. Projects, Libraries and storage

```
<project folder, wherever it already is>
  .sthyra/
    project       name, Cloud Allowed or NDA, linked folders, Desk link
    rules         Standing Rules
    locked-set    handles and fingerprints
    history/      one append-only file per Seat per month
    changes/      one small folder per Change Record
  _sthyra_recovery/   Recovery Points, last five

%LOCALAPPDATA%\Sthyra OS\   (per workstation, never on the NAS)
    index         search index for Projects and Libraries
    thumbnails
    logs
```

- **Link, never copy** ([ADR-0006](../adr/0006-link-folders-never-copy.md)). "Organise files automatically" means views in the Project Explorer (by type, by purpose), not moving files on disk.
- **Index.** A watcher follows linked folders. For each file it stores type, size, dates, a thumbnail and, for pictures and materials, a look-alike signature computed on the workstation's GPU ([ADR-0010](../adr/0010-library-index-built-on-the-workstation.md)).
- **Previews without opening other software.** Pictures and EXR, PDF, video, the thumbnail embedded in a .max file, and a 3D viewer for FBX, OBJ, glTF and USD. DWG preview comes later.
- **Dependencies.** Which textures, proxies and linked files each scene needs, and which are missing. Asked of the live Max session first. Autodesk documents a function that lists a closed scene's files from any running Max without opening that scene. **[box]** Its speed and completeness on heavy scenes are to be proven; reading a scene with no Max running at all is not planned.
- **Sources.** Open, Account or By Hand ([ADR-0009](../adr/0009-outside-sources-through-official-routes-only.md)). Every incoming file passes the Holding Folder: type check, virus scan, and for scene files an opening with embedded scripts blocked. It then enters the Library with a Licence Note.
- **Asset checks** (polygon count, texture size, scale, format, renderer fit, proxy present) run in the Holding Folder. Scene-format assets need Max to inspect, so that check runs as a background job. **[box]**
- **Two Seats later.** History is already one file per Seat, so two machines never write the same file. A lock note per scene says who has it open. Both are designed now and built when the second Seat arrives.

## 9. Rendering

- **Previews.** A region render at a fixed time limit is the before-and-after picture. A viewport grab is the fallback and is labelled as such.
- **Finals.** V-Ray renders finals. For the Pool, the scene is exported to a V-Ray scene file inside a new job folder (the frozen copy), and the render manager runs it on machines with enough memory. Each job writes only into its own folder.
- **Render manager.** Adopted ([ADR-0011](../adr/0011-adopt-a-render-manager.md)). The Guard submits, watches and retries through the product's own interface, and shows jobs in the app's Tasks panel.
- **Vantage.** Live review only: open Vantage and start the live link. **[box]** Whether the live link can be started by script is unproven; the fallback is one click by the artist.
- **Advice.** The Rendering Role proposes settings from scene size, the machines free and the output needed. A proposal is a Change like any other.

## 10. Pictures and film

- **Three labels, enforced by the Guard.** A Scene Edit happens in Max. A Finish starts from a real render in the Project's outputs. A Concept is everything else, including any AI picture made from a viewport grab.
- **Where results go.** Into the Project's outputs, in separate Finish and Concept folders, each with a small note beside it: source render, service, model, instruction, cost, date.
- **Concepts** are watermarked when saved and are refused by any export meant for a client.
- **Preservation check for a Finish.** The result is compared with its source render along the building's edges. If the outlines have moved, the result is flagged and offered as a Concept instead. This check is to be built and its accuracy measured.
- **Providers.** Higgsfield first, Runway as fallback, both as Connectors. NDA Projects cannot use them.
- **Film.** Sthyra OS opens Render to Film, MaxFarm, PLATE and STAFFAGE with the Project loaded and files their outputs back.

## 11. Security and data

- **The AI is not trusted with authority.** It proposes; the Guard decides; a person approves Changes.
- **Text found in scenes and files is data.** An object name or a note inside a downloaded scene may read like an instruction. The Guard obeys only its own rules, and a Change still needs a person, so such text cannot act by itself.
- **Keys** live in the Windows credential store and are used only inside the Guard and Connectors.
- **Spend.** Every paid call is quoted before it runs, counted against the Project's monthly cap, and written to History.
- **NDA.** Enforced in the Guard, not in the prompt: image results are withheld from the AI and outside Connectors are refused.
- **Extensions are our own code** and are not sandboxed ([ADR-0003](../adr/0003-internal-tool-first.md)). The after-check in 4.2 is the safeguard.
- **Known limit.** The carrier's pipe can be reached by any program on the workstation. That is acceptable for a studio-only tool and must be closed before any outside use.

## 12. Testing

Three rings, and a stage is done only when all three pass:

1. **Without Max.** Fast tests against a stand-in for Max, the way your tools are already tested. These catch logic errors.
2. **In real Max, by script.** A fixed test scene on the Windows workstation, with each Typed Action and Extension Command run and checked automatically.
3. **With the artist.** The Slice's own test on a copy of a real project scene, such as the ten-material test for Slice one.

## 13. Where this departs from the brief

| The brief asked for | Sthyra OS does | Why |
|---|---|---|
| No hardcoded AI provider | Claude runs the conversation; everything below is open to any model | [ADR-0007](../adr/0007-claude-only-conversation-loop.md) |
| Plugin sandboxing | Declared levels plus an after-check | [ADR-0003](../adr/0003-internal-tool-first.md) |
| Install and update plugins in the hub | Extensions and Connectors only; Max Plugins are detected and driven | Vendors own their installers and licences |
| Managed storage or linking | Linking only | [ADR-0006](../adr/0006-link-folders-never-copy.md) |
| Backup before every destructive operation | A Change Record every time, a Recovery Point when a record cannot reverse it | [ADR-0005](../adr/0005-change-records-first-recovery-points-sparingly.md) |
| Its own render management | Drives a bought render manager | [ADR-0011](../adr/0011-adopt-a-render-manager.md) |
| Vantage 3.5 rendering automation | Vantage live review only | Chaos offers no public way to drive Vantage unattended. Version 3.5.0 now appears in Chaos's documentation list; its release date is unconfirmed |
| Visual workflow builder | Saved Workflows written from a sentence; canvas later | The canvas is the costly, unproven part |
| Ten agents | Roles added as Slices need them | Evidence before structure |
| Windows desktop application first | The Guard and bridge first, the app third | [ADR-0004](../adr/0004-every-action-passes-through-the-guard.md) |

## 14. Questions only the Windows workstation can answer

1. Does the carrier stay stable on a scene that needs 170 GB or more?
2. How long does a Recovery Point take on that scene?
3. How long does the Locked Set check take with thousands of objects?
4. Does a material saved to a library file come back identical?
5. Does each existing tool run in real Max as its tests say?
6. Can a region render be started, timed and saved by script with V-Ray GPU?
7. Can the Vantage live link be started by script?
8. Does the documented function for listing a closed scene's files work fully on heavy scenes?
9. Does a failed action inside one undo step leave the scene exactly as it was? (Two sources describe this differently.)
10. Can a file path be relinked by script and reversed?
11. Which versions of Max, V-Ray and Vantage are installed today?

## Appendix A. What the existing tools can be called with today

Read from code on 2026-12-09. Only three things could be read on the Mac: an older copy of MaxGaffer, HyperMaterial (a separate V-Ray material tool, not MatForge) and Render to Film Desktop. The others must be read after they are cloned in Stage 0.

**MaxGaffer** (copy read: v0.9.3)

- Callable with no window, from `maxgaffer/api.py`: `match_camera`, `match_all_cameras`, `apply_camera_state`, `seed_dome`, `scenario_board`, `adopt_scenario`, `render_cameras`, `export_vrscenes_for_vantage`.
- Its execute layer already returns a change list with `target`, `prop`, `before`, `after` and `why`. This is the closest existing thing to a Change Record, and the common form is modelled on it.
- It alters existing lights, the dome, exposure and render settings, adds lights on its own layer, and writes a sidecar file beside the scene. It keeps a snapshot from before a match and can restore it.
- It must run on Max's main thread and blocks while it renders in a loop. It accepts a cancel signal and a progress callback.
- It calls an outside AI gateway using a key held in its own settings file.
- 163 tests cover its pure core. Its Max layer is not tested away from Max.

**HyperMaterial** (v0.2.0, V-Ray only)

- `vray.build(material)` and `vray.apply(material)`, plus library save and search, and three ways to generate maps (procedural, a custom web endpoint, an OpenAI image model).
- `apply` acts on whatever is selected and returns only a count. It gives no before-and-after.
- About 21 tests.

**Render to Film Desktop**

- An Electron app that serves a local web interface (default port 47821) protected by a token. It is an app, not a library, and has no connection to Max.
- It already uses the Runway API and the Higgsfield command line.

**What this means for the Extension contract**

1. One place moves every call onto Max's main thread: the Max-side package.
2. Targets are always passed by handle. Where a tool reads the selection, the wrapper sets the selection, calls the tool and restores the selection.
3. Where a tool returns no before-and-after, the wrapper records the before state itself.
4. Long commands that block Max (a lighting match that renders in a loop) run as jobs with progress and cancel.
5. Each tool keeps its key in a different place today. Each Extension's description says where; the keys move behind the Guard over time.
6. Files a tool writes beside the scene are listed in the Change Record as files created.
7. A tool that is a separate app gets an adapter that opens it with the Project loaded. It is not an Extension.

