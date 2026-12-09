---
status: accepted (2026-12-09)
---

# TypeScript app, Python Guard

The app is Electron with TypeScript; the Guard, and everything else that touches 3ds Max, is Python. Both follow code the studio already has (Render to Film Desktop is Electron, the eight Max tools are Python, and Python is the language Max itself runs), and the split matches ADR-0004, where the Guard is a separate service that any front end reaches. A single-language Windows-native app in .NET was rejected because it would reuse none of that.
