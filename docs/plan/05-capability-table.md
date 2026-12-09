# Sthyra OS: capability table

Checked on 2026-12-09. Every item in the brief, in the brief's order, with an honest mark and the stage where it lands.

## The marks

| Mark | Meaning |
|---|---|
| **Yes** | Documented by the vendor, or already working in code of yours. It is still tested in its stage. |
| **Box** | Depends on something unproven until tried on the Windows workstation. |
| **Wait** | Depends on a vendor's written answer or a product trial. |
| **Not today** | Not possible, or not reliable enough to promise, with today's tools and AI. |
| **Changed** | Delivered differently from the brief's wording. The reason is given. |

You agreed three marks: proven, unproven until tried on the box, not possible today. Nothing has run on the workstation yet, so nothing is proven by us. "Yes" here means proven by the vendor's own documentation, and I have split out "Wait" and "Changed" so that neither hides inside the other three.

Stage numbers refer to the [roadmap](04-roadmap.md).

## Count

| Mark | Rows |
|---|---|
| Yes | 193 |
| Box | 31 |
| Wait | 6 |
| Not today | 7 |
| Changed | 28 |
| **Total** | **265** |

Some rows bundle several items the brief lists together, so the counts are of rows in this table, not of bullet points in the brief.

## 2. Project-based workspace

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| A dedicated workspace per Project | Yes | 3 | |
| Scenes, Max files, CAD drawings and references per Project | Yes | 3 | Shown as views over the folders you already have |
| Textures, material libraries, furniture, meshes, landscape assets | Yes | 2, 7 | Project folders plus the studio-wide Library |
| Lighting configurations and rendering settings | Yes | 5, 8 | Read from the scene; saved looks come later |
| Image and video references, generated media, final renders | Yes | 3, 9 | |
| Project-specific AI instructions and history | Yes | 1 | Standing Rules and History |
| Create, archive and manage Projects | Yes | 3, 11 | Archive pack in Stage 11 |
| Duplicate a Project | Changed | 3 | Copies settings, rules and links. Large files are not copied unless you ask |
| Import entire Project directories | Yes | 3 | Linked in place, not moved |
| Organise files automatically by type and purpose | Changed | 3 | Organised as views. Files on disk are not moved, so nothing else breaks |
| Preview files without opening other software | Yes | 3 | Pictures, EXR, PDF, video, FBX, OBJ, glTF, USD. DWG later |
| Preview of a .max scene | Box | 3 | The thumbnail stored inside the file |
| Version history | Yes | 1 | Numbered scene versions, Change Records, History |
| Backups | Changed | 1 | Recovery Points protect scenes. Backing up the storage itself stays with your storage system |
| Track dependencies between scenes, textures, proxies and files | Yes | 4 | From the live scene; closed scenes through a documented function |
| Local, external and network storage | Yes | 2 | An unplugged drive shows as offline, not as missing |
| Several workstations on one Project | Yes | 11 | Designed now, built when the second Seat needs it |
| Project-specific settings, references and AI context | Yes | 1, 3 | |
| Index, do not duplicate | Yes | 2 | |
| Choice of managed storage or linking | Changed | 2 | Linking only. Two storage models double the ways files can go wrong |

## 3. Main Project screen

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| AI chat as the first screen and primary interface | Yes | 3 | In Claude Code from Stage 1 |
| Natural-language instructions | Yes | 1 | |
| Upload images and reference materials | Yes | 1 | |
| Attach Project files and scenes | Yes | 3 | A scene is attached as a live Max window |
| Ask AI to perform production tasks | Yes | 1 onward | Each kind of task arrives with its stage |
| Request materials, textures, meshes, vegetation | Yes | 1, 2, 7, 10 | |
| Instruct AI to operate connected plugins | Yes | 1 onward | Through Extensions |
| Generate and run multi-step workflows | Yes | 6 | |
| Monitor progress and review results | Yes | 1, 3 | |
| Project Explorer | Yes | 3 | |
| Plugin and tool access in one area | Yes | 6 | A simple list from Stage 3 |
| Production pipeline quick access (eight areas) | Changed | 3 onward | Each area appears when it works. No empty buttons |
| Live 3ds Max connection panel | Yes | 3 | Session, scene, selection, status |
| Task and agent manager | Yes | 3 | Render queues from Stage 8 |
| Premium, minimal, intuitive interface | Yes | 3 | |

