---
status: accepted (2026-12-09)
---

# One repository for Sthyra OS; existing tools stay outside it

All Sthyra OS code (the Guard, our copy of the bridge, the app) lives in one private repository shared by the Mac and the Windows box, so the Guard and the app change together and every piece can be run in real 3ds Max from the same checkout. The existing tools (the eight Max tools, PLATE, STAFFAGE, Render to Film) keep their own folders and are called from it, because they are wrapped, not merged (ADR-0002). Splitting the Guard and the app into separate repositories was rejected: their contract is still moving, and two repositories would let them drift apart.
