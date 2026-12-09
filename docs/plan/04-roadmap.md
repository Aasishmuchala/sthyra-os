# Sthyra OS: roadmap

Status: proposed, 2026-12-09. Stages 0 to 5 follow the order you agreed. Stages 6 to 11 are my proposed order for the rest; you can reorder them when Stage 5 is done.

**One rule governs every stage:** a stage is finished when its test passes in real 3ds Max on the Windows workstation, with a person using it. Tests that pass without Max do not finish a stage.

**Change on 2026-12-09: screens first.** You asked for the app's screens before anything else. They are built now, on sample data, against the same interface the Guard will offer. That makes them the real app's screens, to be connected in Stage 3, and not mock-ups to be thrown away. They do not finish any stage: the rule above still holds.

## How these stages cover the brief's eleven

| The brief's stage | Where it lands here |
|---|---|
| 1. Windows desktop application | Stage 3 |
| 2. Project management and asset indexing | Stage 2 (index), Stage 3 (Project screens) |
| 3. AI-first project workspace | Stage 3 |
| 4. Integrated AI chat | Stage 1 in Claude Code, Stage 3 in the app |
| 5. Plugin hub | Stage 6 |
| 6. 3ds Max communication bridge | Stages 0 and 1 |
| 7. Direct scene execution | Stage 1, widened in Stages 4, 5, 7 and 10 |
| 8. Material and asset management | Stages 1 and 2 (materials), Stage 7 (assets) |
| 9. Rendering integration | Previews from Stage 1, full in Stage 8 |
| 10. Multi-agent orchestration | Roles from Stage 1, full set in Stage 10 |
| 11. Advanced AI visualisation | Stage 9 |

The order differs from the brief in one way: the bridge and the Guard come before the app, because the risk is in Max and not in the screens ([ADR-0004](../adr/0004-every-action-passes-through-the-guard.md)).

---

## Stage 0. Ground truth on the workstation

**Why first.** Eleven questions can only be answered on the Windows workstation (see the architecture, section 14), and your Max tools are no longer on the Mac. Everything after this stage depends on what it finds.

**What you get**

- A one-page report: which versions are installed, and for each existing tool, whether it runs in real Max and what breaks.
- Claude Code on the workstation answering questions about the open scene ("what is selected?", "which materials does this wall use?").

**The work**

1. Create the Sthyra OS repository, with your go-ahead.
2. Collect the tools onto the workstation. Eight are on GitHub. MaxFarm and STAFFAGE were not found on the Mac or on GitHub and must be located. For each, confirm GitHub holds the latest work.
3. Record the installed versions of Max, V-Ray, Vantage, Forest Pack, RailClone, tyFlow and Chaos Scatter.
4. Read through the carrier's code, fix our copy at that version, and load it in Max.
5. Build the Guard's skeleton and the Look actions.
6. Prepare two scenes: a small test scene, and a copy of a real Veranza scene.
7. Measure on the heavy scene: carrier stability, Recovery Point time, Locked Set check time.
8. Run each existing tool once in real Max and write down the result. This is the long-postponed "box day", done once for all tools.
9. Send the two vendor emails (Poliigon, Chaos). Replies take time, so they go out now.

**Finished when** the Look actions answer correctly on both scenes, and the report exists with a pass or fail line for every tool and an answer to each of the eleven questions.

**Needs from you:** time on the workstation, go-ahead for the repository, the whereabouts of MaxFarm and STAFFAGE, sending the two emails.

**Size:** small to medium. **Models:** Fable reads the carrier and plans; Opus builds the Guard skeleton; Sonnet runs the tools and writes up results.

---

## Stage 1. Slice one: a material from a reference

**What you get**

- In Claude Code on the workstation: give a reference photo and say "make the selected surface this".
- MatForge builds the material, with its cost shown first.
- A list of what will change, and a "before" picture of that region.
- You approve; the material is applied; an "after" picture appears beside the "before".
- **Keep** or **Reverse**. Reversal also works later, after you have carried on working.
- The Locked Set for the Project, named by you once.