## 4. Direct 3ds Max integration

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Launch 3ds Max and open Project files | Yes | 3 | |
| Detect running sessions | Yes | 0 | |
| Identify the active scene | Yes | 0 | |
| Read hierarchy and object information | Yes | 0 | In pages, never the whole scene at once |
| Selected objects and their properties | Yes | 0 | |
| Material assignments and modifiers | Yes | 0 | |
| Geometry, cameras, lights, scene settings | Yes | 0 | |
| Execute operations in the active scene | Yes | 1 | |
| Create geometry | Yes | 1, 10 | Simple objects first |
| Modify geometry | Box | 10 | As a modifier on top or on a copy; never on the Locked Set without you |
| Apply materials and textures | Yes | 1 | |
| Place and manipulate assets | Yes | 7 | |
| Create vegetation and landscape elements | Box | 10 | See Forest Pack below |
| Configure lighting | Yes | 5 | |
| Prepare scenes for rendering | Yes | 4, 8 | |
| Save scenes and manage versions | Yes | 1 | Always as a new numbered version |
| Return status and errors | Yes | 0 | Including busy, blocked by a dialog, not responding |
| Bridge using Python, MAXScript, a custom plugin, a local service, events and MCP | Yes | 0 | All six are used |
| Real scene operations, not simulated | Yes | all | A stage is finished only in real Max |
| Stability on scenes of 170 GB and more | Box | 0 | Measured first |
| Preserve geometry, modifiers, materials, hierarchy and dependencies unless authorised | Yes | 1 | Locked Set for shape, position and deletion; approval for everything else |

## 5. AI production engine

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Not dependent on a single AI provider | Changed | 3 | Claude runs the conversation. Everything beneath it is open to any model |
| Switch models by capability, cost and availability | Changed | 3 | Per Role among Claude models; other providers for pictures, film and 3D |
| Text reasoning, image understanding | Yes | 1 | |
| 3D scene understanding | Yes | 1 | Through Look actions and renders. The AI does not read scene files directly |
| 3D asset generation | Box | 7 | Background use only until ten furniture references are tested |
| Image and video generation | Yes | 9 | |
| Code generation | Yes | 1 | As a Free Script, always under the strictest rules |
| Workflow automation, tool execution, plugin orchestration | Yes | 1, 6 | |
| **Modelling:** create objects and geometry | Yes | 1, 10 | |
| Generate and modify architectural details | Not today | 10 | No evidence AI does this reliably in Max |
| Assist with facade modelling | Not today | 10 | Advice and simple repeating components only |
| Generate architectural components | Box | 10 | Railings, louvres, planters, paving |
| Modify selected elements from instructions | Yes | 1 | Listed properties and materials; shape changes in Stage 10 |
| **Landscaping:** design layouts | Yes | 10 | As a proposal to approve |
| Place trees, plants, grass | Box | 10 | Forest Pack scripting is unproven; fallback is another scatter tool or placed proxies |
| Work with terrain | Not today | | |
| Realistic planting arrangements | Box | 10 | Judged by you against references |
| Match a landscape style from references | Box | 10 | Choosing plants by look is Yes; arranging them is unproven |
| **Materials:** identify from a reference | Yes | 1 | |
| Generate physically based materials | Box | 1 | MatForge has not yet run in real Max |
| Configure properties, apply maps, V-Ray-compatible | Yes | 1 | |
| Realistic scale and surface | Box | 1 | The ten-material test measures this |
| **Assets:** search and source models | Yes | 7 | Your Library; outside sites by their class |
| Generate or modify meshes | Box | 7 | Generated Assets, background only |
| Place assets in the correct locations | Box | 7 | Placing at a given point is Yes; choosing the right point is judged by you |
| Manage proxies and high-poly models | Yes | 7 | |
| Scale and orientation | Yes | 7 | Checked on arrival |
| **Lighting:** analyse the set-up | Yes | 5 | |
| Create and configure lights | Yes | 5 | |
| Suggest improvements | Yes | 5 | |
| Match lighting references | Box | 5 | MaxGaffer has not yet run in real Max |
| Preserve composition | Yes | 5 | Cameras are not touched |
| **Scene preparation:** missing assets, broken paths | Yes | 4 | |
| Incompatible materials | Yes | 4 | |
| Optimise geometry and proxies | Box | 4 | Through MaxSlim, MaxOptimizer, MaxRescue |
| Prepare for V-Ray and Vantage | Yes | 4, 8 | |
| AI executes tasks, not explains them | Yes | 1 | |

