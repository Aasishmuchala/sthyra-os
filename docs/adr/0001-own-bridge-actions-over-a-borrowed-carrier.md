---
status: accepted (2026-12-09)
---

# Our own bridge actions over a borrowed carrier

Sthyra OS acts in 3ds Max through its own small set of bridge actions (Look, Add, Change) and enforces approvals itself; the connection underneath (the carrier) is replaceable. The first carrier is our own copy of the MIT-licensed community bridge `cl0nazepamm/3dsmax-mcp`, pinned to a version we have read through, because the studio runs 3ds Max 2026 and that bridge already solves running on Max's single thread, several open Max windows and detecting a blocking dialog.

## Considered Options

- **Autodesk's official MCP server.** Shipped in 3ds Max 2027.3 on 2026-11-19 as a Tech Preview with no commitments, and it needs Max 2027.3. It becomes the second carrier, tested when the studio moves to 2027.3 or when it leaves Tech Preview, whichever comes first.
- **A carrier written from scratch.** Rejected: it repeats solved work and delays the first proof in real Max.
- **The community bridge used as it is, as the safety boundary.** Rejected: its default tool runs any Python inside Max, so approvals must not depend on the carrier.

## Consequences

Existing Max tools keep their own in-Max code and are called through the bridge. Swapping the carrier must not change any approval rule.
