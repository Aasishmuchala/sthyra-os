---
status: accepted (2026-12-09)
---

# Link folders, never copy; the index stays on the workstation

The original brief allowed a choice between managed storage and linking. Sthyra OS only links: it indexes Project and Library folders where they already are (workstation, NAS, external drive) and never copies or moves them, because scenes and assets are too large to duplicate and scenes refer to them by path. The search index lives on the workstation, since a database file on a network share is unsafe. Each project folder holds one small Sthyra folder with its rules and history, so those travel with the Project.

## Consequences

A Library is shared by many Projects and owned by none; removing a Project never removes Library files.
