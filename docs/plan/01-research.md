# Sthyra OS: research findings

Checked on 2026-12-09. This is Phase 1 of the brief: what is possible today, what needs our own work, and what is not yet reliable.

## How to read this

Every finding carries one of five marks:

| Mark | Meaning |
|---|---|
| **Ready** | The vendor's own documentation says it works, or working code of yours already does it. |
| **Our code** | Possible today, but only if we write the piece ourselves. |
| **Box** | Unproven until tried on the Windows workstation. |
| **Not yet** | Not available, or not reliable enough to promise. |
| **Unconfirmed** | Could not be confirmed from any source that could be opened. |

Nothing here has been run by us on the workstation. "Ready" means documented, not tested by us.

The research was done by Sonnet scouts across three rounds; I checked the tool locations myself. Several vendor pages refused to open (iToo, tyFlow, parts of Chaos and Autodesk help), and those gaps are marked Unconfirmed, not guessed.

## The ten findings that shape the plan

1. **3ds Max can be driven from outside today.** Two bridges exist: a community one (MIT licence, supports several Max windows, reports when Max is busy) and Autodesk's own, new in 3ds Max 2027.3 as a Tech Preview.
2. **Max does one thing at a time.** Everything we send has to queue for Max's single main thread. A long action blocks the artist. This shapes how every Extension is wrapped.
3. **No public study shows AI writing correct 3ds Max scripts.** The nearest test, on Blender, found that about 7 in 10 scripts ran on the first try, and that scripts which ran often left floating or disconnected geometry. This is why loose AI-written scripts get the strictest treatment and modelling comes last.
4. **Vantage cannot be driven unattended through any public route.** Its command line was removed in version 2.0. Your own tools start Vantage with a scene, which is enough for live review.
5. **Chaos's AI tools are screen-only.** Enhancer, Upscaler, Material Generator, Sky Match and Render Critique have no script or command-line access that could be found.
6. **Forest Pack has no official scripting reference.** iToo staff have said its commands were added for individual customers. Creating a Forest object by script has been reported to crash. Planting by instruction is the least certain promise in the brief.
7. **No AI image model is shown to leave a building unchanged.** No neutral test on architecture renders exists. Sthyra OS needs its own check on every result.
8. **Asset sites mostly forbid automatic download.** Two libraries are fully open (Poly Haven, ambientCG). The rest need a written yes or a person at the keyboard.
9. **A render manager already does what the brief asks.** Pulze RenderFlow can be controlled by other software, lets idle workstations join and leave, and lists Vantage as a job type.
10. **The conversation part of the app runs only on Claude models and needs a paid API key.** Everything beneath it stays open to any model.

---

## 1. 3ds Max: control from outside

