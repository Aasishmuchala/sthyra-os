"""The internal action that runs one Extension Command. Reached only from Guard code, never from the AI."""

from __future__ import annotations

from typing import Any

from .. import extension_host
from ..registry import action
from ..scene_api import SceneApi


# Level "change" puts the whole command inside one undo group: a failure anywhere cancels every write it made.
@action("extension.run", "change", internal=True)
def extension_run(scene: SceneApi, values: dict[str, Any]) -> Any:
    return extension_host.run(scene, values)
