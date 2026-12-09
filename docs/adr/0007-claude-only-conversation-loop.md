---
status: accepted (2026-12-09)
---

# The app's conversation loop is Claude-only; everything below it is open to any model

The original brief said no hardcoded AI provider. The app's conversation loop is nevertheless built on Anthropic's Claude Agent SDK, which runs Claude models only, because it already provides approval pauses of any length, Roles with their own tools and model, and saved sessions; a provider-neutral loop would mean writing and maintaining all three ourselves. Provider neutrality is kept below the loop: the Guard, Extensions and Connectors are open to any model, and other providers do the specialist work (image, video, 3D) through Connectors.

## Consequences

- Replacing Claude as the brain means rebuilding the conversation loop only.
- The app needs a studio API key, because Anthropic does not allow an app to run on its users' subscription logins. Stage zero is one person's own use of Claude Code and needs no key.