## 6. Central plugin hub

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| One place for every tool | Yes | 6 | Three lists: Max Plugins, Extensions, Connectors |
| Discover plugins | Changed | 6 | Detects what is installed in Max. No marketplace |
| Install, uninstall and update | Changed | 6 | For Extensions and Connectors. Max Plugins keep their vendors' installers and licences |
| Enable and disable | Yes | 6 | |
| Manage permissions | Yes | 1, 6 | Look, Add, Change, and a ceiling per Role |
| Configure settings | Yes | 6 | |
| Manage dependencies | Yes | 6 | Each Extension states what it needs; the Hub shows whether it is met |
| Monitor execution | Yes | 3 | |
| Connect external services, manage API connections | Yes | 2 | Connectors; keys in the Windows credential store |
| View documentation | Yes | 6 | |
| Track errors and execution history | Yes | 1 | History |
| Fourteen plugin categories | Yes | 1 to 10 | Covered as listed below the table |
| Landscaping plugins place vegetation in the scene | Box | 10 | |
| Material plugins create and apply materials | Yes | 1 | |
| Modelling plugins create or modify geometry | Box | 10 | |
| Lighting plugins configure real lighting | Yes | 5 | |
| Rendering plugins prepare and run jobs | Yes | 8 | |
| Results applied in the scene, not handed over for manual import | Yes | 1 | |
| Common framework giving tools Project, scene, selection, material and asset context | Yes | 1 | The Extension contract |
| Sthyra Plugin SDK | Changed | 6 | Written after three Extensions exist, so it is drawn from real use |
| SDK: standard interfaces, permissions, scene access, asset access, commands, errors, results, AI compatibility | Yes | 6 | All eight are in the contract |

The fourteen categories and what covers each: architectural modelling (Stage 10), material creation (MatForge), texture generation (MatForge), landscaping (Stage 10, gated), furniture and meshes (Stage 7), asset management (Library), lighting (MaxGaffer), scene optimisation (MaxSlim, MaxOptimizer, MaxRescue), rendering (render manager and V-Ray), AI image generation (Connectors), AI video generation (Connectors and Render to Film), post-production (PLATE, as a separate app), CAD and BIM (gated probe), automation and scripting (Workflows and Free Scripts).