**The work**

- Guard: levels, the approval page, Change Records for materials, Recovery Points, History, cost quotes.
- Max-side package: about a dozen Typed Actions.
- MatForge wrapped as the first Extension.
- Region render by script, at a fixed time limit.
- Three Roles as instructions: Coordinator, Material, Technical.

**Finished when** (the test you agreed): on a copy of a real Veranza scene, ten reference photos become ten applied materials, and

- you keep at least seven without fixing them by hand,
- all ten reverse cleanly from their Change Records,
- nothing outside the selection changes and nothing in the Locked Set moves,
- Max does not hang or crash during the session.

**Risks**

- MatForge has not yet run in real Max. If Stage 0 shows it needs heavy repair, HyperMaterial (simpler, V-Ray only, already on the Mac) can stand in while MatForge is fixed.
- Saving and restoring the old material must come back identical.
- The paid step means this Slice runs only on Cloud Allowed Projects.

**Size:** large. This stage builds most of the Guard. **Models:** Opus for the Guard and anything touching safety; Sonnet for Typed Actions and tests; Fable reviews the whole change before the test.

---

## Stage 2. Slice two: the studio Library and free Sources

**What you get**

- "Find the closest material we already own to this photo", with the top matches shown as thumbnails.
- Search by picture or by words across every linked Library folder.
- Poly Haven and ambientCG searched and downloaded automatically, each file arriving with a Licence Note.
- The Holding Folder: every incoming file checked before it reaches the Library.
- All of it working on NDA Projects, because matching happens on the workstation.

**The work**

- The index service, a look-alike model running on the workstation's GPU, a folder watcher, thumbnails.
- Material matching, then applying through the Stage 1 path.
- The two Open Connectors.
- Holding Folder checks and Licence Notes. Existing assets are marked "source unknown".

**Finished when**

- for ten references you pick from materials you know are in the Library, the right one is in the top five for at least eight;
- the whole real Library indexes to the end and stays current as files change;
- during a search on an NDA Project, nothing leaves the workstation.

**Size:** medium. Much of it needs no Max and can be built on the Mac, then proven on the workstation.

---

## Stage 3. The app, and the second Seat

**What you get: the Sthyra OS app**

- A Project list. Selecting Trifecta Veranza opens its workspace.
- Chat in the centre, with pictures and files attachable.
- Project Explorer: scenes, references, outputs, with previews.
- The Max panel: which scene is attached, what is selected, connected or not.
- The approval screen with before-and-after.
- Tasks: what is running, done or failed.
- History, searchable. Standing Rules, editable by you.
- Settings: keys, the monthly cap, Cloud Allowed or NDA.
- Your lead artist using it at their own workstation.

**The work**

- The Electron app and its screens, neutral and light first.
- The conversation loop on the Claude Agent SDK, with Roles as sub-agents.
- The studio API key and the spend meter.
- An installer for two workstations.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** each Keep or Reverse feeds what the AI is told next session (A9); an existing Project folder can be brought in, with a proposed Locked Set (A10).

**Finished when** the lead artist completes Slices one and two in the app with no help; approvals and History match what Stages 1 and 2 produced; and closing the app in the middle of a Change leaves the scene whole.

**Can start early.** Once Stage 1 passes, the Guard's interface is real, so the app can be built alongside Stage 2.

**Size:** large.

---

## Stage 4. Scene health and slimming

**What you get**

- "Check this scene": missing files, broken paths, heavy objects, an estimate of memory, materials V-Ray will not accept.
- Fixes offered one by one, each with its before-and-after list. Relinking paths is reversible.
- Slimming through MaxSlim and MaxOptimizer, and MaxRescue for scenes too heavy to work in.
- A pre-render check that later stages reuse.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** compare two versions of a scene (A3); a studio standards check for naming, layers and units (A11). The pre-render check above is A2.

**Finished when**, on three real scenes, the report matches what a senior artist finds by hand with no false alarms; every fix reverses; memory before and after is measured; and a render before and after slimming matches.

