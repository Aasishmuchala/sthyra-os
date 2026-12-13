"""The approval page (architecture 4.4, Stage 0 and 1): where a person decides the Changes Claude Code asked for.

`mount(app, ctx)` joins `/approval/...` to the Guard's app in serve modes. Approval comes from a person: the AI reaches
only the two MCP tools, and no other web page can drive this one.

- `POST /approval/address`, with `Authorization: Bearer <app secret>` (the check `/rpc` makes): a one-time address,
  `http://127.0.0.1:<port>/approval/enter?t=<token>`, for `approval-url` (cli_approval.py). The token is random, kept
  in memory only as its SHA-256 digest, works once and ends after ten minutes.
- `GET /approval/enter?t=<token>`: forgets the token, starts a page session (memory only, ended by time or by a
  restart of the Guard), sets its cookie (HttpOnly, SameSite=Strict, Path=/approval) and sends the browser on to
  `/approval/`, so the token is not left in the address. The cookie opens this page and nothing else: `/rpc`,
  `/events`, `/media`, MCP and the Anthropic proxy read only their own bearer credentials, and neither the app secret
  nor an MCP credential opens this page.
- `GET /approval/`: per Project, the Changes waiting for approval and those waiting for Keep or Reverse: the Attached
  Scene's file name, the before-and-after list, the pictures, a Free Script's text with the facts of the strictest
  setting, and the buttons Approve, Reject, Standing Approval (only where the Guard finds it eligible), Keep and
  Reverse. Read through the kernel's own handlers (`projects.list`, `changes.get`).
- `POST /approval/decide`: one decision. Refused, with nothing decided, unless the Origin is the Guard's own (a missing
  Origin is refused), the body is `application/x-www-form-urlencoded` (JSON is refused), the cookie names a live page
  session, and the form carries that session's form token. The decision goes to the same `decisions.*` handler the app
  calls, through the kernel as `/rpc` does (`rpc.dispatch`), so every check on live state runs again (P2). The outcome,
  or a refusal in the Guard's own sentence, is shown on the page the browser is sent back to.
- `GET /approval/media/<path>`: a picture of the Guard's own, found as `/media` finds it (`media_path`), for a page
  session only. `GET /approval/page.css`: the page's style sheet.

Every answer under /approval carries `Content-Security-Policy: default-src 'self'; frame-ancestors 'none';
form-action 'self'`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, `Referrer-Policy: same-origin`,
`X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: same-origin`. The page is plain HTML with no
script at all, and every value is escaped: object names and Free Script text come from scenes and could hold markup.

Departure: the referrer policy is `same-origin`, not `no-referrer`. Under `no-referrer` a browser sends `Origin: null`
with the page's own form posts (the Fetch standard; seen with Chrome on 12 Dec), so the Origin check would refuse the
person as well. `same-origin` also sends nothing to any other origin, and no address on this page holds a token.

What this page cannot stop: a program that runs as the same person on this workstation (for example a Claude Code
session with a shell) can read the app secret, ask for an address and post the forms as a browser would. The Guard
cannot tell it from the person; see cli_approval.py for where that must be stopped.

The log holds which route answered and the kind of refusal: never a token, a cookie, a form value or a name.
"""

from __future__ import annotations

import hashlib
import hmac
import html
import logging
import secrets
import threading
import time
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Callable, Final
from urllib.parse import parse_qs, quote

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.middleware import Middleware
from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, RedirectResponse, Response
from starlette.routing import Mount, Route
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from ..core.text import CHANGE_KIND_LABELS, ROLE_LABELS, SETTING_LABELS, format_count, format_usd, js_string
from ..errors import GuardError
from ..jsonio import StrictJsonError, loads
from . import rpc
from .app import media_path
from .auth import authorised, unauthorised
from .rpc import json_reply

if TYPE_CHECKING:
    from ..kernel import GuardKernel
    from .app import ServerContext

log = logging.getLogger("sthyra_guard.approval")

