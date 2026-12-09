---
status: accepted (2026-12-09)
---

# Change Records first, Recovery Points sparingly

The original brief asked for an automatic backup before every destructive operation. Studio scenes are heavy enough that saving a copy before every Change would stall the artist, and returning the whole scene to an earlier copy would also discard the artist's own later work. So every Change keeps a Change Record that can reverse that one Change on its own, and a full Recovery Point is taken only at the start of an AI session and before a Change that cannot be reversed from its record.
