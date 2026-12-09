# Sthyra OS: capabilities the brief did not ask for

Status: proposed, 2026-12-09. This is Phase 3 of the brief. Nothing here changes the 47 settled decisions. Each item is either placed inside a stage already on the roadmap or parked with a reason.

## How these were ranked

One question decided the order: **how many hours a week does this give back, or how costly is the mistake it prevents?** Three smaller questions broke ties:

- Is it certain to work with today's tools?
- Does it reuse something the plan already builds?
- Does it need the client, a vendor or new AI before it is useful?

## Tier A: add to the roadmap

These repay their cost quickly and mostly reuse parts the plan already builds.

### A1. Client notes into a change list per camera

- **What you could do.** Paste or attach a client's notes (email, PDF mark-up, WhatsApp text, a marked-up image). Sthyra OS sorts them by camera and by kind of work, flags notes that conflict with a Standing Rule or with the Locked Set, and proposes a change list you can approve item by item.
- **Why it matters.** You already do this by hand on every round of feedback, and a missed note costs a re-render.
- **What it reuses.** Chat, the camera list, Standing Rules, History.
- **Certainty.** High. It is reading and planning; nothing touches the scene until you approve an item.
- **Stage 5**, when cameras and the Creative Director Role arrive.

### A2. Pre-render check

- **What you could do.** Before any render goes out: missing textures, wrong output path, wrong resolution or frame range, render elements missing, hidden objects that should render, lights left off, units and gamma, memory estimate against the machines chosen.
- **Why it matters.** One failed overnight render costs a day.
- **Certainty.** High. Each check is a Look.
- **Stage 4**, and required before every Stage 8 submission.

### A3. Scene compare between versions

- **What you could do.** "What changed between version 12 and version 13?" as a list: objects added, removed, moved, reshaped, materials swapped, lights changed.
- **Why it matters.** It answers "who moved the balcony?" in a minute, and it shows a client exactly what a revision touched.
- **What it reuses.** The Locked Set's fingerprints, applied to the whole scene.
- **Certainty.** Medium. Cost on heavy scenes is a workstation question.
- **Stage 4.**

### A4. Drawing revision intake

- **What you could do.** When the architect sends revised drawings, import them beside the current model and get a list of what differs from the Locked Set: this wall moved 300 mm, these windows changed. Nothing in the model changes until you decide.
- **Why it matters.** Design revisions are the commonest source of rework, and missed ones are the most embarrassing.
- **Certainty.** Low until tried. Scripted DWG import and whether names and layers survive are both unconfirmed.
- **Stage 10**, behind a one-day probe on the workstation.

### A5. Render review against the reference and the rules

- **What you could do.** After a render, the Creative Director Role compares it with the Project's references and Standing Rules and writes notes: exposure, colour temperature, a material that reads wrong, a rule broken.
- **Why it matters.** It catches the obvious before you or the client do.
- **Certainty.** Medium. It is advice from a vision model, so it never blocks or changes anything, and its hit rate is measured against your own judgement before it is trusted.
- **Stage 5.**

### A6. Shot book per Project

- **What you could do.** One view of every camera: thumbnail of its latest render, status (draft, sent, approved), open client notes, and the version it was last rendered from.
- **Why it matters.** It is the page you would otherwise keep in your head or in a spreadsheet.
- **What it reuses.** The camera list, the output folders, A1's notes. Status can be read from Desk where Desk has it.
- **Stage 5** (view), **Stage 8** (render status).

### A7. Cost and time ledger per image

- **What you could do.** For each delivered image or clip: AI spend, paid generations, render hours by machine, and number of revision rounds.
- **Why it matters.** It gives you real cost per image for pricing, which your render-farm costing work needs.
- **What it reuses.** History, the spend meter, render manager job records.
- **Certainty.** High.
- **Stage 8.**

### A8. Delivery and archive pack

- **What you could do.** One action at the end of a Project: finals collected, a Licence Note report for every asset used, the scene with all its files gathered, History exported, and the Project marked archived. A matching "bring back from archive" action.
- **Why it matters.** It makes archiving a five-minute job, and it answers a licence question two years later.
- **Certainty.** High for collection and reports. Gathering a heavy scene's files is slow but ordinary.
- **Stage 11.**

### A9. Learning from Keep and Reverse

- **What you could do.** Nothing extra. Each Keep or Reverse you make is summarised into what the AI is told at the start of the next session: "on this Project, travertine was reversed twice for being too yellow".
- **Why it matters.** It is how the tool gets better at your taste without anyone writing rules.
- **Certainty.** High. A proposed Standing Rule still needs your confirmation.
- **Stage 3.**

### A10. Bringing an existing Project in

