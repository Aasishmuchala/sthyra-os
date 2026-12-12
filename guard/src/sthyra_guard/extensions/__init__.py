"""Extensions on the Guard's side: the contract (manifest), the command table and the Hub list (registry), the common
result (result) and the after-check's comparison of what a command declared with what it did (compare).

Nothing here runs Extension code: only Max does, through the internal action `extension.run` (max/sthyra_max/
extension_host.py). This package is not imported when the Guard starts; the code that applies a Change uses it.
"""

from .compare import Comparison, Declared, compare_declared
from .manifest import CommandSpec, Manifest, ManifestError, parse_manifest, read_manifest
from .registry import CommandEntry, ExtensionRegistry, LoadedExtension, LoadProblem, hub_entry
from .result import ExtensionResult, ResultError, failed_result, parse_result, read_result

__all__ = [
    "CommandEntry",
    "CommandSpec",
    "Comparison",
    "Declared",
    "ExtensionRegistry",
    "ExtensionResult",
    "LoadProblem",
    "LoadedExtension",
    "Manifest",
    "ManifestError",
    "ResultError",
    "compare_declared",
    "failed_result",
    "hub_entry",
    "parse_manifest",
    "parse_result",
    "read_manifest",
    "read_result",
]
