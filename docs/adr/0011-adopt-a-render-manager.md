---
status: accepted (2026-12-09); product choice pending a trial
---

# Adopt a render manager; do not build one

The original brief asked Sthyra OS to manage the render pool itself. Instead Sthyra OS drives an existing render manager (submit, watch, retry), because queueing, idle detection and failure recovery across machines are solved problems. The first candidate is Pulze RenderFlow, which is actively developed, can be driven fully by another program and lets workstations join when idle. The fallback is AWS Deadline, which works but has been in maintenance mode since 2025-11-07. The RenderFlow trial starts only when the render Slice begins.

## Consequences

- Sthyra OS adds its own rules on top: a job goes only to Pool machines with enough memory for the scene, renders from a frozen copy of the scene, and writes into its own new folder.
- Vantage stays live review only unless the trial shows unattended Vantage rendering works and Chaos confirms the licence it needs.
- Cloud rendering is out of year one.
