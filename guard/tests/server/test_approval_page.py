"""The approval page (server/approval_page.py) and `approval-url` (cli_approval.py) over real HTTP on 127.0.0.1.

The server is the Guard's app (`create_app`, which mounts the page in serve modes) on a stand-in Guard over the sample
world, so a decision on the page runs the real `decisions.*` handlers against the stand-in for 3ds Max. A `Visitor` is
the person's browser: it keeps the page's cookie and sends the page's own Origin and form body unless a test says
otherwise. Tests that decide something get a Guard of their own; the refusals share one, since they change nothing.
"""

from __future__ import annotations

import hashlib
import html
import http.client
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import urlencode, urlsplit

import pytest
from PIL import Image

from sthyra_guard import cli_approval, registry
from sthyra_guard.cli_claude import NOT_RUNNING
from sthyra_guard.clock import FixedClock
from sthyra_guard.config import GuardConfig
from sthyra_guard.core.rules import locked_set_reason
from sthyra_guard.jsonio import write_json_atomic
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.server import approval_page
from sthyra_guard.server.app import ServerContext, ServerThread, create_app
from sthyra_guard.server.approval_page import ADDRESS_S, COOKIE, PAGE_HEADERS, SESSION_S, ApprovalPage
from sthyra_guard.server.roles import registry_for
from sthyra_guard.world import create_world

NOW = "2026-12-09T10:00:00.000Z"
APP_SECRET = "app-secret-for-the-approval-tests"
MCP_SECRET = "mcp-secret-for-the-approval-tests"
FORM = "application/x-www-form-urlencoded"
WALL = ["obj-vz-2041", "obj-vz-2042", "obj-vz-2043"]
SEEDED_WALL = ["Terracotta_Ribbed_Red", "Terracotta_Ribbed_Red", "Terracotta_Ribbed_Dark"]
CRANE = "obj-vz-5120"
CRANE_AT = "12000, 30500, 0"
MARKUP = '<img src=x onerror="alert(1)">Crane</td><script>alert(2)</script>'
REQUIRED_HEADERS = {
    "content-security-policy": "default-src 'self'; frame-ancestors 'none'; form-action 'self'",
    "x-frame-options": "DENY",
    "cache-control": "no-store",
    # same-origin, not no-referrer: under no-referrer a browser posts the page's own forms with `Origin: null`.
    "referrer-policy": "same-origin",
}


class Guard:
    """One served stand-in Guard and its approval page."""

    def __init__(self, kernel: GuardKernel, server: ServerThread, page: ApprovalPage) -> None:
        self.kernel = kernel
        self.server = server
        self.page = page

    @property
    def port(self) -> int:
        return self.server.port

    @property
    def origin(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def scene(self) -> Any:
        return self.kernel.max_link.standin.scene("mw-01")  # type: ignore[union-attr]

    def materials(self, ids: list[str] = WALL) -> list[str]:
        return [self.scene()._objects[i].props["Material"] for i in ids]

    def state_of(self, change_id: str) -> str:
        return self.kernel.change(change_id)["state"]

    def history(self, project_id: str = "veranza") -> list[dict[str, Any]]:
        return self.kernel.store.read_history(project_id)

    def call(self, name: str, *args: Any) -> Any:
        with self.kernel.lock:
            try:
                return self.kernel.call(name, list(args))
            finally:
                self.kernel.persist()


def _serve(tmp: Path, contract_dir: Path) -> Guard:
    config = GuardConfig(data_dir=tmp / "data", mode="stand-in", contract_dir=contract_dir)
    kernel = create_world(config, clock=FixedClock.at(NOW), options={"now": NOW, "applyStepMs": 0})
    ctx = ServerContext(mode="stand-in", contract_dir=contract_dir, config=config, kernel=kernel, app_secret=APP_SECRET, mcp_secret=MCP_SECRET)
    app = create_app(ctx)
    server = ServerThread(app).start()
    return Guard(kernel, server, app.state.approval_page)


@pytest.fixture(scope="module")
def shared(tmp_path_factory: pytest.TempPathFactory, contract_dir: Path) -> Iterator[Guard]:
    g = _serve(tmp_path_factory.mktemp("approval"), contract_dir)
    yield g
    g.server.stop()


@pytest.fixture
def fresh(tmp_path: Path, contract_dir: Path) -> Iterator[Guard]:
    g = _serve(tmp_path, contract_dir)
    yield g
    g.server.stop()


# ---------------------------------------------------------------- the person's browser
def send(port: int, method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], str]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    connection.request(method, path, body=body, headers=headers or {})
    response = connection.getresponse()
    payload = response.read()
    connection.close()
    return response.status, {k.lower(): v for k, v in response.getheaders()}, payload.decode("utf-8", "replace")