PREFIX: Final = "/approval"
COOKIE: Final = "sthyra_approval"
ADDRESS_S: Final = 10 * 60
SESSION_S: Final = 8 * 60 * 60
MAX_ADDRESSES: Final = 16
MAX_SESSIONS: Final = 16
MAX_FORM_BYTES: Final = 8 * 1024
MAX_NOTE: Final = 500
WAITING: Final = ("awaiting-approval", "awaiting-verdict")
# How a picture of the Guard's own is named in a Change (areas/pictures.py, library/catalog_world.py), or a /media path.
GUARD_MEDIA: Final = ("sthyra-media://guard/", "/media/")

PAGE_HEADERS: Final = {
    "content-security-policy": "default-src 'self'; frame-ancestors 'none'; form-action 'self'",
    "x-frame-options": "DENY",
    "cache-control": "no-store",
    "referrer-policy": "same-origin",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin",
}

TITLE: Final = "Sthyra Guard · Approvals"
ENTER_REFUSED: Final = (
    "This address was used already or has ended. Each address works once, for ten minutes. "
    "Run approval-url in your own terminal for a new one."
)
NO_SESSION: Final = (
    "This page opens only from an address approval-url gives. Run approval-url in your own terminal, then open the "
    "address it prints."
)
OTHER_ORIGIN: Final = "The Guard takes a decision only from its own approval page. Nothing was decided."
NOT_A_FORM: Final = "The Guard takes a decision only as a form of its own approval page. Nothing was decided."
WRONG_FORM: Final = "This form is not from the page open now. Read the page again, then decide there. Nothing was decided."
TOO_LARGE: Final = "This form is larger than the approval page takes. Nothing was decided."
UNKNOWN_DECISION: Final = "The approval page does not know this decision. Nothing was decided."
NO_PICTURE: Final = "The Guard has no such picture."
COULD_NOT_READ: Final = "The Guard could not read the Changes waiting for you. Read the page again."


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def e(value: Any) -> str:
    """Any value as HTML text, escaped (quotes too, so it is safe inside an attribute)."""
    return html.escape("" if value is None else value if isinstance(value, str) else js_string(value), quote=True)


