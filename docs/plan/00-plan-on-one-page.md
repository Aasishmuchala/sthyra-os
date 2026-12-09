# Sthyra OS on one page

2026-12-09. Nothing is built yet. This page is the summary; the five documents linked at the bottom hold the depth.

## What it is

A Windows app for the studio. You pick a Project, talk to it, and it does real work inside the live 3ds Max scene through your own tools. Every change to the scene is shown before it happens, recorded when it happens, and reversible afterwards. The building itself is locked unless you unlock it.

## What you will be able to do, in order

| Stage | You can… | Finished when |
|---|---|---|
| **Screens first** (your request, 2026-12-09) | Click through every screen of the app on sample data, before it is connected to anything | You have seen the screens and said what to change |
| **0. Ground truth** | Ask questions about the open scene from Claude Code on the workstation. Read a one-page report on which of your tools really run in Max | Every tool has a pass or fail line |
| **1. Material from a reference** | Give a photo, say "make the selected surface this", see before and after, then Keep or Reverse | 10 references on a real Veranza scene: 7 kept, all 10 reverse cleanly, the building untouched |
| **2. Library and free sources** | "Find the closest material we already own." Search every linked folder by picture or words. Poly Haven and ambientCG downloaded automatically | The right material is in the top five for 8 of 10 |
| **3. The app** | Open Sthyra OS, pick a Project, chat, approve, browse files, search History. Your lead artist uses it too | The lead artist does Stages 1 and 2 in it unaided |
| **4. Scene health** | "Check this scene", fix what it finds one item at a time, slim heavy scenes, compare two versions | Matches a senior artist's own check on three scenes |
| **5. Lighting and cameras** | Match lighting to a reference per camera. Turn client notes into a change list per camera. See every camera's status on one page | You keep 3 of 5 lighting matches |
| **6. Hub and saved Workflows** | See every tool in one place. Save a sequence once and run it on another Project | A new Extension is built from the SDK document alone |
| **7. Assets** | Search furniture, plants and vehicles by picture; place them at the right scale | 10 assets placed with no rework |
| **8. Rendering** | "Render these ten cameras tonight" across the studio's machines; open Vantage for live review; see cost per image | A ten-camera set renders overnight on three machines unattended |
| **9. Pictures and film** | Turn any render into a Finish or a Concept with the cost shown first; open your film tools with the Project loaded | The preservation check agrees with you on 18 of 20 renders |
| **10. Landscape and modelling** | Planting and simple components by instruction; several Roles on one job | Begins with a one-day test of Forest Pack scripting |
| **11. More Seats and delivery** | Every artist on it; a delivery and archive pack with licence notes | |

## What it will not do yet, and why

- **Model or reshape architecture by instruction.** No evidence that AI does this reliably in Max.
- **Drive Vantage unattended.** Chaos offers no public route. Live review works.
- **Download from most asset sites automatically.** Their terms forbid it. You download; Sthyra OS checks and files.
- **Guarantee an AI picture leaves the building unchanged.** No model does. Ours is checked and flagged.
- **Promise Forest Pack planting.** It has no official scripting reference. Stage 10 tests it before anything is built on it.

## Three things I found today

1. **Your Max tool folders are no longer on the Mac's Desktop.** Eight are on GitHub. I could read code for only three tools.
2. **MaxFarm and STAFFAGE were not found anywhere**: not on the Mac, not on GitHub. If the Windows workstation does not hold them, they may be lost.
3. **Eight of those tool repositories on GitHub are public.** Sthyra OS itself is planned as private.

## What I need from you to start Stage 0

- Your go-ahead to create the private repository.
- A session on the Windows workstation.
- Where MaxFarm and STAFFAGE are.
- To send two emails I will draft, to Poliigon and to Chaos.

## The documents

| Document | What it answers |
|---|---|
| [Research findings](01-research.md) | What is possible today, what needs our own work, what is not reliable yet. Sources linked |
| [Architecture](02-architecture.md) | Every part, how the parts talk, how a change is approved, recorded and reversed |
| [Missing capabilities](03-missing-capabilities.md) | Twelve additions the brief did not ask for, ranked by production value |
| [Roadmap](04-roadmap.md) | Each stage: what you get, the work, the test, the risks, the cost |
| [Capability table](05-capability-table.md) | All 265 rows of the brief marked Yes, Box, Wait, Not today or Changed |
| [Glossary](../../GLOSSARY.md) | The 41 words the plan uses |
| [Decision records](../adr/) | The twelve choices that are hard to undo, and why |