def address(g: Guard, credential: str = APP_SECRET) -> str:
    status, _, body = send(g.port, "POST", "/approval/address", b"", {"Authorization": f"Bearer {credential}"})
    assert status == 200, body
    return json.loads(body)["url"]


def path_of(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.path}?{parts.query}"


def token_of(url: str) -> str:
    return urlsplit(url).query.removeprefix("t=")


def cookie_of(headers: dict[str, str]) -> str:
    match = re.match(rf"{COOKIE}=([^;]+)", headers.get("set-cookie", ""))
    assert match, headers
    return match.group(1)


class Visitor:
    """A browser on the approval page: the page's cookie, its own Origin, its own form body."""

    def __init__(self, g: Guard) -> None:
        self.g = g
        self.cookie: str | None = None

    def enter(self) -> Visitor:
        status, headers, _ = send(self.g.port, "GET", path_of(address(self.g)))
        assert status == 303, status
        self.cookie = cookie_of(headers)
        return self

    def headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        return ({"Cookie": f"{COOKIE}={self.cookie}"} if self.cookie else {}) | (extra or {})

    def get(self, path: str = "/approval/", headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], str]:
        return send(self.g.port, "GET", path, headers=self.headers(headers))

    def page(self) -> str:
        status, _, body = self.get()
        assert status == 200, body
        return body

    def token(self) -> str:
        match = re.search(r'name="token" value="([^"]+)"', self.page())
        assert match
        return match.group(1)

    def post(
        self,
        fields: dict[str, str] | None = None,
        *,
        raw: bytes | None = None,
        origin: str | None = "own",
        content_type: str | None = FORM,
        headers: dict[str, str] | None = None,
    ) -> tuple[int, dict[str, str], str]:
        sent = self.headers(headers)
        if origin is not None:
            sent["Origin"] = self.g.origin if origin == "own" else origin
        if content_type is not None:
            sent["Content-Type"] = content_type
        body = raw if raw is not None else urlencode(fields or {}).encode()
        return send(self.g.port, "POST", "/approval/decide", body, sent)

    def decide(self, change_id: str, decision: str, **extra: str) -> str:
        """Clicks a button: the answer sends the browser back to the page, which is read and answered."""
        status, headers, body = self.post({"token": self.token(), "change": change_id, "decision": decision, **extra})
        assert status == 303 and headers["location"] == "/approval/", (status, body)
        return self.page()


def notice_of(page: str) -> str:
    match = re.search(r'<div class="notice notice--(done|refused)" role="status"><p>(.*?)</p>', page, re.S)
    assert match, page
    return match.group(1) + ": " + match.group(2)


def snapshot(g: Guard) -> tuple[Any, ...]:
    return (g.state_of("chg-0147"), g.materials(), len(g.history()), len(g.history("alder")))


# ---------------------------------------------------------------- the one-time address
def test_only_the_app_secret_gets_an_address(shared: Guard) -> None:
    role_token = registry_for(shared.kernel).issue("veranza", "sess-approval", "material")
    for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": f"Bearer {MCP_SECRET}"}, {"Authorization": f"Bearer {role_token}"}, {"Authorization": APP_SECRET}):
        status, _, _ = send(shared.port, "POST", "/approval/address", b"", headers)
        assert status == 401, headers
    url = address(shared)
    assert re.fullmatch(rf"http://127\.0\.0\.1:{shared.port}/approval/enter\?t=[A-Za-z0-9_-]{{40,}}", url)
    token = token_of(url)
    assert token not in shared.page._addresses, "only the digest is kept"
    assert hashlib.sha256(token.encode()).hexdigest() in shared.page._addresses
    assert send(shared.port, "GET", "/approval/address", headers={"Authorization": f"Bearer {APP_SECRET}"})[0] == 405


