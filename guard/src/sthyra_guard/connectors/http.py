"""The one place a Connector touches the network, and the stand-in used by every test.

A Connector is given a transport. `UrllibTransport` reaches only the hosts on its Connector's list, over https,
with a 30 second timeout and a generic client name, and checks every redirect against the same list.
`FixtureTransport` answers from files and raises on anything else.
"""

from __future__ import annotations

import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Iterable, Protocol

from ..jsonio import StrictJsonError, loads
from .types import ConnectorError

TIMEOUT_SECONDS = 30
CLIENT_NAME = "SthyraOS-Connector/1"
CLIENT_HEADER = "User-Agent"  # conventions: allow agent the HTTP header name that names the client
MAX_JSON_BYTES = 64 * 1024 * 1024


class HttpTransport(Protocol):
    def get_json(self, url: str, params: dict[str, str] | None = None) -> Any: ...

    def download(self, url: str, dest: Path) -> int:
        """Writes the file to `dest` (whole or not at all) and returns its size in bytes."""
        ...


def host_allowed(host: str, allowed: Iterable[str]) -> bool:
    host = host.lower().rstrip(".")
    return any(host == a or host.endswith("." + a) for a in (h.lower() for h in allowed))


def with_params(url: str, params: dict[str, str] | None) -> str:
    if not params:
        return url
    joiner = "&" if urllib.parse.urlsplit(url).query else "?"
    return url + joiner + urllib.parse.urlencode(params)


class _CheckedRedirects(urllib.request.HTTPRedirectHandler):
    def __init__(self, check: Any) -> None:
        self._check = check

    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> Any:
        self._check(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class UrllibTransport:
    def __init__(self, allowed_hosts: Iterable[str], *, timeout: float = TIMEOUT_SECONDS) -> None:
        self.allowed_hosts = tuple(h.lower() for h in allowed_hosts)
        self.timeout = timeout
        self._opener = urllib.request.build_opener(_CheckedRedirects(self.check_url))

    def check_url(self, url: str) -> None:
        """Refuses, before any connection, an address that is not https or whose host is not on the list."""
        parts = urllib.parse.urlsplit(url)
        host = parts.hostname or ""
        if parts.scheme != "https" or not host_allowed(host, self.allowed_hosts):
            raise ConnectorError("host-not-allowed", "This Source may not be reached at that address.")

    def _open(self, url: str) -> Any:
        self.check_url(url)
        request = urllib.request.Request(url, headers={CLIENT_HEADER: CLIENT_NAME, "Accept": "*/*"})
        try:
            return self._opener.open(request, timeout=self.timeout)
        except urllib.error.HTTPError as error:
            raise ConnectorError("source-refused", f"The Source answered with status {error.code}.") from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise ConnectorError("source-unreachable", "The Source could not be reached.") from None

    def get_json(self, url: str, params: dict[str, str] | None = None) -> Any:
        with self._open(with_params(url, params)) as response:
            body = response.read(MAX_JSON_BYTES + 1)
        if len(body) > MAX_JSON_BYTES:
            raise ConnectorError("source-bad-answer", "The Source's answer was too large to read.")
        try:
            return loads(body)
        except StrictJsonError:
            raise ConnectorError("source-bad-answer", "The Source's answer could not be read.") from None

    def download(self, url: str, dest: Path) -> int:
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_name(dest.name + ".part")
        size = 0
        try:
            with self._open(url) as response, part.open("wb") as out:
                while chunk := response.read(1 << 20):
                    out.write(chunk)
                    size += len(chunk)
            part.replace(dest)
        except BaseException:
            part.unlink(missing_ok=True)
            raise
        return size


class FixtureTransport:
    """Maps full URLs (query string included, as `with_params` writes it) to fixture files. Nothing else answers."""

    def __init__(self, routes: dict[str, Path]) -> None:
        self.routes = dict(routes)
        self.calls: list[tuple[str, str]] = []

    def _file(self, kind: str, url: str) -> Path:
        self.calls.append((kind, url))
        try:
            return self.routes[url]
        except KeyError:
            raise ConnectorError("fixture-missing", f"No fixture for {url}") from None

    def get_json(self, url: str, params: dict[str, str] | None = None) -> Any:
        return loads(self._file("get_json", with_params(url, params)).read_bytes())

    def download(self, url: str, dest: Path) -> int:
        data = self._file("download", url).read_bytes()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return len(data)


def check_link(url: object, allowed: Iterable[str]) -> str:
    """A download address an answer named: https and a host on the Connector's list, or the Connector refuses it."""
    if not isinstance(url, str):
        raise ConnectorError("source-bad-answer", "The Source's answer did not say where to fetch the file.")
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https" or not host_allowed(parts.hostname or "", allowed):
        raise ConnectorError("host-not-allowed", "The Source named a file at an address this Connector may not reach.")
    return url


def safe_join(root: Path, relative: str) -> Path:
    """`relative` under `root`, never outside it: no absolute path, no `..`, no drive letter or backslash tricks."""
    parts = [p for p in relative.replace("\\", "/").split("/") if p not in ("", ".")]
    if not parts or any(p == ".." or ":" in p for p in parts) or relative.startswith(("/", "\\")):
        raise ConnectorError("source-bad-answer", "The Source named a file with an unsafe name.")
    target = root.joinpath(*parts)
    root_resolved = root.resolve()
    if root_resolved != target.resolve() and root_resolved not in target.resolve().parents:
        raise ConnectorError("source-bad-answer", "The Source named a file with an unsafe name.")
    return target
