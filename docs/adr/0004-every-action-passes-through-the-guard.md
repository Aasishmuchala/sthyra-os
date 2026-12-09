---
status: accepted (2026-12-09)
---

# Every action passes through the Guard

All safety rules (the Look, Add and Change levels, the Locked Set, approvals, Change Records and Recovery Points) are enforced by one local service, the Guard, that sits between any AI and 3ds Max, and not by the app's screens. We chose this so that no front end can skip the rules, and so the first Slice can be proven from an existing chat program on the Windows box before any Sthyra OS screen exists. Rules kept inside the app would be bypassed by any second way into Max.

## Consequences

- The desktop app moves from first to second in the original brief's stage order: stage zero has no Sthyra OS screens.
- An action that is pre-approved never reaches an approval step, so Change actions are never placed on a pre-approved list.
- The Guard, not the chat program, saves and opens before-and-after renders, so approval does not depend on what a given chat program can display.
- A request reaches the Guard as a Typed Action, an Extension Command or a Free Script. Anything that cannot declare its effects in advance is a Free Script, and a Free Script is always a Change at the strictest setting: the artist sees it, a Recovery Point is taken first, and the Locked Set is compared before and after.
- A Standing Approval covers one kind of Change on a named group of objects for one session. It is never available for Free Scripts, deletions, saving over files or anything in the Locked Set.