**Size:** medium, if Stage 0 shows the three tools run.

---

## Stage 5. Lighting and cameras

**What you get**

- "Match the light in this reference for camera 3", through MaxGaffer, with its own board of options to choose from.
- Camera and shot proposals through MaxDirector.
- A Creative Director Role that reviews a result against the reference and your Standing Rules, and can only Look.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** client notes turned into a change list per camera (A1); a render review against the reference and Standing Rules (A5); a shot book showing every camera's status (A6).

**Finished when**, on five references, you keep at least three lighting matches; every match reverses; and no existing light changes without appearing on an approval list.

**After this stage three Extensions exist**, which is the point at which the SDK is drawn.

**Size:** medium.

---

## Stage 6. The Hub and the SDK

**What you get**

- The Hub: Max Plugins found, Extensions with their commands and levels, Connectors with what they send out and what they cost.
- The Sthyra SDK: the Extension contract written down from what MatForge, the slimming tools and MaxGaffer needed in common.
- Saved Workflows: "reference, material, apply, region render" stored by name and run again on another Project.

**Finished when** a builder working only from the SDK document produces a new small Extension that passes the Guard's checks, and a saved Workflow runs on a second Project.

**Size:** medium.

---

## Stage 7. Assets

**What you get**

- Search the model Library by picture or words: furniture, plants, vehicles, fixtures.
- Place an asset in the scene at the right scale, on a Sthyra layer, as a proxy where one exists.
- Asset checks on arrival: polygon count, texture size, scale, format, renderer fit.
- By Hand downloads filed properly: you download, drop the file in, and it is checked, noted and indexed.
- Poliigon and Cosmos Connectors, if the vendors agreed.
- The verdict on AI-made models, from a test on ten of your furniture references.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** clean-up of incoming assets through your slimming tools; UV unwrap and baking only after a probe on the workstation.

**Finished when** ten assets chosen from references are placed at correct scale with none needing rework; every placed asset has a Licence Note or is marked "source unknown"; and removal sets assets aside and brings them back.

**Size:** medium to large.

---

## Stage 8. Rendering

**What you get**

- Pre-render check, then "render these ten cameras tonight".
- Jobs spread across the Pool, visible in Tasks, with failures retried.
- Outputs filed by camera and version, and two versions shown side by side.
- Vantage opened on the scene for live review.
- Settings advice from the Rendering Role, as an approval list.

**The work:** start the render manager trial here; frozen copies; per-job folders; the memory rule; licence counting.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** a cost and time ledger per image (A7); a consistency check across the cameras of one delivery (A12).

**Finished when** a ten-camera set renders overnight across at least three workstations unattended; one machine is taken back by its artist mid-job and one failure is forced, and both recover; no file is overwritten; and no machine asks for a licence that is not free.

**Needs from you:** the trial sign-up, and Chaos's answer on licence counting.

**Size:** medium.

---

## Stage 9. Pictures and film

**What you get**

- From any render in the Project: a Finish (architecture kept) or a Concept (clearly marked), through Higgsfield first and Runway as fallback, with the cost shown before each run.
- A preservation check that flags a Finish whose building outlines have moved.
- Results saved in the Project beside a note of how each was made.
- Render to Film, MaxFarm, PLATE and STAFFAGE opened from the app with the Project loaded.
- Help with storyboards and shot plans.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** camera path checks for animation (clipping, speed spikes, frame-range mistakes).

**Finished when**, on twenty real renders, the preservation check agrees with your own judgement at least eighteen times; every Concept is watermarked and refused by client export; and actual costs are within a tenth of the quotes.

**Size:** medium.

---

## Stage 10. Landscape, modelling and the full set of Roles

**What you get**

- Planting placed in the scene from an instruction and references.
- Simple architectural components built from instructions: railings, louvres, planters, paving patterns.
- Multi-step work planned by the Coordinator, done by several Roles, and reviewed by the Creative Director before it reaches you.

