"""The two Open Connectors (ADR-0009): Poly Haven and ambientCG, both CC0, both with a route published for programs.

Nothing here reads a Source's web pages. Each Connector speaks only to its Source's documented API and download hosts,
sends only the person's search words, and hands files to the Holding Folder (T20), which decides what enters the Library.
"""

from .ambientcg import AmbientCgConnector
from .http import FixtureTransport, HttpTransport, UrllibTransport
from .polyhaven import PolyHavenConnector
from .types import ConnectorError, DownloadedFiles, SourceResult

__all__ = [
    "AmbientCgConnector",
    "ConnectorError",
    "DownloadedFiles",
    "FixtureTransport",
    "HttpTransport",
    "PolyHavenConnector",
    "SourceResult",
    "UrllibTransport",
]