## 7. Unified material library

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Local hard drives and studio libraries | Yes | 2 | |
| Chaos Cosmos | Wait | 7 | By Hand until Chaos answers in writing |
| Chaos Scans | Not today | | No script access found |
| "POLYGON" (Poliigon) | Wait | 7 | By Hand until Poliigon answers in writing |
| Online PBR libraries | Yes | 2 | Poly Haven and ambientCG |
| Other texture and material websites | Changed | 7 | By Hand: you download, Sthyra OS checks and files. No scraping |
| User-provided URLs | Changed | 2 | Fetched only when the site is Open or Account |
| 1. Analyse the reference | Yes | 1 | |
| 2. Identify material type and appearance | Yes | 1 | |
| 3. Search connected libraries | Yes | 2 | |
| 4. Find the closest matches | Yes | 2 | Done on the workstation, so it works on NDA Projects |
| 5. Inspect maps and resolution | Yes | 2 | |
| 6. Check licensing and download permission | Yes | 2 | Source class and Licence Note |
| 7. Download where authorised | Yes | 2 | |
| 8. Organise in the central library | Yes | 2 | Through the Holding Folder |
| 9. Configure for the renderer | Yes | 1 | V-Ray |
| 10. Apply to the selected object | Yes | 1 | |
| 11. Display the result for approval | Yes | 1 | Before and after, then Keep or Reverse |
| Twelve map and mapping types | Yes | 1, 2 | Exact coverage depends on MatForge, confirmed in Stage 0 |
| Convert between material formats and renderers | Box | 2 | V-Ray is Yes. Corona through MatForge is unproven |
| Recognise incomplete or unsuitable materials | Yes | 2 | Missing maps, low resolution |

## 8. 3D mesh and asset library

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| One library for all asset kinds (eleven listed) | Yes | 7 | People are also served by STAFFAGE |
| Local asset drives | Yes | 2, 7 | |
| Online libraries | Changed | 7 | Most forbid automatic download, so they are By Hand |
| Search, preview, organise, import | Yes | 7 | |
| Download | Changed | 7 | Automatic only from Open and Account sources |
| AI picks assets from references and scene needs | Yes | 7 | You judge the choice |
| Check polygon count, texture size, scale, format, proxy | Yes | 7 | |
| Check geometry quality | Box | 7 | Only what can be measured |
| Check renderer compatibility | Box | 7 | Scene-format assets need Max to inspect |
| Check licensing | Yes | 7 | Licence Note; older assets marked "source unknown" |
| FBX and OBJ | Yes | 7 | |
| USD and glTF | Box | 7 | Script options unconfirmed |

## 9. Rendering

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| V-Ray 7.5 | Yes | 0 | It is V-Ray 7 Update 5. Stage 0 records what is installed |
| Chaos Vantage 3.5 | Changed | 8 | Live review only. No public way to drive Vantage unattended |
| NVIDIA RTX | Yes | 8 | Used by V-Ray GPU and Vantage as they are |
| DLSS | Changed | 8 | Viewport options inside Vantage. Nothing for Sthyra OS to build |
| MCP-based rendering integrations | Not today | | Chaos's own covers SketchUp and Rhino; one for Vantage is announced without a date |
| Prepare scenes, detect missing assets, optimise | Yes | 4 | |
| Configure render settings | Yes | 8 | As an approval list |
| Manage cameras | Yes | 5 | |
| Manage render elements | Yes | 8 | |
| Identify rendering errors | Box | 8 | Read from V-Ray's log |
| Execute rendering, monitor progress, manage queues | Yes | 8 | |
| Organise outputs, compare versions | Yes | 8 | |
| Detect workstations, monitor hardware, assign jobs, track status, recover failures | Wait | 8 | Done by the render manager; proven in its trial |
| Manage output locations | Yes | 8 | A fresh folder per job |
| Prevent conflicting access to Project files | Yes | 8 | A frozen scene copy per job |
| Its own central render management system | Changed | 8 | Bought, not built |
| V-Ray distributed rendering | Box | 8 | Documented; licence counting awaits Chaos |
| Unattended Vantage rendering on the Pool | Wait | 8 | Only if the trial proves it and Chaos confirms the licence |
| AI recommends render configurations | Yes | 8 | |