**This stage has a gate.** It begins with a one-day probe of Forest Pack and RailClone scripting on the workstation. If Forest Pack cannot be driven by script, planting is delivered through whichever scatter tool can be, or as directly placed proxies for small counts. The plan does not promise Forest Pack control until the probe passes.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** drawing revision intake (A4): revised drawings compared with the Locked Set, behind its own one-day probe of scripted DWG import.

**Size:** large, and the least certain stage.

---

## Stage 11. More Seats, shared Projects, review and delivery

**What you get**

- Every artist on their own Seat.
- A note on each scene showing who has it open, and History from all Seats in one view.
- Desk's deadlines and tasks shown inside the Project.
- A review hand-off for clients and a delivery pack with Licence Notes.

**Added from the [missing-capabilities list](03-missing-capabilities.md):** a delivery and archive pack with a Licence Note report (A8); client review built into Desk.

**Size:** medium.

---

## What kind of work each part is

| Kind | Parts |
|---|---|
| **Can be built now, no unknowns** | The Guard's rules, History, Change Records, the app's screens, the Library index, the Open Connectors, the Holding Folder |
| **Needs our own code inside Max** | The Max-side package, Typed Actions, wrapping each existing tool |
| **Needs an outside party** | Poliigon and Cosmos (written answers), the render manager (trial), Chaos (licence counting, Vantage) |
| **Waits on the workstation** | Everything marked [box] in the architecture; whether each existing tool runs |
| **Waits on better AI** | Foreground-quality 3D models from AI; AI that reshapes architecture reliably; live AI video of the viewport |
| **Built by us** | Guard, Max-side package, app, index, Connectors, SDK |
| **Bought or adopted** | The carrier (MIT, our copy), the render manager, V-Ray, Vantage, the Claude Agent SDK, media services |

## Running costs known today

| Item | Cost | Source |
|---|---|---|
| Claude API for the conversation | Metered; capped per Project, $100 a month suggested to start | Your cap |
| MatForge's paid step | Per material, shown before each run | To be measured in Stage 1 |
| Render manager (Pulze RenderFlow) | Listed at $9 per machine per month; 30-day trial on 10 machines | Pulze pricing page |
| V-Ray render-node licence | $226.80 a year per Pool machine, plus tax | Your October costing |
| Higgsfield, Runway | Per generation, shown before each run | Their pricing |
| Unattended Vantage licence | Reported at about $7,500 a year; unconfirmed, and not in the plan | Forum report |

## Risks, in order

1. **The existing tools fail in real Max more than their tests suggest.** Stage 0 finds this out before anything is built on them.
2. **Heavy scenes make the bridge or Recovery Points too slow.** Measured in Stage 0. Fallbacks: slim with MaxRescue first, and take Recovery Points less often.
3. **MaxFarm and STAFFAGE cannot be found.** They affect Stage 9 only.
4. **The community bridge is abandoned.** We hold our own copy, and Autodesk's server is the second carrier.
5. **A vendor says no.** Poliigon or Cosmos stays By Hand; nothing else changes.
6. **Forest Pack cannot be scripted.** Stage 10 has a gate for this.
7. **One workstation is the bottleneck.** The app, the index and the Connectors need no Max and are built on the Mac in parallel.

## What I need from you, by stage

| Stage | From you |
|---|---|
| 0 | Workstation time; go-ahead for the repository; where MaxFarm and STAFFAGE are; send two emails |
| 1 | Name the Locked Set; pick ten references; judge ten materials |
| 2 | Point at the Library folders; pick ten known materials |
| 3 | A studio API key; the lead artist's time |
| 4 and 5 | Three real scenes; five lighting references |
| 8 | Sign up for the render manager trial |
| 9 | Judge twenty Finish results |
| 10 | A day for the Forest Pack probe |

## How the building is routed

Each stage starts with a plan from Fable. Guard code and anything touching approvals or reversal goes to Opus. Typed Actions, wrappers and tests go to Sonnet. A task that fails twice moves up one model. Fable reviews each stage's whole change before its test with you.