def test_entering_sets_a_strict_cookie_and_leaves_no_token_in_the_address(shared: Guard) -> None:
    url = address(shared)
    status, headers, _ = send(shared.port, "GET", path_of(url))
    assert status == 303
    assert headers["location"] == "/approval/", "the token is not carried on"
    cookie = headers["set-cookie"]
    attributes = {part.strip().split("=", 1)[0].lower(): part.strip() for part in cookie.split(";")[1:]}
    assert "httponly" in attributes
    assert attributes["samesite"].lower() == "samesite=strict"
    assert attributes["path"] == "Path=/approval"
    assert attributes["max-age"] == f"Max-Age={SESSION_S}"
    assert token_of(url) not in cookie, "the cookie is not the token"
    visitor = Visitor(shared)
    visitor.cookie = cookie_of(headers)
    page = visitor.page()
    assert "Assign Travertine_Veranza_01 to 3 objects" in page and "Veranza_Tower_A_v14.max" in page


def test_a_used_address_is_refused_the_second_time(shared: Guard) -> None:
    path = path_of(address(shared))
    assert send(shared.port, "GET", path)[0] == 303
    status, headers, body = send(shared.port, "GET", path)
    assert status == 403
    assert "set-cookie" not in headers
    assert html.escape(approval_page.ENTER_REFUSED) in body
    assert "chg-0147" not in body


def test_an_expired_address_is_refused(shared: Guard, monkeypatch: pytest.MonkeyPatch) -> None:
    path = path_of(address(shared))
    started = shared.page.now()
    monkeypatch.setattr(shared.page, "now", lambda: started + ADDRESS_S + 1)
    status, headers, _ = send(shared.port, "GET", path)
    assert status == 403 and "set-cookie" not in headers
    monkeypatch.undo()
    assert send(shared.port, "GET", path)[0] == 403, "an ended address is forgotten, not kept for later"


def test_an_unknown_or_missing_token_is_refused(shared: Guard) -> None:
    for path in ("/approval/enter", "/approval/enter?t=", "/approval/enter?t=not-a-token-the-guard-gave"):
        status, headers, _ = send(shared.port, "GET", path)
        assert status == 403 and "set-cookie" not in headers, path


def test_a_session_ends_by_time(shared: Guard, monkeypatch: pytest.MonkeyPatch) -> None:
    visitor = Visitor(shared).enter()
    assert visitor.get()[0] == 200
    started = shared.page.now()
    monkeypatch.setattr(shared.page, "now", lambda: started + SESSION_S + 1)
    assert visitor.get()[0] == 403


# ---------------------------------------------------------------- what opens the page, and what the cookie opens
def test_the_page_opens_only_with_its_cookie(shared: Guard) -> None:
    role_token = registry_for(shared.kernel).issue("veranza", "sess-approval", "material")
    for headers in (
        {},
        {"Authorization": f"Bearer {APP_SECRET}"},
        {"Authorization": f"Bearer {MCP_SECRET}"},
        {"Authorization": f"Bearer {role_token}"},
        {"Cookie": f"{COOKIE}=not-a-session"},
    ):
        status, _, body = send(shared.port, "GET", "/approval/", headers=headers)
        assert status == 403, headers
        assert "chg-0147" not in body and "<form" not in body
        assert html.escape(approval_page.NO_SESSION) in body


def test_an_mcp_role_token_cannot_open_the_page_or_decide(shared: Guard) -> None:
    role_token = registry_for(shared.kernel).issue("veranza", "sess-approval", "material")
    before = snapshot(shared)
    stranger = Visitor(shared)
    assert stranger.get(headers={"Authorization": f"Bearer {role_token}"})[0] == 403
    token = Visitor(shared).enter().token()
    status, _, _ = stranger.post({"token": token, "change": "chg-0147", "decision": "approve"}, headers={"Authorization": f"Bearer {role_token}"})
    assert status == 403
    assert snapshot(shared) == before