## 10. AI viewport and real-time visualisation

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Chaos Vantage as the real-time view | Yes | 8 | |
| Starting the live link by script | Box | 8 | Fallback: one click by the artist |
| Other real-time engines | Changed | | Not planned. Vantage is the engine |
| AI image generation and editing, AI video, Runway, others | Yes | 9 | Higgsfield first, Runway as fallback |
| Start an AI visualisation from an image | Yes | 9 | |
| Start one from a scene | Changed | 9 | Through a real render (Finish) or a viewport grab (Concept) |
| Enhance visual quality, improve lighting | Yes | 9 | As a Finish |
| Cinematic variations, visual references | Yes | 9 | As Concepts |
| Add environmental elements | Yes | 9 | Checked like any Finish |
| Image-to-video, cinematic previews | Yes | 9 | |
| Post-production outputs | Yes | 9 | Through PLATE |
| Results stay connected to the Project | Yes | 9 | A note beside each file |
| Explicit preservation of geometry, massing, facade, openings, balconies | Box | 9 | No model guarantees it. Our outline check flags changes; its accuracy is measured on twenty renders |
| Preservation of materials, vegetation, composition | Not today | 9 | Not checkable automatically. You judge |
| Distinguish scene changes, enhancement and variations | Yes | 9 | Scene Edit, Finish, Concept, enforced by the Guard |
| A live AI-enhanced viewport | Not today | | Nothing dependable to build on this year |

## 11. Runway and AI media

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Image generation, editing, image-to-video, video generation | Yes | 9 | |
| Cinematic camera movements | Box | 9 | Through first and last frames. True camera moves come from MaxFarm |
| Scene enhancement, post-production | Yes | 9 | |
| Pick Project images without re-uploading | Yes | 9 | |
| Save results into the right Project folders | Yes | 9 | Downloaded at once, because result links expire within days |
| Storyboarding, shot planning, camera direction, continuity | Yes | 9 | |

## 12. Multi-agent architecture

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Not one giant chatbot | Yes | 1 | A Coordinator and Roles |
| Ten named agents | Changed | 1 to 10 | Added as Slices need them, each with a ceiling |
| Project Manager Agent | Changed | 1 | The Coordinator plans the work. People, tasks and deadlines stay in Desk |
| Central orchestration | Yes | 1 | |
| The tropical-landscape example, end to end | Box | 10 | Depends on planting by script |
| Execution plans, approval checkpoints, rollback | Yes | 1 | |

## 13. Project memory

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Identity, style, references, constraints | Yes | 1 | Standing Rules |
| Approved materials, approved and rejected results | Yes | 1 | History of Keep and Reverse |
| Preferred vegetation, modelling standards, rendering settings | Yes | 4 to 10 | |
| Previous instructions | Yes | 1 | |
| "Do not change the building" stays in force | Yes | 1 | Enforced by the Locked Set, not by the AI's memory |
| Does not ask again for what the Project knows | Yes | 3 | |
| Searchable history of conversations, tasks, outputs and scene changes | Yes | 3 | |

## 14. Automation and workflow builder

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| A visual workflow system | Changed | 6 | Saved Workflows written from a sentence. Canvas after ten are in regular use |
| Reusable workflows and templates | Yes | 6 | |
| Run operations in sequence | Yes | 6 | |
| Run independent operations in parallel | Changed | 6 | Only for work outside Max. Max does one thing at a time |
| Approval checkpoints, retry, inspect intermediate results | Yes | 6 | |
| Reuse across Projects | Yes | 6 | |
| AI writes workflows from instructions | Yes | 6 | |

