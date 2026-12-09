# Sthyra OS

The studio's single workspace for producing architectural visualisation, organised by project, where an AI acts inside professional 3D software under the artist's control.

## Language

### Workspace

**Project**:
One architectural project (for example Trifecta Veranza) with its scenes, references, outputs, standing rules and history.
_Avoid_: job, file, workspace

**Library**:
A studio-wide collection of materials or assets that Projects point to and never own.
_Avoid_: asset drive, project assets, managed storage

**Seat**:
One person on one workstation using Sthyra OS.
_Avoid_: user, licence, install

**Pool**:
The studio workstations that take render jobs while their artist is away.
_Avoid_: farm, render farm, nodes

**Desk**:
Sthyra Desk, the separate tool that is the one place for clients, people, tasks and deadlines. Sthyra OS reads it and never duplicates it.
_Avoid_: PM tool, task manager, project manager

**Hub**:
The one place in Sthyra OS where Max Plugins are listed and Extensions and Connectors are managed.
_Avoid_: plugin hub, store, marketplace

**Slice**:
One workflow working end to end in real 3ds Max, from request to approved result.
_Avoid_: feature, phase, milestone

### Tools

"Plugin" on its own is ambiguous and is not used. It is always one of the three terms below.

**Max Plugin**:
Vendor software that runs inside 3ds Max, such as V-Ray, Forest Pack or RailClone. Sthyra OS detects it, checks its version and drives it, and never installs, updates or licenses it.
_Avoid_: plugin

**Extension**:
A package built on the Sthyra SDK that adds a capability to Sthyra OS.
_Avoid_: plugin, add-on, tool

**Connector**:
A signed-in link from Sthyra OS to an outside service or library.
_Avoid_: plugin, integration, API

**Bridge**:
The link through which Sthyra OS acts in a live 3ds Max session.
_Avoid_: integration, MCP, link

**Guard**:
The single checkpoint every action passes through before it reaches 3ds Max. It applies the Look, Add and Change levels, the Locked Set and approvals, and no front end can go around it.
_Avoid_: safety layer, permission system, middleware

### Actions in the scene

**Attached Scene**:
The one open 3ds Max scene that an AI session acts on. It is named in every plan and approval.
_Avoid_: active scene, current file

**Look**:
An action that only reads the scene.
_Avoid_: query, inspect

**Add**:
An action that creates new objects, materials or lights and touches nothing that already existed.
_Avoid_: create, insert

**Change**:
An action that alters or deletes something that already existed, or saves over a file. It needs the artist's approval.
_Avoid_: edit, modify, destructive action

**Typed Action**:
An action from Sthyra OS's own fixed list, whose effects are known before it runs.
_Avoid_: tool call, command

**Extension Command**:
A capability offered by an Extension, with a declared level and a Change Record of what it did.
_Avoid_: tool, plugin function

**Free Script**:
Code written for the moment, whose effects cannot be known before it runs. It is always a Change at the strictest setting.
_Avoid_: script, snippet

**Standing Approval**:
The artist's approval of one kind of Change on a named group of objects, lasting until the session ends.
_Avoid_: auto-approve, trust mode

**Locked Set**:
The objects in a Project whose shape and position no instruction can alter, and which cannot be deleted, until the artist unlocks them. The artist names the set once per Project; a material on a locked object is an ordinary Change.
_Avoid_: protected objects, frozen

**Change Record**:
The account of one Change: what was touched, its value before and its value after. It lets that one Change be reversed later without disturbing other work.
_Avoid_: journal, log, diff, undo history

**Set Aside**:
An object taken out of the scene's working view but kept, so that a removal can be reversed. Sthyra OS sets objects aside instead of deleting them.
_Avoid_: delete, hide, archive

**Recovery Point**:
A saved state of the whole scene that it can be returned to. One is taken at the start of an AI session and before any Change that cannot be reversed from its Change Record.
_Avoid_: backup, snapshot, version

### The AI

**Role**:
A named specialisation of the AI with its own instructions, its own tools and a ceiling on the level of action it may take.
_Avoid_: agent, bot

**Coordinator**:
The Role that receives the artist's request and hands work to other Roles.
_Avoid_: orchestrator, main agent, Project Manager Agent

**Workflow**:
A saved, named sequence of Typed Actions and Extension Commands that the artist can run again, with approval points inside it.
_Avoid_: macro, pipeline, node graph

### Outputs

**Scene Edit**:
A result that is a real change in the 3ds Max scene.
_Avoid_: modification, 3D change

**Finish**:
A result where AI is applied on top of a real render and the architecture in the picture is kept.
_Avoid_: enhancement, AI render, post

**Concept**:
A result that is an AI-invented picture, including any AI picture made from a viewport grab instead of a real render. It is watermarked and can never be delivered to a client.
_Avoid_: variation, AI image, Explore, mood image, AI viewport

### Sources

**Source**:
An outside place that materials or assets come from. Every Source is Open, Account or By Hand.
_Avoid_: site, marketplace, provider

**Open**:
A Source with a free licence and an official way for programs to fetch from it. Sthyra OS may search and download there by itself.
_Avoid_: free site

**Account**:
A Source usable only through the vendor's official route on the studio's own account, one asset at a time with the artist present.
_Avoid_: paid site, subscription

**By Hand**:
A Source with no official route for programs. A person downloads; Sthyra OS files the download into the Library.
_Avoid_: manual, scraped

**Holding Folder**:
Where every file from outside waits until it has been checked. Nothing reaches a Library without passing through it.
_Avoid_: quarantine, downloads folder

**Licence Note**:
The record kept with a Library asset saying where it came from, its licence, the account used and the date.
_Avoid_: metadata, provenance

**Generated Asset**:
A 3D model made by an AI service. It is labelled, and allowed only as background filler until an artist promotes it.
_Avoid_: AI model, AI mesh

### Project data

**Standing Rule**:
An instruction that holds for a whole Project, confirmed by a person. The AI may propose one and never adopts one by itself.
_Avoid_: memory, preference, project instruction

**History**:
The automatic, uneditable record of every request, Change Record, approval and rejection in a Project.
_Avoid_: log, memory, timeline

**Cloud Allowed**:
A Project setting under which scene data, drawings and renders may be sent to outside AI services.
_Avoid_: online mode

**NDA**:
A Project setting under which only text about the scene leaves the studio; no images, drawings or files are sent, and image and video generation are off.
_Avoid_: local only, offline, private mode