- **What you could do.** Point at a Project folder that already exists. Sthyra OS scans it, proposes what is scenes, references and outputs, proposes a Locked Set from the open scene, and marks existing assets "source unknown".
- **Why it matters.** Every Project you have today is an existing Project. Without this, the tool only helps new work.
- **Stage 3.**

### A11. Studio standards check

- **What you could do.** A check of naming, layers, units, gamma and file locations against a short list of studio standards you write once, with fixes offered.
- **Why it matters.** It makes scenes from different artists interchangeable, which matters once the Pool renders anyone's scene.
- **Stage 4**, as part of scene health.

### A12. Consistency across a set

- **What you could do.** Across the cameras of one delivery, a comparison of exposure, white balance and contrast, with the outliers flagged.
- **Why it matters.** Sets that drift look unprofessional, and the drift is hard to see one image at a time.
- **Certainty.** High. It is measurement on finished renders.
- **Stage 8.**

## Tier B: later, with a condition

| Capability | What it would do | Condition | Where |
|---|---|---|---|
| Client review hand-off | Send a set of renders to the client for comment and read the comments back into A1 | Build it into Desk, which you own and run. Outside review tools are a poor fit: Frame.io's newer API is limited to Enterprise customers | Stage 11 |
| Asset clean-up on arrival | Simplify heavy meshes, make proxies, shrink oversized textures | Reuses MaxSlim and MaxOptimizer; only for incoming assets, never for the building | Stage 7 |
| UV unwrap and texture baking | Automatic UVs and baked maps for incoming or AI-made assets | Script access is unconfirmed; needed only for assets that arrive without usable UVs | Stage 7, after a probe |
| Retopology and mesh repair | Clean topology for imported or AI-made meshes | Partly scriptable; low value for architecture, moderate for Generated Assets | Stage 10, if Generated Assets pass their test |
| Camera path checks | For animation: clipping through walls, speed spikes, flicker risk, frame-range mistakes | Belongs with MaxFarm and MaxDirector | Stage 9 |
| Revit and IFC intake | Bring BIM models in as locked geometry | Revit import is by hand today; IFC unconfirmed | After A4 proves the DWG route |
| Saved looks | Save a lighting and material look from one camera and apply it to another Project | Needs Stages 1 and 5 to be solid | After Stage 6 |
| Second-carrier switch | Move the bridge to Autodesk's own server | When it leaves Tech Preview and the studio is on Max 2027 | Any time after Stage 1 |

## Tier C: not now

| Capability | Why not now |
|---|---|
| Photogrammetry and point clouds | Little use in visualisation of unbuilt work. Your construction-deviation and digital-twin ventures need them, and they are separate products |
| Live AI-enhanced viewport | No dependable technology to build on this year (see research, section 8) |
| AI that reshapes architecture from an instruction | No evidence it is reliable, and it is the Change the Locked Set exists to prevent |
| Cloud rendering | Excluded for year one by your decision |
| Version control with developer tools (git and similar) | Unsuited to scene files of tens of gigabytes. Numbered versions, Change Records and History do this job |
| A visual workflow canvas | Deferred by your decision until ten Workflows are in regular use |
| Selling the tool to other studios | Internal tool first, by your decision |

## The brief's own Phase 3 list, answered

| The brief asked us to consider | Answer |
|---|---|
| BIM and CAD integration | A4 (DWG) in Stage 10 behind a probe; Revit and IFC in Tier B |
| Geometry repair | Tier B, for incoming assets only |
| UV mapping | Tier B, after a probe |
| Retopology | Tier B |
| Photogrammetry | Tier C |
| Point clouds | Tier C |
| Asset optimisation | Tier B, Stage 7, through your existing tools |
| Texture baking | Tier B, with UV mapping |
| Quality assurance | Three test rings in the architecture; A2, A5, A11 and A12 for the work itself |
| Scene validation | A2 and A11, Stage 4 |
| Camera and animation workflows | A6 in Stage 5; camera path checks in Stage 9 |
| Render-farm management | Stage 8, through an adopted render manager |
| Collaborative review | Tier B, through Desk |
| Version control | Numbered versions, Change Records, History, and A3 |
| Automated delivery and archiving | A8, Stage 11 |

## What these add to each stage

| Stage | Added |
|---|---|
| 3 | A9 learning from Keep and Reverse; A10 bringing an existing Project in |
| 4 | A2 pre-render check; A3 scene compare; A11 studio standards |
| 5 | A1 client notes; A5 render review; A6 shot book |
| 7 | Asset clean-up; UV and baking after a probe |
| 8 | A7 cost ledger; A12 consistency across a set |
| 9 | Camera path checks |
| 10 | A4 drawing revision intake, behind a probe |
| 11 | A8 delivery and archive pack; client review through Desk |

None of these adds a new stage. The largest single addition is A1, and I would protect it over any other item on this page.