| Finding | Mark | Source |
|---|---|---|
| Python inside Max (pymxs) can read and change the scene. Max 2026 ships Python 3.11 and PySide6; Max 2027 ships Python 3.13 and PySide 6.8 | Ready | Autodesk Python help |
| pymxs may only be called from Max's main thread. Calls from worker threads are unsupported, and the old workaround is deprecated | Ready | [Autodesk: Python threading](https://help.autodesk.com/cloudhelp/2027/ENU/MAXDEV-Python/files/MAXDEV_Python_threading_html.html) |
| The proven pattern is a timer on the main thread that drains a queue of requests | Our code | Community bridges use it; yours do too |
| Autodesk's own MCP server arrived in 3ds Max 2027.3 as a Tech Preview: read-only or read-write (write is off by default), scripts are approved before running, each agent action is one undo step | Ready, but preview | [Autodesk blog, 18 Nov 2026](https://blogs.autodesk.com/media-and-entertainment/2026/11/18/whats-new-in-ai-more-of-what-energizes-you-less-of-what-drains-you-with-autodesk-assistant-and-mcp-servers/) |
| That server is local-only and can be restricted by an administrator | Unconfirmed (trade press only) | [Born City](https://borncity.com/news/3ds-max-2027-3-autodesk-oeffnet-die-software-fuer-lokale-ki-assistenten/) |
| Community bridge `cl0nazepamm/3dsmax-mcp`: MIT, Max 2023 to 2027, one pipe per Max window, reports busy, not responding and blocked-by-dialog. Its default set-up lets any Python run inside Max | Ready | Its repository (earlier round) |
| Every object has a handle that survives saving and reopening, and can be looked up again | Ready | [Autodesk: node properties](https://help.autodesk.com/cloudhelp/2027/ENU/MAXScript-Help/files/3ds-Max-Objects-and-Interfaces/Node-MAXWrapper/Node-Common-Properties-Operators/GUID-40BD721E-9323-4FCF-8ABB-19E8EA92C675.html) |
| Max can call our code when the selection changes or a file is opened or saved | Ready | [Autodesk: callbacks](https://help.autodesk.com/cloudhelp/2027/ENU/MAXScript-Help/files/MAXScript-Tools-and-Interaction/Change-Handlers-and-Callbacks/GUID-C1F6495F-5831-4FC8-A00C-667C5F2EAE36.html) |
| Undo can be grouped so one action is one undo step | Ready | [Autodesk: undo](https://help.autodesk.com/cloudhelp/2027/ENU/MAXScript-Help/files/MAXScript-Tools-and-Interaction/Miscellaneous-Functions/GUID-17BFEAAF-3395-4FFB-9F98-54767481AB08.html) |
| What happens when an action fails inside an undo step. Autodesk's page says the changes are undone; an earlier source said the error is swallowed | Box | [Autodesk: pymxs module](https://help.autodesk.com/cloudhelp/2025/ENU/MAXDEV-Python/files/using_pymxs/MAXDEV_Python_using_pymxs_pymxs_module_html.html) |
| A scene can be saved as a copy without renaming the open scene. The save overwrites without warning, so we must choose the file name carefully | Ready | [Autodesk: scene file access](https://help.autodesk.com/cloudhelp/2027/ENU/MAXScript-Help/files/MAXScript-Tools-and-Interaction/File-Access/3ds-Max-Scene-Files-Access/GUID-624D3D05-B15D-4A97-9F15-DA35CDB0DDD2.html) |
| The files a closed scene depends on can be listed from a running Max without opening that scene | Ready; speed on heavy scenes is Box | [Autodesk: asset metadata](https://help.autodesk.com/cloudhelp/2027/ENU/MAXScript-Help/files/MAXScript-Tools-and-Interaction/File-Access/3ds-Max-Scene-Files-Access/GUID-2AF2AFE0-1B22-4DA2-B0F9-CA3ADABCB6C6.html) |
| Max can run a script with no window, for background checks of scene files | Ready (page is for 2024; 2027 page not found) | [Autodesk: 3dsmaxbatch](https://help.autodesk.com/cloudhelp/2024/ENU/3DSMax-Batch/files/GUID-48A78515-C24B-4E46-AC5F-884FBCF40D59.htm) |
| Listing a scene's files through asset tracking | Ready | [Autodesk: ATSOps](https://help.autodesk.com/cloudhelp/2019/ENU/3DSMax-MAXScript/files/GUID-F203ABBC-C3DF-4406-A449-CE6EDC011F55.htm) |
| Relinking file paths by script | Box | Scripted relink not found in the pages opened |
| Converting materials between renderers | Ready | [Autodesk: Scene Converter](https://help.autodesk.com/cloudhelp/2019/ENU/3DSMax-MAXScript/files/GUID-CDDF38BF-5AE2-4643-A5CA-12FE92469A01.htm) |
| Max blocks scripts embedded in scene files by default and scans for known malicious ones | Ready | [Autodesk: security](https://help.autodesk.com/cloudhelp/2022/ENU/3DSMax-Getting-Started/files/GUID-7D0E9C58-0BA2-4D17-822E-A3962D68A2F1.htm) |

**What this means.** The bridge is a solved problem, and we should borrow it. The rules about what may happen in the scene are not solved by anyone, and that is where our effort goes.

## 2. Geometry, UV and import tools built into Max

| Capability | Mark | Note |
|---|---|---|
| FBX import with options by script | Ready | The importer must be loaded first, and a saved preset can override our settings. [Autodesk](https://help.autodesk.com/cloudhelp/2019/ENU/3DSMax-MAXScript/files/GUID-77CE3E5A-7AB1-4048-BD80-B127E0231FFA.htm) |
| DWG import by script | Unconfirmed | Options not found. To be probed on the workstation |
| Revit import or link | Not yet (treat as by hand) | Importer is installed on demand; script control not found |
| IFC import | Unconfirmed | No importer for Max 2027 found |
| USD | Unconfirmed | A plug-in exists (0.17.8.1 with 2027.3); script options not found |
| Whether layers and object names survive import | Unconfirmed for every route | Matters for the Locked Set |
| Retopology | Partly | Newer Retopology Tools unconfirmed by script; the older Quadify modifier is scriptable |
| Mesh simplifying (ProOptimizer) | Partly | Scriptable, with a reported quirk when setting vertex count |
| Mesh repair | Unconfirmed | No dedicated scripted repair found |
| Automatic UV unwrap | Unconfirmed | Autodesk's Assistant lists UV mapping as a task; the scripting page was not opened |
| Bake to Texture | Unconfirmed | No page found |
| Point clouds (ReCap) | Unconfirmed | Not found |
| V-Ray proxy creation by script | Ready (mirror of Chaos docs only) | `vrayMeshExport` with options for file, automatic proxies and multiple export |

**What this means.** FBX is the dependable route for assets. CAD and BIM intake cannot be promised until tried, and the Revit route stays a person's job for now.

## 3. Existing plugins

**Scatter and planting**

| Tool | Mark | Note |
|---|---|---|
| Forest Pack | Not yet | No official scripting reference. iToo staff: no detailed command list exists; most commands were added for single customers. Creating a Forest object by script has been reported to crash, and some of its panel controls do not update from script. Reading scattered items is possible through an export. [iToo forum](https://forum.itoosoft.com/forest-pro-(*)/how-to-get-the-current-actural-local-scale-of-the-nth-tree-via-maxscript) |
| RailClone | Partly | iToo says its commands are for internal use; documentation is sparse. [iToo forum](https://forum.itoosoft.com/railclone-pro-(*)/railclone-and-maxscript-usage) |
| Chaos Scatter | Unconfirmed | No scripting documentation found |
| tyFlow | Partly | Has a script operator and some functions; no full reference opened. Version 2.100 in September 2026 |

**Your own tools.** Read from code where it could be found:

| Tool | State | Where |
|---|---|---|
| MaxGaffer | Callable with no window; already returns a before-and-after list; blocks Max while it renders | GitHub `3DSL`; older copy on the Mac |
| MatForge | Not read. Its repository is on GitHub but its folder is gone from the Mac | GitHub `material-creation-3dsMax` |
| HyperMaterial | A simpler V-Ray-only material tool; callable; acts on the selection | On the Mac |
| MaxSlim, MaxRescue, MaxOptimizer, MaxDirector | Not read; folders gone from the Mac | GitHub |
| PLATE | Not read | GitHub |
| MaxFarm, STAFFAGE | **Not found on the Mac or on GitHub** | Unknown |
| Render to Film Desktop | An app with a local web interface; already talks to Runway and Higgsfield | On the Mac and GitHub |

Four more of your repositories bear on this plan and were not in my notes: `township-splitter` (splits township scenes across PCs on the network and renders on chosen machines), `vantagerenderings` (ShotRunner: each scene camera rendered as a timed shot in Vantage), `MaxRunway` (a Max and V-Ray bridge to Runway with visual checks) and `MXLT` (MaxGaffer's engine). They should be read in Stage 0 before anything is rebuilt.

**What this means.** Your tools are the fastest route to real capability, and none has been confirmed in real Max. Stage 0 exists to settle that in one sitting.

## 4. V-Ray and Vantage

| Finding | Mark | Source |
|---|---|---|
| "V-Ray 7.5" is V-Ray 7 Update 5, released November 2026, with an AI Assistant, Sky Match and Render Critique | Ready | [Chaos: what's new](https://www.chaos.com/vray/3ds-max/whats-new) |
| Chaos's own MCP for V-Ray exists for SketchUp and Rhino only. For 3ds Max, Chaos points to third-party bridges | Ready | Same page |
| A Vantage MCP is announced as upcoming, with no date | Not yet | Same page |
| A scene can be exported from Max to a V-Ray scene file and rendered by V-Ray Standalone from the command line | Ready (current official pages not retrieved; older mirrors only) | Chaos docs mirrors |
| Distributed rendering uses spawner programs on each machine, default port 20204 | Ready (mirror) | [Mirror of Chaos docs](https://initdc.github.io/VMAX_docs/Set_Up_Distributed_Rendering.html) |
| How render-node licences are counted on machines with several GPUs | Unconfirmed | Goes in the Chaos email |
| Vantage's command line was removed in version 2.0 and now sits in a separate Developer Edition. One user reported a price near $7,500 a year | Unconfirmed price | [Chaos forum](https://forums.chaos.com/t/chaos-vantage-command-line-rendering-options-removed/117753) |
| Vantage is no longer sold separately since 27 May 2026; it comes inside the V-Ray and Corona Collections | Ready | [Chaos support](https://support.chaos.com/hc/en-us/articles/47096404629777-What-is-changing-with-Chaos-Vantage) |
| Latest Vantage: 3.5.0 appears in Chaos's documentation list, date not given. Version 3.4 was reported on 29 September 2026. An earlier check of mine found no 3.5 | Corrected | [Chaos docs](https://documentation.chaos.com/space/LAV/124652974/What's+New) |
| Starting the Vantage live link from Max by script | Box | A toolbar button is documented; a script call was not found |
| Starting Vantage with a scene file from another program | Ready | MaxGaffer already does this |
| Chaos AI tools (Enhancer, Upscaler, Material Generator, Veras, Sky Match, Render Critique) by script | Not yet | No script or command-line access found |
| Chaos's licence terms restrict unattended scripted access to its products and content | Ready | Chaos EULA (earlier round, paraphrased) |

## 5. AI inside the 3D scene

| Finding | Mark | Source |
|---|---|---|
| Autodesk's Assistant in Max answers from documentation and, in Tech Preview, can run clean-up, material and UV tasks with approval | Preview | Autodesk blog above |
| No published test of AI writing 3ds Max scripts exists | Not yet | Search found none |
| Nearest evidence, on Blender: about 0.70 of scripts ran first time, about 0.97 with retries; scripts that ran often produced floating or disconnected geometry | Not yet | [3DCodeBench](https://arxiv.org/html/2606.01057v1) |
| Text-to-CAD services with an API exist (Zoo), built for mechanical parts. Use for architecture is unconfirmed | Not yet | [Zoo docs](https://docs.zoo.dev/docs/api/ml/generate-a-cad-model-from-text) |
| Autodesk's Project Bernini is research only. Wonder 3D is live in Flow Studio with no API found | Not yet | [Autodesk research](https://www.research.autodesk.com/?p=5064) |
| Image-to-3D services (Meshy, Tripo, Rodin, Hunyuan3D, TRELLIS.2) have APIs. No independent test on furniture quality was found | Box (our own ten-reference test) | Earlier round |

**What this means.** AI can reliably do in Max what our own fixed actions and your tools do. AI inventing geometry is the weakest link, so it is confined to simple components, checked, and scheduled last.

## 6. Materials, textures and asset libraries

| Source | Class | Why |
|---|---|---|
| Poly Haven | Open | CC0 with an API; asks for credit and a named client |
| ambientCG | Open | CC0 with an API |
| Poliigon ("POLYGON" in the brief) | By Hand until a written answer | Its terms allow only its Public API; a help page for Unlimited plans prohibits scripted downloads; no public developer documentation |
| Chaos Cosmos | By Hand until a written answer | No script access in Max. A local Cosmos MCP server exists; 3ds Max support is unconfirmed, and the licence restricts unattended access |
| Quixel Megascans on Fab | By Hand | Free again since November 2026; no official API |
| TurboSquid | By Hand | Forbids crawling and scraping |
| 3dsky, Evermotion, Maxtree, Globe Plants, CGAxis | By Hand | No API |
| Sketchfab | Account | Download API for Creative Commons models, with sign-in and credit |
| Textures.com | By Hand | Allows its content to be sent only to AI services that do not train on it |
| Your own drives and studio libraries | Open to us | Indexed on the workstation |

Other findings:

- Kstudio Project Manager can merge assets by script but cannot be searched by script. Connecter's scripting is undocumented. Neither is required by the plan.
- Evermotion and CGAxis reportedly exclude AI use of their assets. Unconfirmed, and one reason every asset carries a Licence Note.
- Material generation from a photo: MatForge does this through a paid image service, and HyperMaterial does it through a different one. Chaos's own generator is screen-only.

## 7. Pictures and film

| Finding | Mark | Source |
|---|---|---|
| Runway's API offers image-to-video (Kling, Seedance, Veo, its own Gen models), image generation and editing, video editing and upscaling | Ready | [Runway models](https://docs.dev.runwayml.com/guides/models/) |
| Kling 3.0 4K: 3 to 15 seconds, first and last frame. Seedance 2.5: up to 4K, 30 seconds. Veo 3.1: first and last frame | Ready | [Runway API](https://docs.dev.runwayml.com/api/) |
| Priced in credits at one cent each; video per second, images per image | Ready | [Runway pricing](https://docs.dev.runwayml.com/guides/pricing/) |
| Limits by tier: the lowest allows 1 to 2 tasks at once and 50 videos a day | Ready | [Runway tiers](https://docs.dev.runwayml.com/usage/tiers/) |
| Result links expire within one to two days, so results must be downloaded at once | Ready | Runway API |
| Runway's API-specific terms | Unconfirmed | The page returned an error |
| Higgsfield has a public API, a command-line tool and an MCP server. The API uses a prepaid balance; the command line and MCP use plan credits | Ready | [Higgsfield API help](https://higgsfield.ai/creator-hub/help-center/integrations/what-is-the-higgsfield-api.md), [CLI](https://higgsfield.ai/cli) |
| Higgsfield terms: no scraping, no getting round limits with several accounts, no resale; commercial use of results is allowed; you are responsible for what automation does under your sign-in | Ready | [Higgsfield terms](https://higgsfield.ai/terms) |
| Models that hold an image's structure through an edit: FLUX with depth or edge guidance, Magnific's precision upscaler, and newer editing models | Partly | [fal](https://fal.ai/models/fal-ai/flux-control-lora-canny/api), [Magnific](https://docs.magnific.com/api-reference/image-upscaler-creative/image-upscaler) |
| Neutral tests of these on architecture renders | Not yet | None found. One general test rated preservation high for FLUX Kontext and Nano Banana and low for an older OpenAI model |
| Documented failure modes of video models on architecture | Unconfirmed | None in vendor documentation |

**What this means.** Sending a render out and filing the result is ordinary work. Trusting the result is not: every Finish needs our own outline check, and every clip needs a look by a person.

## 8. Real-time and NVIDIA

| Finding | Mark | Source |
|---|---|---|
| Vantage 3.x offers DLSS Super Resolution with Ray Reconstruction, and Frame Generation since 3.3.0, as viewport options | Ready | [Chaos: viewport bar](https://documentation.chaos.com/space/LAV/125272932/Viewport+Bar) |
| Whether those apply to final output | Unconfirmed | |
| DLSS 5 was announced for games. Nothing says other applications can use it, and Vantage has no support | Not yet | [NVIDIA](https://www.nvidia.com/en-gb/geforce/news/dlss5-breakthrough-in-visual-fidelity-for-games/) |
| NVIDIA's 3D-guided image blueprint uses a 3D viewport as a depth guide for an image model. It is built on Blender, and its licence text is contradictory about commercial use | Not yet | [NVIDIA blueprint](https://github.com/NVIDIA-AI-Blueprints/3d-guided-genai-rtx) |

**What this means.** The real-time view is Vantage's live link. A live AI-enhanced viewport is not available to build on this year.

## 9. Rendering across workstations

| Finding | Mark | Source |
|---|---|---|
| Pulze RenderFlow: Max 2019 to 2027, V-Ray and Corona, job types for Max, Max scripts, V-Ray Standalone and Vantage 3.3 or later | Ready | Pulze (earlier round) |
| It can be driven by other software: a web interface with over a hundred operations, live events, and Python and TypeScript kits | Ready | Same |
| Idle workstations can join and hand back | Ready | Same |
| Listed at $9 per machine per month, with a 30-day trial on 10 machines | Ready | Same |
| How its Vantage job works and what licence it needs | Unconfirmed | To be settled in the trial |
| AWS Deadline supports Max 2027 but has been in maintenance mode since 7 November 2025 | Ready | Earlier round |
| Backburner | Avoid | Old and unmaintained |
| No render manager documents file locking | Our code | Hence a fresh output folder per job and a frozen scene copy |

## 10. The conversation loop

| Finding | Mark |
|---|---|
| The Claude Agent SDK runs the chat, tools, sub-agents and saved sessions, and can hold a request until a person decides | Ready |
| It runs Claude models only | Ready |
| An app built on it needs a paid API key; a personal subscription may not power it | Ready |
| Packaging it inside a Windows desktop app | Box |
| Claude Code on the workstation can stand in for the app before the app exists, with no API key | Ready |

## 11. Client review tools

| Tool | Finding |
|---|---|
| Frame.io | Has a newer API, currently limited to new Enterprise customers and selected partners |
| Autodesk Flow Production Tracking | Has Python and web APIs; details not retrieved |
| SyncSketch | Integrates with Flow Production Tracking; own API unconfirmed |
| Krock.io | Nothing found |

**What this means.** None is an easy fit for a studio of your size. Review is better handled by extending Desk, which you already own and run.

---

## What could not be confirmed

These stay open until someone answers or the workstation shows the truth:

1. Whether Forest Pack can be created and configured by script at all.
2. Whether DWG, Revit, IFC and USD imports can be run by script, and whether names and layers survive.
3. Whether file paths can be relinked by script.
4. How Chaos counts render-node licences on machines with several GPUs.
5. Whether the Cosmos local server works with 3ds Max, and whether Chaos permits our use.
6. Whether Poliigon permits automatic download for a studio's own use.
7. Runway's API-specific terms.
8. Whether the Vantage live link can be started by script.
9. What an unattended Vantage licence costs.
10. Whether GitHub holds the latest version of each of your tools, and where MaxFarm and STAFFAGE are.