def test_the_page_cookie_opens_nothing_else(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    cookie = {"Cookie": f"{COOKIE}={visitor.cookie}"}
    json_body = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    assert send(shared.port, "POST", "/rpc/changes.list", json.dumps({"args": ["veranza"]}).encode(), cookie | json_body)[0] == 401
    assert send(shared.port, "POST", "/rpc/decisions.approve", json.dumps({"args": ["chg-0147"]}).encode(), cookie | json_body)[0] == 401
    assert send(shared.port, "GET", "/rpc/_describe", headers=cookie)[0] == 401
    assert send(shared.port, "GET", "/events", headers=cookie)[0] == 401
    assert send(shared.port, "GET", "/media/pictures/x.png", headers=cookie)[0] == 401
    initialize = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}).encode()
    assert send(shared.port, "POST", "/mcp", initialize, cookie | json_body)[0] == 401
    assert send(shared.port, "POST", "/mcp/role/material", initialize, cookie | json_body)[0] == 401
    assert send(shared.port, "POST", "/anthropic/turn-1/v1/messages", b"{}", cookie | json_body)[0] == 401
    assert shared.state_of("chg-0147") == "awaiting-approval"


# ---------------------------------------------------------------- the headers and the HTML
def test_every_answer_under_approval_carries_the_page_headers(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    answers = {
        "page": visitor.get(),
        "enter": send(shared.port, "GET", path_of(address(shared))),
        "enter refused": send(shared.port, "GET", "/approval/enter?t=nothing"),
        "page refused": send(shared.port, "GET", "/approval/"),
        "decide refused": visitor.post({"decision": "approve"}, origin=None),
        "decide as JSON": visitor.post(raw=b"{}", content_type="application/json"),
        "style sheet": send(shared.port, "GET", "/approval/page.css"),
        "no picture": visitor.get("/approval/media/pictures/none.png"),
        "no such route": send(shared.port, "GET", "/approval/nothing-here"),
        "decide by GET": visitor.get("/approval/decide"),
    }
    for name, (status, headers, _) in answers.items():
        for header, value in REQUIRED_HEADERS.items():
            assert headers.get(header) == value, (name, status, header)
        assert headers.get("x-content-type-options") == "nosniff", name
        assert headers.get("cross-origin-resource-policy") == "same-origin", name
    assert answers["decide by GET"][0] == 405
    assert PAGE_HEADERS["content-security-policy"] == REQUIRED_HEADERS["content-security-policy"]


def test_the_page_is_plain_html_with_no_script(shared: Guard) -> None:
    page = Visitor(shared).enter().page()
    assert "<script" not in page.lower()
    assert not re.search(r"\son[a-z]+\s*=", page, re.I), "no event attributes"
    assert "style=" not in page and "<style" not in page, "the style sheet is the page's own file"
    assert '<link rel="stylesheet" href="/approval/page.css">' in page
    assert "http://" not in page and "https://" not in page, "nothing from elsewhere"


def test_the_page_lists_per_project_with_the_attached_scene_and_the_buttons(shared: Guard) -> None:
    page = Visitor(shared).enter().page()
    veranza = page[page.index('id="project-veranza"') : page.index('id="project-alder"')]
    alder = page[page.index('id="project-alder"') :]
    assert "Trifecta Veranza" in veranza and "Attached Scene <strong>Veranza_Tower_A_v14.max</strong>" in veranza
    assert "Waiting for approval · 1" in veranza and "Waiting for Keep or Reverse" not in veranza
    for name, before in zip(["Facade_Cladding_West_T1", "Facade_Cladding_West_T2", "Facade_Cladding_West_Return"], SEEDED_WALL):
        assert f"<td>{name}</td><td>Material</td><td>{before}</td><td>Travertine_Veranza_01</td>" in veranza
    assert 'value="approve">Approve</button>' in veranza
    assert 'value="standing-approval">Approve with a Standing Approval</button>' in veranza, "chg-0147 is eligible"
    assert 'value="reject">Reject</button>' in veranza
    assert "Waiting for Keep or Reverse · 1" in alder and "chg-0061" in alder and "Alder_Court_Block_B_v07.max" in alder
    assert 'value="keep">Keep</button>' in alder and 'value="reverse">Reverse</button>' in alder
    assert "Change Record cr-0061" in alder
    assert "chg-0144" not in page and "chg-0132" not in page, "decided Changes are not listed"
    assert page.count('name="token"') == page.count("<form"), "every form carries the form token"


def test_a_scene_object_named_with_markup_is_shown_escaped(fresh: Guard) -> None:
    fresh.scene()._objects[CRANE].name = MARKUP
    out = fresh.call(
        "tools.submit",
        {"projectId": "veranza", "role": "modelling", "requestKind": "typed-action", "action": "object.transform", "objectIds": [CRANE], "values": {"position": "1, 2, 3"}},
    )
    assert out["status"] == "awaiting-decision", out
    assert fresh.kernel.change(out["changeId"])["items"][0]["objectName"] == MARKUP
    page = Visitor(fresh).enter().page()
    assert html.escape(MARKUP) in page
    assert MARKUP not in page and "<img" not in page and "<script" not in page


def test_a_free_script_shows_its_text_escaped_and_the_strictest_facts(fresh: Guard) -> None:
    code = 'print("</code></li></ol><script>alert(3)</script>")\nprint(1)'
    out = fresh.call(
        "tools.submit",
        {"projectId": "veranza", "role": "technical", "requestKind": "free-script", "action": "free-script.propose", "values": {"script": code, "purpose": "Rename <b>all</b>"}},
    )
    assert out["status"] == "awaiting-decision", out
    page = Visitor(fresh).enter().page()
    article = page[page.index(f'id="{out["changeId"]}"') :]
    article = article[: article.index("</article>")]
    assert html.escape('print("</code></li></ol><script>alert(3)</script>")') in article
    assert "<script" not in page
    assert "Rename &lt;b&gt;all&lt;/b&gt;" in article and "Stated by the AI, not checked." in article
    for fact in approval_page.STRICT_FACTS:
        assert f"<li>{fact}</li>" in article
    assert "Approve this Free Script</button>" in article
    assert "standing-approval" not in article, "a Free Script is never offered a Standing Approval"
    assert "Standing Approval: A Free Script is approved one at a time." in article


def test_pictures_come_through_the_page_for_its_session_only(fresh: Guard) -> None:
    picture = fresh.kernel.config.data_dir / "media" / "approval-test" / "before.png"
    picture.parent.mkdir(parents=True)
    Image.new("RGB", (4, 3), (200, 120, 80)).save(picture)
    with fresh.kernel.lock:
        fresh.kernel.change("chg-0147")["beforeMedia"] = {"src": "sthyra-media://guard/approval-test/before.png", "alt": "Before <b>render</b>"}
    visitor = Visitor(fresh).enter()
    page = visitor.page()
    assert '<img src="/approval/media/approval-test/before.png" alt="Before &lt;b&gt;render&lt;/b&gt;">' in page
    status, headers, _ = visitor.get("/approval/media/approval-test/before.png")
    assert status == 200 and headers["content-type"] == "image/png"
    assert send(fresh.port, "GET", "/approval/media/approval-test/before.png")[0] == 403
    assert send(fresh.port, "GET", "/approval/media/approval-test/before.png", headers={"Authorization": f"Bearer {APP_SECRET}"})[0] == 403
    for path in ("/approval/media/../secrets/app-secret", "/approval/media/%2e%2e/secrets/app-secret", "/approval/media/approval-test/none.png"):
        assert visitor.get(path)[0] == 404, path


# ---------------------------------------------------------------- refused posts change nothing
def test_a_cross_origin_post_is_refused(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    token = visitor.token()
    before = snapshot(shared)
    fields = {"token": token, "change": "chg-0147", "decision": "approve"}
    for origin in (f"http://127.0.0.1:{shared.port + 1}", "http://example.com", "null", f"https://127.0.0.1:{shared.port}", f"http://localhost:{shared.port}"):
        status, _, body = visitor.post(fields, origin=origin)
        assert status == 403, origin
        assert html.escape(approval_page.OTHER_ORIGIN) in body
    assert snapshot(shared) == before


def test_a_post_with_no_origin_is_refused(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    before = snapshot(shared)
    status, _, body = visitor.post({"token": visitor.token(), "change": "chg-0147", "decision": "approve"}, origin=None)
    assert status == 403 and html.escape(approval_page.OTHER_ORIGIN) in body
    assert snapshot(shared) == before


def test_a_missing_or_wrong_form_token_is_refused(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    other = Visitor(shared).enter()
    before = snapshot(shared)
    for fields in (
        {"change": "chg-0147", "decision": "approve"},
        {"token": "", "change": "chg-0147", "decision": "approve"},
        {"token": "wrong", "change": "chg-0147", "decision": "approve"},
        {"token": other.token(), "change": "chg-0147", "decision": "approve"},
    ):
        status, _, body = visitor.post(fields)
        assert status == 403, fields
        assert html.escape(approval_page.WRONG_FORM) in body
    assert snapshot(shared) == before


def test_a_post_without_the_cookie_is_refused(shared: Guard) -> None:
    token = Visitor(shared).enter().token()
    before = snapshot(shared)
    stranger = Visitor(shared)
    fields = {"token": token, "change": "chg-0147", "decision": "approve"}
    for headers in ({}, {"Authorization": f"Bearer {APP_SECRET}"}, {"Cookie": f"{COOKIE}=not-a-session"}):
        status, _, body = stranger.post(fields, headers=headers)
        assert status == 403, headers
        assert html.escape(approval_page.NO_SESSION) in body
    assert snapshot(shared) == before


def test_a_json_body_is_refused(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    token = visitor.token()
    before = snapshot(shared)
    fields = {"token": token, "change": "chg-0147", "decision": "approve"}
    as_json = json.dumps(fields).encode()
    as_form = urlencode(fields).encode()
    for content_type, raw in (
        ("application/json", as_json),
        ("application/json; charset=utf-8", as_json),
        ("text/plain", as_form),
        ("multipart/form-data; boundary=x", as_form),
        (None, as_form),
    ):
        status, _, body = visitor.post(raw=raw, content_type=content_type)
        assert status == 415, content_type
        assert html.escape(approval_page.NOT_A_FORM) in body
    assert snapshot(shared) == before


def test_odd_forms_are_refused(shared: Guard) -> None:
    visitor = Visitor(shared).enter()
    token = visitor.token()
    before = snapshot(shared)
    assert visitor.post({"token": token, "change": "chg-0147", "decision": "approve-everything"})[0] == 400
    assert visitor.post({"token": token, "change": "", "decision": "approve"})[0] == 400
    twice = f"token={token}&token={token}&change=chg-0147&decision=approve".encode()
    assert visitor.post(raw=twice)[0] == 400
    large = urlencode({"token": token, "change": "chg-0147", "decision": "reject", "note": "x" * 9000}).encode()
    assert visitor.post(raw=large)[0] == 413
    assert snapshot(shared) == before


# ---------------------------------------------------------------- decisions, through the Guard's own handlers
def test_approve_works_and_the_change_moves_on(fresh: Guard) -> None:
    visitor = Visitor(fresh).enter()
    page = visitor.decide("chg-0147", "approve")
    assert fresh.state_of("chg-0147") == "awaiting-verdict"
    assert fresh.materials() == ["Travertine_Veranza_01"] * 3
    title = "Assign Travertine_Veranza_01 to 3 objects"
    assert notice_of(page) == f"done: Approved chg-0147: {title}. Keep or Reverse it below."
    assert any(e["kind"] == "approval" and e["summary"] == f"Approved chg-0147: {title}." for e in fresh.history())
    veranza = page[page.index('id="project-veranza"') : page.index('id="project-alder"')]
    assert "Waiting for approval" not in veranza and "Waiting for Keep or Reverse · 1" in veranza
    assert 'value="keep">Keep</button>' in veranza and "Change Record cr-0147" in veranza
    assert "notice--done" not in visitor.page(), "the outcome is shown once"


def test_keep_works(fresh: Guard) -> None:
    visitor = Visitor(fresh).enter()
    visitor.decide("chg-0147", "approve")
    page = visitor.decide("chg-0147", "keep")
    assert fresh.state_of("chg-0147") == "kept"
    assert notice_of(page) == "done: Kept chg-0147: Assign Travertine_Veranza_01 to 3 objects."
    assert fresh.history()[-1]["kind"] == "kept"
    assert 'id="chg-0147"' not in page


def test_reverse_works(fresh: Guard) -> None:
    visitor = Visitor(fresh).enter()
    visitor.decide("chg-0147", "approve")
    page = visitor.decide("chg-0147", "reverse")
    assert fresh.state_of("chg-0147") == "reversed"
    assert fresh.materials() == SEEDED_WALL
    title = "Assign Travertine_Veranza_01 to 3 objects"
    assert notice_of(page) == f"done: Reversed chg-0147: {title}. The previous values are back in Veranza_Tower_A_v14.max."


def test_reject_works_with_the_persons_note(fresh: Guard) -> None:
    visitor = Visitor(fresh).enter()
    page = visitor.decide("chg-0147", "reject", note="Too  warm\nfor the client")
    assert fresh.state_of("chg-0147") == "rejected"
    assert fresh.materials() == SEEDED_WALL
    assert fresh.history()[-1]["summary"].endswith("Note: Too warm for the client")
    assert notice_of(page) == "done: Rejected chg-0147: Assign Travertine_Veranza_01 to 3 objects. Nothing changed in Veranza_Tower_A_v14.max."


def test_a_busy_3ds_max_is_checked_at_the_moment_of_the_decision(fresh: Guard) -> None:
    """Alder's 3ds Max is rendering in the sample world: Reverse is refused there, live, in the Guard's words."""
    visitor = Visitor(fresh).enter()
    page = visitor.decide("chg-0061", "reverse")
    assert notice_of(page) == (
        "refused: <strong>Not reversed.</strong> 3ds Max is busy: Rendering camera C02. Sthyra OS waits and never "
        "interrupts it. Ask again when it is free."
    )
    assert fresh.state_of("chg-0061") == "awaiting-verdict"


def test_a_standing_approval_goes_to_the_same_handler_the_app_calls(fresh: Guard) -> None:
    real = registry.binding("decisions.approve")
    assert real is not None
    seen: list[tuple[Any, ...]] = []

    def spy(k: GuardKernel, *args: Any) -> Any:
        seen.append(args)
        return real.fn(k, *args)

    visitor = Visitor(fresh).enter()
    with registry.overriding("decisions.approve", spy):
        page = visitor.decide("chg-0147", "standing-approval")
    assert seen == [("chg-0147", {"standingApproval": True})]
    assert fresh.state_of("chg-0147") == "awaiting-verdict"
    approvals = fresh.call("session.get", "veranza")["standingApprovals"]
    assert [a["group"]["name"] for a in approvals] == ["West facade cladding"]
    assert "Standing Approval for Material assigned on West facade cladding, until this session ends." in notice_of(page)


def test_a_locked_set_refusal_at_approve_shows_the_guards_sentence_and_changes_nothing(fresh: Guard) -> None:
    out = fresh.call(
        "tools.submit",
        {"projectId": "veranza", "role": "modelling", "requestKind": "typed-action", "action": "object.transform", "objectIds": [CRANE], "values": {"position": "1, 2, 3"}},
    )
    change_id = out["changeId"]
    fresh.call("lockedSet.lock", "veranza", [CRANE])
    visitor = Visitor(fresh).enter()
    page = visitor.decide(change_id, "approve")
    sentence = locked_set_reason([fresh.scene()._objects[CRANE].name])
    assert notice_of(page) == f"refused: <strong>Not applied.</strong> {html.escape(sentence)}"
    assert fresh.state_of(change_id) == "awaiting-approval"
    assert fresh.scene()._objects[CRANE].props["Position"] == CRANE_AT
    assert fresh.history()[-1]["kind"] == "refusal", "the Guard records its refusal, as it does for the app"
    assert f'id="{change_id}"' in page and 'value="approve">Approve</button>' in page, "it still waits for a decision"


def test_a_refusal_is_the_guards_own_sentence(fresh: Guard) -> None:
    visitor = Visitor(fresh).enter()
    page = visitor.decide("chg-0147", "keep")
    assert notice_of(page) == "refused: <strong>Not kept.</strong> chg-0147 is not waiting for Keep or Reverse."
    page = visitor.decide("chg-9999", "approve")
    assert notice_of(page).startswith("refused: <strong>Not applied.</strong> ")
    assert fresh.state_of("chg-0147") == "awaiting-approval"


def test_objects_changed_again_offer_reverse_anyway(fresh: Guard) -> None:
    visitor = Visitor(fresh).enter()
    page = visitor.decide("chg-0139", "reverse")
    assert notice_of(page) == "refused: <strong>Not reversed.</strong> Canopy_Fascia_03 changed again since this Change."
    assert 'value="chg-0139"><button type="submit" name="decision" value="reverse-anyway">Reverse anyway</button>' in page
    assert fresh.state_of("chg-0139") == "kept"
    page = visitor.decide("chg-0139", "reverse-anyway")
    assert fresh.state_of("chg-0139") == "reversed"
    assert notice_of(page).startswith("done: Reversed chg-0139: ")


# ---------------------------------------------------------------- approval-url
def _running(g: Guard, secret: str = APP_SECRET) -> Path:
    data = g.kernel.config.data_dir
    write_json_atomic(data / "guard.json", {"pid": os.getpid(), "port": g.port, "mode": "stand-in", "startedAt": NOW})
    (data / "secrets").mkdir(exist_ok=True)
    (data / "secrets" / "app-secret").write_text(secret, encoding="utf-8")
    return data


def test_approval_url_prints_a_one_time_address(fresh: Guard, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.delenv("CLAUDECODE", raising=False)
    data = _running(fresh)
    assert cli_approval.main(["--data-dir", str(data)]) == 0
    out = capsys.readouterr()
    url = out.out.strip()
    assert re.fullmatch(rf"http://127\.0\.0\.1:{fresh.port}/approval/enter\?t=[A-Za-z0-9_-]{{40,}}", url)
    assert out.err.strip() == cli_approval.HOW_TO_USE
    assert send(fresh.port, "GET", path_of(url))[0] == 303
    assert send(fresh.port, "GET", path_of(url))[0] == 403


def test_approval_url_through_the_guards_command(fresh: Guard) -> None:
    data = _running(fresh)
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    out = subprocess.run([sys.executable, "-m", "sthyra_guard", "approval-url", "--data-dir", str(data)], capture_output=True, text=True, env=env, timeout=60)
    assert out.returncode == 0, out.stderr
    assert send(fresh.port, "GET", path_of(out.stdout.strip()))[0] == 303


def test_approval_url_refuses_inside_a_claude_code_shell(fresh: Guard, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setenv("CLAUDECODE", "1")
    data = _running(fresh)
    assert cli_approval.main(["--data-dir", str(data)]) == 1
    out = capsys.readouterr()
    assert out.out == "" and out.err.strip() == cli_approval.INSIDE_CLAUDE_CODE
    assert fresh.page._addresses == {}, "no address was asked for"


def test_approval_url_needs_a_running_guard_and_its_secret(fresh: Guard, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.delenv("CLAUDECODE", raising=False)
    assert cli_approval.main(["--data-dir", str(tmp_path / "nothing")]) == 1
    assert capsys.readouterr().err.strip() == NOT_RUNNING
    data = _running(fresh, secret="another-secret-of-the-right-shape")
    assert cli_approval.main(["--data-dir", str(data)]) == 1
    assert capsys.readouterr().err.strip() == cli_approval.NO_ADDRESS
    (data / "secrets" / "app-secret").unlink()
    assert cli_approval.main(["--data-dir", str(data)]) == 1
    assert capsys.readouterr().err.strip() == cli_approval.NO_SECRET
    assert fresh.page._addresses == {}