## 15. Technical architecture

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Modular Windows desktop platform | Yes | 3 | |
| Desktop interface | Yes | 3 | Electron, because the conversation kit is TypeScript |
| C#/.NET | Changed | | Not used. Nothing in the design needs it |
| Python services, MAXScript and Max Python | Yes | 0 | The Guard and the Max-side package |
| MCP-compatible interfaces | Yes | 0 | |
| Local database and asset indexing | Yes | 2 | |
| Background workers | Yes | 2 | |
| Live communication between parts | Yes | 0 | |
| Cloud and local AI models | Yes | 2, 3 | A local model builds the index |
| Shared network storage | Yes | 11 | |
| Render-farm communication | Wait | 8 | Through the render manager |
| No hardcoded AI provider | Changed | 3 | As in section 5 |
| No hardcoded plugin ecosystem | Yes | 6 | |
| No duplication of large assets | Yes | 2 | |
| Secure keys and credentials | Yes | 1 | Never shown to the AI |
| Plugin sandboxing | Changed | 1 | Declared levels plus a check after each run. Extensions are our own code |
| Permission controls | Yes | 1 | |
| Recovery from failed operations | Yes | 1 | |
| Detailed logging and execution history | Yes | 1 | |
| Automatic backup before every destructive operation | Changed | 1 | A Change Record every time; a Recovery Point when a record cannot reverse it |
| Version compatibility checks | Yes | 6 | |
| File dependency management | Yes | 4 | |
| Several 3ds Max sessions | Yes | 1 | All are listed; a session attaches to one |
| Clear line between local and cloud | Yes | 1 | Cloud Allowed or NDA, enforced by the Guard |

## 16. Interface

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Minimal, good typography, spacious, clean navigation | Yes | 3 | |
| Light mode first, dark mode supported | Yes | 3 | |
| No clutter, no unnecessary dashboards, context-aware panels | Yes | 3 | |
| Fast interactions | Box | 3 | Depends on how quickly Max answers on heavy scenes |
| Chat at the centre; tools expand when needed | Yes | 3 | |

## 17. Security, quality control and reliability

| Brief item | Mark | Stage | Note |
|---|---|---|---|
| Never overwrite Project files without safeguards | Yes | 1 | Scenes are saved as new versions, never over the old one |
| Version history and recovery points | Yes | 1 | |
| Validate operations before running | Yes | 1 | |
| Approve destructive actions | Yes | 1 | Every Change, not only destructive ones |
| A record of every AI scene change | Yes | 1 | |
| Track plugin permissions | Yes | 6 | |
| Protect credentials | Yes | 1 | |
| Verify downloaded assets | Yes | 2 | Holding Folder |
| Respect third-party licensing | Yes | 2 | |
| Detect failed or incomplete operations | Yes | 1 | |
| Undo or roll back | Yes | 1 | |
| Reversal identical for materials | Box | 0 | Measured before Stage 1 |
| Never silently change critical geometry or replace approved assets | Yes | 1 | |

## 18. The single screen

| "From that single screen, we can…" | Mark | Stage |
|---|---|---|
| Chat with AI | Yes | 3 |
| Open and control 3ds Max | Yes | 3 |
| Model architectural elements | Box | 10 |
| Create landscapes | Box | 10 |
| Find and apply materials | Yes | 1, 2 |
| Search and import 3D meshes | Yes | 7 |
| Access every installed plugin | Yes | 6 |
| Connect external websites and asset libraries | Changed | 2, 7 |
| Generate visual references | Yes | 9 |
| Configure V-Ray | Yes | 8 |
| Launch Chaos Vantage | Yes | 8 |
| Manage distributed rendering | Wait | 8 |
| Generate cinematic images and videos | Yes | 9 |
| Coordinate several AI agents | Yes | 1 to 10 |
| Monitor the whole pipeline | Yes | 3, 8 |

## Everything marked "Not today", in one place

1. AI that generates or modifies architectural detail reliably.
2. AI-assisted facade modelling beyond advice and simple repeating components.
3. Terrain work by instruction.
4. Chaos Scans as a connected source.
5. Rendering driven through a Chaos MCP for 3ds Max or Vantage.
6. Automatic checking that materials, vegetation and composition are preserved in an AI picture.
7. A live AI-enhanced viewport.

## Everything waiting on someone else

| Item | Waiting on |
|---|---|
| Poliigon as a connected source | Poliigon's written answer |
| Chaos Cosmos as a connected source | Chaos's written answer |
| Render-node licence counting | Chaos's written answer |
| Workstation detection, job assignment and recovery | The render manager trial |
| Unattended Vantage rendering | The trial and Chaos |
| Render-farm communication from Sthyra OS | The trial |