# ---------------------------------------------------------------- the headers of every answer
class PageHeaders:
    """Puts the page's headers on every answer under /approval, the router's own 404 and 405 included."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in PAGE_HEADERS.items():
                    headers[name] = value
            await send(message)

        await self.app(scope, receive, send_with_headers)


# ---------------------------------------------------------------- what the page reads
def read_waiting(kernel: GuardKernel) -> list[dict[str, Any]]:
    """Per Project (in the Guard's order), its Changes waiting for approval and for Keep or Reverse, newest first, each
    as `changes.get` answers it (live lock marks and Standing Approval eligibility)."""
    with kernel.lock:
        try:
            projects = kernel.call("projects.list", [])
            ids = [c["id"] for c in kernel.state["changes"] if c.get("state") in WAITING]
            changes = [kernel.call("changes.get", [change_id]) for change_id in ids]
        finally:
            kernel.persist()
    changes.sort(key=lambda c: c["id"], reverse=True)
    changes.sort(key=lambda c: c.get("createdAt") or "", reverse=True)
    blocks = []
    for project in projects:
        own = [c for c in changes if c.get("projectId") == project.get("id")]
        if own:
            blocks.append(
                {
                    "project": project,
                    "approval": [c for c in own if c["state"] == "awaiting-approval"],
                    "verdict": [c for c in own if c["state"] == "awaiting-verdict"],
                }
            )
    return blocks


# ---------------------------------------------------------------- the decisions
@dataclass(frozen=True)
class Decision:
    method: str
    refused_title: str
    standing: bool = False
    confirm_differing: bool = False


DECISIONS: Final = {
    "approve": Decision("decisions.approve", "Not applied"),
    "standing-approval": Decision("decisions.approve", "Not applied", standing=True),
    "reject": Decision("decisions.reject", "Not rejected"),
    "keep": Decision("decisions.keep", "Not kept"),
    "reverse": Decision("decisions.reverse", "Not reversed"),
    "reverse-anyway": Decision("decisions.reverse", "Not reversed", confirm_differing=True),
}


def args_of(decision: Decision, change_id: str, note: str) -> list[Any]:
    """The arguments the app would send for this decision."""
    if decision.standing:
        return [change_id, {"standingApproval": True}]
    if decision.confirm_differing:
        return [change_id, {"confirmDiffering": True}]
    if decision.method == "decisions.reject" and note:
        return [change_id, note]
    return [change_id]


def done_text(name: str, change: dict[str, Any]) -> str:
    """What was done, in the words the Guard writes to History."""
    change_id, title, scene = js_string(change.get("id")), js_string(change.get("title")), js_string(change.get("sceneFileName"))
    if name in ("approve", "standing-approval"):
        text = f"Approved {change_id}: {title}."
        if change.get("state") == "awaiting-verdict":
            if name == "standing-approval":
                group = change.get("group") or {}
                kind = CHANGE_KIND_LABELS.get(str(change.get("kind")), js_string(change.get("kind")))
                text += f" Standing Approval for {kind} on {js_string(group.get('name'))}, until this session ends."
            text += " Keep or Reverse it below."
        return text
    if name == "reject":
        return f"Rejected {change_id}: {title}. Nothing changed in {scene}."
    if name == "keep":
        return f"Kept {change_id}: {title}."
    return f"Reversed {change_id}: {title}. The previous values are back in {scene}."


# ---------------------------------------------------------------- the HTML
def _document(body: str) -> str:
    return (
        '<!doctype html>\n<html lang="en-GB">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>{e(TITLE)}</title>\n"
        f'<link rel="stylesheet" href="{PREFIX}/page.css">\n'
        f"</head>\n<body>\n{body}\n</body>\n</html>\n"
    )


def render_message(title: str, sentence: str) -> str:
    return _document(f'<main class="message">\n<h1>{e(title)}</h1>\n<p>{e(sentence)}</p>\n</main>')


def guard_media_path(src: Any) -> str | None:
    """The `/media` path of a picture the Guard keeps, or None for one it does not (a sample picture of the app)."""
    if not isinstance(src, str):
        return None
    for prefix in GUARD_MEDIA:
        if src.startswith(prefix) and len(src) > len(prefix):
            return src[len(prefix) :]
    return None


def _picture(media: Any, caption: str) -> str:
    if not isinstance(media, dict):
        return ""
    alt = js_string(media.get("alt") or caption)
    path = guard_media_path(media.get("src"))
    if path is None:
        return (
            f'<figure class="picture picture--elsewhere"><div class="picture__none">{e(alt)}</div>'
            f"<figcaption>{e(caption)} · this picture is kept by the app, not by the Guard</figcaption></figure>"
        )
    src = f"{PREFIX}/media/{quote(path, safe='/')}"
    return f'<figure class="picture"><img src="{e(src)}" alt="{e(alt)}"><figcaption>{e(caption)}</figcaption></figure>'


def _items(change: dict[str, Any]) -> str:
    items = change.get("items") or []
    if not items:
        return ""
    rows = []
    for item in items:
        locked = '<span class="locked">In the Locked Set</span>' if item.get("locked") else ""
        rows.append(
            f"<tr><td>{e(item.get('objectName'))}</td><td>{e(item.get('property'))}</td>"
            f"<td>{e(item.get('before'))}</td><td>{e(item.get('after'))}</td><td>{locked}</td></tr>"
        )
    count = len(items)
    return (
        f'<section class="items"><h5>What changes · {count} {"object" if count == 1 else "objects"}</h5>\n'
        '<table><thead><tr><th>Object</th><th>Property</th><th>Before</th><th>After</th><th></th></tr></thead>\n'
        f"<tbody>{''.join(rows)}</tbody></table></section>"
    )


LANGUAGES: Final = {"maxscript": "MAXScript", "python": "Python"}
STRICT_FACTS: Final = (
    "you read it",
    "a Recovery Point is taken first",
    "the Locked Set is compared before and after",
    "it is never covered by a Standing Approval",
)


def _script(change: dict[str, Any]) -> str:
    script = change.get("script")
    if not isinstance(script, dict):
        return ""
    code = js_string(script.get("code") or "")
    lines = code.split("\n")
    count = script.get("lineCount") if isinstance(script.get("lineCount"), int) else len(lines)
    language = LANGUAGES.get(str(script.get("language")), js_string(script.get("language")))
    listed = "".join(f"<li><code>{e(line) if line else ' '}</code></li>" for line in lines)
    facts = "".join(f"<li>{e(fact)}</li>" for fact in STRICT_FACTS)
    purpose = js_string(script.get("statedPurpose") or "") or "It gave no purpose."
    return (
        '<section class="strict"><h5>The strictest setting</h5>'
        f"<p>A Free Script cannot say what it will do before it runs. So:</p><ul>{facts}</ul></section>\n"
        f'<section class="purpose"><h5>What it says it does</h5><p>{e(purpose)}</p>'
        '<p class="muted">Stated by the AI, not checked. Only the after-check says what it really did.</p></section>\n'
        f'<section class="script"><h5>What it would run · {e(language)} · {e(count)} {"line" if count == 1 else "lines"}</h5>'
        f'<ol class="script__lines">{listed}</ol></section>'
    )


def _after_check(change: dict[str, Any]) -> str:
    check = change.get("afterCheck")
    if not isinstance(check, dict):
        return ""
    differing = check.get("differing") or []
    if check.get("lockedSet") == "differs":
        locked = "Differs: " + ", ".join(f"{js_string(d.get('objectName'))} ({js_string(d.get('what'))})" for d in differing)
    else:
        locked = "Unchanged"
    declared = {
        "matches": "Matches what it declared",
        "changed-more-than-declared": "Changed more than it declared"
        + (f": {', '.join(js_string(n) for n in check.get('outsideDeclared') or [])}" if check.get("outsideDeclared") else ""),
        "not-declared": "Could not say what it would do",
    }.get(str(check.get("declared")), js_string(check.get("declared")))
    rows = [
        ("Objects before", format_count(check["objectsBefore"]) if isinstance(check.get("objectsBefore"), int) else check.get("objectsBefore")),
        ("Objects after", format_count(check["objectsAfter"]) if isinstance(check.get("objectsAfter"), int) else check.get("objectsAfter")),
        ("Material assignments changed", check.get("materialAssignmentsChanged")),
        ("Locked Set", locked),
        ("Declared against done", declared),
    ]
    listed = "".join(f"<tr><th>{e(label)}</th><td>{e(value)}</td></tr>" for label, value in rows)
    action = {
        "undone": f"Undone by the Guard. Nothing is different in {js_string(change.get('sceneFileName'))}.",
        "recovery-point-offered": "The Guard offers the Recovery Point taken before it.",
    }.get(str(check.get("action")), "")
    note = f'<p class="refused-text">{e(action)}</p>' if action else ""
    return f'<section class="after-check"><h5>After-check by the Guard</h5>{note}<table>{listed}</table></section>'


def _form(token: str, change_id: str, inner: str) -> str:
    return (
        f'<form method="post" action="{PREFIX}/decide" class="actions">'
        f'<input type="hidden" name="token" value="{e(token)}">'
        f'<input type="hidden" name="change" value="{e(change_id)}">{inner}</form>'
    )


def _approval_actions(change: dict[str, Any], token: str) -> str:
    change_id = js_string(change.get("id"))
    scene = js_string(change.get("sceneFileName"))
    strictest = bool(change.get("strictest"))
    standing = change.get("standingApproval") or {}
    buttons = f'<button type="submit" name="decision" value="approve">{"Approve this Free Script" if strictest else "Approve"}</button>'
    if standing.get("eligible") is True:
        buttons += '<button type="submit" name="decision" value="standing-approval">Approve with a Standing Approval</button>'
        group = change.get("group") or {}
        n = len(group.get("objectIds") or [])
        kind = CHANGE_KIND_LABELS.get(str(change.get("kind")), js_string(change.get("kind")))
        standing_text = f"A Standing Approval covers {kind} on {js_string(group.get('name'))} ({n} {'object' if n == 1 else 'objects'}), until this session ends."
    else:
        standing_text = f"Standing Approval: {js_string(standing.get('reason') or 'not available for this Change.')}"
    note = (
        f"Approve takes a Recovery Point, runs it in {scene} as one undo step and compares the Locked Set."
        if strictest
        else f"Approve applies it in {scene} as one undo step and writes a Change Record."
    )
    reject = (
        f'<label>Note <input type="text" name="note" maxlength="{MAX_NOTE}"></label>'
        '<button type="submit" name="decision" value="reject">Reject</button>'
    )
    return (
        f'<p class="muted">{e(note)}</p>{_form(token, change_id, buttons)}'
        f'<p class="muted">{e(standing_text)}</p>{_form(token, change_id, reject)}'
    )


def _verdict_actions(change: dict[str, Any], token: str) -> str:
    change_id = js_string(change.get("id"))
    buttons = '<button type="submit" name="decision" value="keep">Keep</button>'
    if change.get("reversible"):
        buttons += '<button type="submit" name="decision" value="reverse">Reverse</button>'
        note = "Keep writes it to History. Reverse puts the previous values back from the Change Record."
    else:
        note = js_string(change.get("notReversibleReason") or "This Change cannot be reversed from a Change Record.")
    return f'<p class="muted">{e(note)}</p>{_form(token, change_id, buttons)}'


def _change(change: dict[str, Any], project: dict[str, Any], token: str) -> str:
    change_id = js_string(change.get("id"))
    kind = CHANGE_KIND_LABELS.get(str(change.get("kind")), js_string(change.get("kind")))
    role = ROLE_LABELS.get(str(change.get("role")), js_string(change.get("role")))
    asked_by = js_string((change.get("requestedBy") or {}).get("name") or "")
    facts = [change_id, kind, f"asked for by the {role} Role" + (f" for {asked_by}" if asked_by else "")]
    cost = change.get("costCents")
    if isinstance(cost, (int, float)) and not isinstance(cost, bool) and cost > 0:
        facts.append(f"costs {format_usd(cost)}")
    group = change.get("group") or {}
    n = len(group.get("objectIds") or [])
    scene = js_string(change.get("sceneFileName"))
    attached = ((project.get("attachedScene") or {}).get("fileName")) if isinstance(project.get("attachedScene"), dict) else None
    lines = [
        f'<article class="change" id="{e(change_id)}">',
        f"<h4>{e(change.get('title'))}</h4>",
        f'<p class="muted">{e(" · ".join(facts))}</p>',
        f"<p>In <strong>{e(scene)}</strong>"
        + (f" · {e(group.get('name'))} ({n} {'object' if n == 1 else 'objects'})" if group.get("name") and n else "")
        + "</p>",
    ]
    if attached != change.get("sceneFileName"):
        now = f"the Attached Scene is {attached} now" if attached else "the Project has no Attached Scene now"
        moved = f"It was asked for in {scene}; {now}."
        lines.append(f'<p class="refused-text">{e(moved)}</p>')
    lines.append(_items(change))
    pictures = _picture(change.get("beforeMedia"), "Before")
    if change.get("state") == "awaiting-verdict":
        pictures += _picture(change.get("afterMedia"), "After")
    if pictures:
        lines.append(f'<div class="pictures">{pictures}</div>')
    lines.append(_script(change))
    lines.append(_after_check(change))
    if change.get("state") == "awaiting-approval":
        lines.append(_approval_actions(change, token))
    else:
        if change.get("recordId"):
            record = f"Change Record {js_string(change.get('recordId'))}"
            lines.append(f'<p class="muted">{e(record)}</p>')
        lines.append(_verdict_actions(change, token))
    lines.append("</article>")
    return "\n".join(line for line in lines if line)


def _notice(notice: dict[str, Any] | None, token: str) -> str:
    if not notice:
        return ""
    tone = "refused" if notice.get("tone") == "refused" else "done"
    title = f"<strong>{e(notice['title'])}</strong> " if notice.get("title") else ""
    again = ""
    if notice.get("confirm"):
        again = _form(
            token,
            js_string(notice["confirm"]),
            '<button type="submit" name="decision" value="reverse-anyway">Reverse anyway</button>',
        )
    return f'<div class="notice notice--{tone}" role="status"><p>{title}{e(notice.get("text"))}</p>{again}</div>'


def render_page(blocks: list[dict[str, Any]], token: str, notice: dict[str, Any] | None = None, problem: str | None = None) -> str:
    parts = [
        "<header>",
        "<h1>Approvals</h1>",
        "<p>The Changes Claude Code asked for wait here for your decision. Every decision is checked again by the "
        "Guard on the scene as it is now.</p>",
        f'<p><a href="{PREFIX}/">Read the page again</a></p>',
        "</header>",
        _notice(notice, token),
        "<main>",
    ]
    if problem:
        parts.append(f'<div class="notice notice--refused" role="status"><p>{e(problem)}</p></div>')
    elif not blocks:
        parts.append('<p class="empty">No Change is waiting for you.</p>')
    for block in blocks:
        project = block["project"]
        scene = project.get("attachedScene") if isinstance(project.get("attachedScene"), dict) else None
        setting = SETTING_LABELS.get(str(project.get("setting")), js_string(project.get("setting")))
        attached = f"Attached Scene <strong>{e(scene.get('fileName'))}</strong>" if scene else "No Attached Scene"
        parts.append(f'<section class="project" id="project-{e(project.get("id"))}">')
        parts.append(f"<h2>{e(project.get('name'))}</h2>")
        parts.append(f'<p class="muted">{attached} · {e(setting)} Project</p>')
        if block["approval"]:
            parts.append(f'<h3>Waiting for approval · {len(block["approval"])}</h3>')
            parts.extend(_change(c, project, token) for c in block["approval"])
        if block["verdict"]:
            parts.append(f'<h3>Waiting for Keep or Reverse · {len(block["verdict"])}</h3>')
            parts.extend(_change(c, project, token) for c in block["verdict"])
        parts.append("</section>")
    parts.append("</main>")
    return _document("\n".join(part for part in parts if part))


STYLE: Final = """\
:root { color-scheme: light dark; font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
body { margin: 0 auto; max-width: 66rem; padding: 1.5rem; }
h1 { margin: 0 0 .25rem; font-size: 1.6rem; }
h2 { margin: 2rem 0 .1rem; font-size: 1.3rem; }
h3 { margin: 1.25rem 0 .5rem; font-size: 1.05rem; }
h4 { margin: 0 0 .25rem; font-size: 1rem; }
h5 { margin: .9rem 0 .35rem; font-size: .85rem; text-transform: uppercase; letter-spacing: .04em; opacity: .8; }
.muted { opacity: .75; }
.message { max-width: 40rem; margin: 4rem auto; }
.notice { border-left: 4px solid #2f7d4f; padding: .5rem .9rem; margin: 1rem 0; background: #8881; }
.notice--refused { border-left-color: #b3261e; }
.refused-text { color: #b3261e; }
.change { border: 1px solid #8885; border-radius: 6px; padding: 1rem 1.1rem; margin: .8rem 0; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; padding: .25rem .5rem; border-bottom: 1px solid #8883; vertical-align: top; }
.locked { font-weight: 600; }
.pictures { display: flex; gap: 1rem; flex-wrap: wrap; margin: .8rem 0; }
.picture { margin: 0; }
.picture img { display: block; max-width: 30rem; width: 100%; height: auto; border-radius: 4px; }
.picture__none { padding: 1rem; border: 1px dashed #8886; border-radius: 4px; max-width: 28rem; }
.script__lines { margin: 0; padding: .6rem .6rem .6rem 3rem; max-height: 24rem; overflow: auto; background: #8881; }
.script__lines code { white-space: pre; font: 13px/1.4 ui-monospace, Menlo, Consolas, monospace; }
.actions { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; margin: .5rem 0; }
.actions input[type=text] { font: inherit; padding: .3rem .4rem; min-width: 16rem; }
button { font: inherit; padding: .35rem .95rem; cursor: pointer; }
.empty { margin-top: 2rem; }
"""


# ---------------------------------------------------------------- the routes
@dataclass
class PageSession:
    form_token: str
    expires: float
    notice: dict[str, Any] | None = None


class ApprovalPage:
    """The page's one-time addresses and sessions (memory only) and its routes, for one Guard."""

    def __init__(self, ctx: ServerContext, kernel: GuardKernel) -> None:
        self.ctx = ctx
        self.kernel = kernel
        # The clock the addresses and sessions end by; tests move it.
        self.now: Callable[[], float] = time.monotonic
        self._addresses: dict[str, float] = {}
        self._sessions: dict[str, PageSession] = {}
        self._lock = threading.Lock()

    # ---- addresses and sessions
    def _prune(self) -> None:
        now = self.now()
        for digest in [d for d, ends in self._addresses.items() if ends <= now]:
            del self._addresses[digest]
        for digest in [d for d, s in self._sessions.items() if s.expires <= now]:
            del self._sessions[digest]

    def new_address(self, port: int) -> str:
        token = secrets.token_urlsafe(32)
        with self._lock:
            self._prune()
            self._addresses[_digest(token)] = self.now() + ADDRESS_S
            while len(self._addresses) > MAX_ADDRESSES:
                del self._addresses[next(iter(self._addresses))]
        return f"http://127.0.0.1:{port}{PREFIX}/enter?t={token}"

    def _use_address(self, token: str) -> str | None:
        """Forgets the address and starts a session: its cookie value, or None for an address that is not live."""
        if not token:
            return None
        with self._lock:
            self._prune()
            if self._addresses.pop(_digest(token), None) is None:
                return None
            cookie = secrets.token_urlsafe(32)
            self._sessions[_digest(cookie)] = PageSession(form_token=secrets.token_urlsafe(32), expires=self.now() + SESSION_S)
            while len(self._sessions) > MAX_SESSIONS:
                del self._sessions[next(iter(self._sessions))]
        return cookie

    def session_of(self, request: Request) -> PageSession | None:
        cookie = request.cookies.get(COOKIE)
        if not cookie:
            return None
        with self._lock:
            self._prune()
            return self._sessions.get(_digest(cookie))

    def _port(self, request: Request) -> int:
        if self.ctx.port is not None:
            return self.ctx.port
        server = request.scope.get("server") or (None, 0)
        return int(server[1] or 0)

    def own_origin(self, request: Request) -> bool:
        """The Origin is the Guard's own: `http://` and the Host the request was sent to, one of this workstation's
        loopback names on the Guard's port. A missing Origin, `null` or any other origin is not."""
        origin = request.headers.get("origin")
        host = (request.headers.get("host") or "").strip().lower()
        if not origin or not host:
            return False
        port = self._port(request)
        own = {f"127.0.0.1:{port}", f"localhost:{port}"}
        return host in own and origin.strip().lower() == f"http://{host}"

    # ---- answers
    def _refused(self, status: int, title: str, sentence: str) -> Response:
        return HTMLResponse(render_message(title, sentence), status_code=status)

    async def issue(self, request: Request) -> Response:
        """`POST /approval/address`: a one-time address, for the app secret only."""
        if not authorised(request, self.ctx):
            log.info("address 401")
            return unauthorised()
        url = self.new_address(self._port(request))
        log.info("address issued")
        return json_reply(200, {"url": url, "expiresInSeconds": ADDRESS_S})

    async def enter(self, request: Request) -> Response:
        cookie = self._use_address(request.query_params.get("t") or "")
        if cookie is None:
            log.info("enter refused")
            return self._refused(403, "This address cannot be used", ENTER_REFUSED)
        log.info("entered")
        response = RedirectResponse(f"{PREFIX}/", status_code=303)
        response.set_cookie(COOKIE, cookie, max_age=SESSION_S, path=PREFIX, httponly=True, samesite="strict")
        return response

    async def page(self, request: Request) -> Response:
        session = self.session_of(request)
        if session is None:
            return self._refused(403, "Open the approval page from approval-url", NO_SESSION)
        problem = None
        blocks: list[dict[str, Any]] = []
        try:
            blocks = await run_in_threadpool(read_waiting, self.kernel)
        except GuardError as error:
            problem = error.message
        except Exception as error:  # noqa: BLE001 - the page says it could not read; the log has the kind only
            log.warning("page could not read (%s)", type(error).__name__)
            problem = COULD_NOT_READ
        notice, session.notice = session.notice, None
        return HTMLResponse(render_page(blocks, session.form_token, notice, problem))

    async def _form_fields(self, request: Request) -> dict[str, str] | str:
        """The form's fields, each given at most once, or the sentence refusing it."""
        length = request.headers.get("content-length")
        if length is not None and (not length.isdigit() or int(length) > MAX_FORM_BYTES):
            return TOO_LARGE
        size = 0
        chunks = []
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_FORM_BYTES:
                return TOO_LARGE
            chunks.append(chunk)
        try:
            parsed = parse_qs(b"".join(chunks).decode("utf-8"), keep_blank_values=True, max_num_fields=8)
        except (UnicodeDecodeError, ValueError):
            return UNKNOWN_DECISION
        if any(len(values) != 1 for values in parsed.values()):
            return UNKNOWN_DECISION
        return {name: values[0] for name, values in parsed.items()}

    async def decide(self, request: Request) -> Response:
        """`POST /approval/decide`: one decision, from the page's own form only."""
        if not self.own_origin(request):
            log.info("decide refused origin")
            return self._refused(403, "Not decided", OTHER_ORIGIN)
        media_type = (request.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
        if media_type != "application/x-www-form-urlencoded":
            log.info("decide refused body")
            return self._refused(415, "Not decided", NOT_A_FORM)
        session = self.session_of(request)
        if session is None:
            log.info("decide refused session")
            return self._refused(403, "Not decided", NO_SESSION)
        fields = await self._form_fields(request)
        if isinstance(fields, str):
            log.info("decide refused form")
            return self._refused(413 if fields == TOO_LARGE else 400, "Not decided", fields)
        if not hmac.compare_digest(fields.get("token", "").encode("utf-8"), session.form_token.encode("utf-8")):
            log.info("decide refused token")
            return self._refused(403, "Not decided", WRONG_FORM)
        name = fields.get("decision", "")
        decision = DECISIONS.get(name)
        change_id = fields.get("change", "").strip()
        if decision is None or not change_id or len(change_id) > 64:
            log.info("decide refused decision")
            return self._refused(400, "Not decided", UNKNOWN_DECISION)
        note = " ".join(fields.get("note", "").split())[:MAX_NOTE]

        # The very path /rpc takes: the handler under the kernel's lock, the state written back, the outcome logged.
        status, text = await run_in_threadpool(rpc.dispatch, self.kernel, decision.method, args_of(decision, change_id, note))
        try:
            answer = loads(text)
        except StrictJsonError:
            answer = {"ok": False, "error": {"code": "invalid-state", "message": rpc.COULD_NOT_FINISH}}
        if answer.get("ok"):
            session.notice = {"tone": "done", "text": done_text(name, answer.get("value") or {})}
        else:
            error = answer.get("error") or {}
            session.notice = {"tone": "refused", "title": decision.refused_title + ".", "text": js_string(error.get("message") or rpc.COULD_NOT_FINISH)}
            if error.get("code") == "objects-differ" and name == "reverse":
                session.notice["confirm"] = change_id
        return RedirectResponse(f"{PREFIX}/", status_code=303)

    async def picture(self, request: Request) -> Response:
        if self.session_of(request) is None:
            return self._refused(403, "Open the approval page from approval-url", NO_SESSION)
        target = media_path(self.kernel.config.data_dir, request.path_params["path"])
        if target is None:
            return self._refused(404, "No such picture", NO_PICTURE)
        return FileResponse(target)

    async def stylesheet(self, request: Request) -> Response:
        return Response(STYLE, media_type="text/css")

    def app(self) -> Starlette:
        routes = [
            Route("/address", self.issue, methods=["POST"]),
            Route("/enter", self.enter, methods=["GET"]),
            Route("/", self.page, methods=["GET"]),
            Route("/decide", self.decide, methods=["POST"]),
            Route("/media/{path:path}", self.picture, methods=["GET"]),
            Route("/page.css", self.stylesheet, methods=["GET"]),
        ]
        return Starlette(routes=routes, middleware=[Middleware(PageHeaders)])


def mount(app: Starlette, ctx: ServerContext) -> None:
    """Joins `/approval/...` to the Guard's app (serve modes only; the test server has none)."""
    if ctx.mode == "test" or ctx.kernel is None:
        return
    page = ApprovalPage(ctx, ctx.kernel)
    app.state.approval_page = page
    app.router.routes.append(Mount(PREFIX, app=page.app(), name="approval"))


__all__ = ["COOKIE", "PAGE_HEADERS", "PREFIX", "ApprovalPage", "guard_media_path", "mount", "read_waiting", "render_page"]
