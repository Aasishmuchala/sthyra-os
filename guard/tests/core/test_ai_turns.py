"""The AI turns and the spend meter (core/ai_turns.py), and the model price table (core/model_prices.py).

The turns are opened and closed through the kernel, as `/rpc` calls them; what the Anthropic proxy does to a turn
(count a call, add what it cost) is done here through the same registry calls the proxy makes. The proxy itself, over
HTTP against a fake Anthropic, is tests/server/test_anthropic_proxy.py. No key here is real.
"""

from __future__ import annotations

import json
import threading
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from sthyra_guard import registry
from sthyra_guard.clock import FixedClock
from sthyra_guard.errors import UNDEFINED, GuardError
from sthyra_guard.keys import MemoryKeyStore, install_key_store
from sthyra_guard.kernel import GuardKernel
from sthyra_guard.core import ai_turns
from sthyra_guard.core.ai_turns import (
    CLAUDE_LINE,
    PROXY_URL_KEY,
    RUNTIME_KEY,
    TurnRegistry,
    check_call,
    most_cost,
    reserve_call,
    settle_late,
    turns_for,
)
from sthyra_guard.core.model_prices import (
    DEAREST,
    LONG_PROMPT_PRICES,
    LONG_PROMPT_TOKENS,
    PRICES,
    call_cost,
    merge_usage,
    price_for,
    read_usage,
    whole_cents,
)
from sthyra_guard.server.mcp import URL_KEY
from sthyra_guard.server.roles import registry_for
from sthyra_guard.world import load_guard

NOW = "2026-12-09T10:00:00.000Z"
MCP_BASE = "http://127.0.0.1:4999/mcp"
PROXY_BASE = "http://127.0.0.1:4999/anthropic"
# A made-up value, never a real key: the tests prove it is found in no answer and no file.
MADE_UP_KEY = "made-up-studio-key-for-the-turn-tests-7f31"
METHODS = ("ai.openTurn", "ai.closeTurn", "conversation.appendMessage", "conversation.sdkSession", "conversation.setSdkSession")


def call(k: GuardKernel, name: str, *args: Any) -> Any:
    return k.call(name, list(args))


def refused(k: GuardKernel, name: str, *args: Any) -> GuardError:
    with pytest.raises(GuardError) as caught:
        call(k, name, *args)
    return caught.value


class Clock:
    """A clock for the turns' ends, moved by hand."""

    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def served(world: GuardKernel) -> GuardKernel:
    """The world as the Guard that serves the conversation: MCP routes and the proxy at an address."""
    world.runtime[URL_KEY] = lambda: MCP_BASE
    world.runtime[PROXY_URL_KEY] = lambda: PROXY_BASE
    return world


def spend_of(k: GuardKernel, project_id: str) -> dict[str, Any]:
    return call(k, "projects.spend", project_id)


def claude_line(k: GuardKernel, project_id: str) -> int:
    return next((line["cents"] for line in spend_of(k, project_id)["lines"] if line["label"] == CLAUDE_LINE), 0)


def spend_entries(k: GuardKernel, project_id: str) -> list[dict[str, Any]]:
    return [e for e in k.store.read_history(project_id) if e["kind"] == "spend"]


def run_calls(k: GuardKernel, turn_id: str, *costs: str) -> None:
    """What the proxy does for each priced call of a turn: count it, then add what it cost."""
    turns = turns_for(k)
    turn = turns.get(turn_id)
    assert turn is not None
    for cost in costs:
        assert turns.add_call(turn)
        assert turns.add_cost(turn, Decimal(cost))


# ---------------------------------------------------------------- the contract
def test_the_five_app_internal_methods_have_their_handlers(served: GuardKernel, contract_dir: Path) -> None:
    assert sorted(registry.internal_methods(contract_dir)) == sorted(METHODS)
    for name in METHODS:
        found = registry.binding(name)
        assert found is not None and not found.stub and found.module == "sthyra_guard.core.ai_turns", name
    # Only the Electron main process calls them: describe never lists them.
    assert not set(METHODS) & set(registry.described("carrier", contract_dir))


# ---------------------------------------------------------------- ai.openTurn
def test_open_turn_answers_tokens_addresses_and_headroom(served: GuardKernel) -> None:
    opened = call(served, "ai.openTurn", "veranza")
    assert set(opened) == {"turnId", "roleTokens", "mcpUrl", "proxyBaseUrl", "proxyToken", "headroomCents"}
    turn_id = opened["turnId"]
    assert turn_id.startswith("turn-")
    assert opened["mcpUrl"] == MCP_BASE
    assert opened["proxyBaseUrl"] == f"{PROXY_BASE}/{turn_id}"
    assert opened["headroomCents"] == 10000 - 3840
    tokens = opened["roleTokens"]
    assert set(tokens) == {"coordinator", "material", "technical"}
    assert len({*tokens.values(), opened["proxyToken"]}) == 4
    for role, token in tokens.items():
        entry = registry_for(served).validate(token)
        assert entry is not None and (entry.role, entry.project_id, entry.session_id) == (role, "veranza", turn_id)
    # The proxy token admits a call on its own turn only.
    turns = turns_for(served)
    assert turns.admit(turn_id, opened["proxyToken"]) is not None
    assert turns.admit(turn_id, tokens["coordinator"]) is None
    other = call(served, "ai.openTurn", "veranza")
    assert turns.admit(other["turnId"], opened["proxyToken"]) is None


def test_open_turn_refuses_an_archived_or_unknown_project(served: GuardKernel) -> None:
    served.project("cedar")["archived"] = True
    error = refused(served, "ai.openTurn", "cedar")
    assert error.code == "project-archived"
    assert refused(served, "ai.openTurn", "nowhere").code == "not-found"
    assert len(turns_for(served)) == 0


def test_open_turn_needs_the_guard_that_serves_the_conversation(world: GuardKernel) -> None:
    error = refused(world, "ai.openTurn", "veranza")
    assert error.code == "invalid-state" and error.message == ai_turns.NOT_SERVED
    world.runtime[URL_KEY] = lambda: MCP_BASE
    assert refused(world, "ai.openTurn", "veranza").message == ai_turns.NOT_SERVED
    world.runtime[PROXY_URL_KEY] = lambda: None
    assert refused(world, "ai.openTurn", "veranza").message == ai_turns.NOT_SERVED


def test_open_turn_answers_no_headroom_at_the_cap(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "veranza", 3840)
    assert call(served, "ai.openTurn", "veranza")["headroomCents"] == 0
    call(served, "settings.setProjectCap", "veranza", 3000)
    assert call(served, "ai.openTurn", "veranza")["headroomCents"] == 0


def test_headroom_counts_what_other_open_turns_have_spent(served: GuardKernel) -> None:
    first = call(served, "ai.openTurn", "veranza")
    run_calls(served, first["turnId"], "120.25", "79.5")
    second = call(served, "ai.openTurn", "veranza")
    assert second["headroomCents"] == 10000 - 3840 - 200
    # Another Project's turns do not count.
    assert call(served, "ai.openTurn", "cedar")["headroomCents"] == 10000


# ---------------------------------------------------------------- ai.closeTurn and the spend meter
def test_close_turn_writes_one_spend_entry_and_the_spend_line(served: GuardKernel) -> None:
    before_line, before_entries = claude_line(served, "veranza"), len(spend_entries(served, "veranza"))
    opened = call(served, "ai.openTurn", "veranza")
    run_calls(served, opened["turnId"], "0.4", "11.35", "0.9")
    assert call(served, "ai.closeTurn", opened["turnId"]) == {"costCents": 13}
    entries = spend_entries(served, "veranza")
    assert len(entries) == before_entries + 1
    entry = entries[-1]
    assert entry["summary"] == "Conversation: 3 calls"
    assert entry["costCents"] == 13 and entry["person"] == "Meera" and entry["role"] == "coordinator"
    assert claude_line(served, "veranza") == before_line + 13
    spend = spend_of(served, "veranza")
    assert spend["spendCents"] == 3840 + 13 == sum(line["cents"] for line in spend["lines"])
    assert call(served, "projects.get", "veranza")["spendCents"] == 3853
    key = next(k for k in call(served, "settings.get")["keys"] if k["id"] == "key-anthropic")
    assert key["lastUsedAt"] == NOW


def test_one_call_is_one_call_and_a_new_line_is_made_where_there_is_none(served: GuardKernel) -> None:
    opened = call(served, "ai.openTurn", "cedar")
    run_calls(served, opened["turnId"], "2.01")
    assert call(served, "ai.closeTurn", opened["turnId"]) == {"costCents": 3}
    assert spend_entries(served, "cedar")[-1]["summary"] == "Conversation: 1 call"
    assert spend_of(served, "cedar")["lines"] == [{"label": CLAUDE_LINE, "cents": 3}]


def test_close_turn_ends_the_proxy_token_and_the_role_tokens(served: GuardKernel) -> None:
    opened = call(served, "ai.openTurn", "veranza")
    call(served, "ai.closeTurn", opened["turnId"])
    assert turns_for(served).admit(opened["turnId"], opened["proxyToken"]) is None
    for token in opened["roleTokens"].values():
        assert registry_for(served).validate(token) is None


def test_a_turn_with_no_call_writes_nothing(served: GuardKernel) -> None:
    before = len(served.store.read_history("veranza"))
    opened = call(served, "ai.openTurn", "veranza")
    assert call(served, "ai.closeTurn", opened["turnId"]) == {"costCents": 0}
    assert len(served.store.read_history("veranza")) == before
    assert spend_of(served, "veranza")["spendCents"] == 3840


def test_closing_twice_answers_the_same_and_writes_once(served: GuardKernel) -> None:
    opened = call(served, "ai.openTurn", "veranza")
    run_calls(served, opened["turnId"], "5")
    first = call(served, "ai.closeTurn", opened["turnId"])
    count = len(spend_entries(served, "veranza"))
    assert call(served, "ai.closeTurn", opened["turnId"]) == first == {"costCents": 5}
    assert len(spend_entries(served, "veranza")) == count
    assert spend_of(served, "veranza")["spendCents"] == 3845


def test_close_turn_of_a_turn_that_never_was(served: GuardKernel) -> None:
    for turn_id in ("turn-0000000000000000", None, 7):
        assert refused(served, "ai.closeTurn", turn_id).code == "not-found"


def test_a_cost_after_the_turn_was_written_is_written_by_itself(served: GuardKernel) -> None:
    opened = call(served, "ai.openTurn", "veranza")
    turn = turns_for(served).get(opened["turnId"])
    assert turn is not None
    run_calls(served, opened["turnId"], "1")
    call(served, "ai.closeTurn", opened["turnId"])
    assert turns_for(served).add_cost(turn, Decimal("4.2")) is False
    assert turns_for(served).add_call(turn) is False
    settle_late(served, "veranza", Decimal("4.2"))
    entry = spend_entries(served, "veranza")[-1]
    assert entry["summary"] == "Conversation: a call that finished after its turn closed" and entry["costCents"] == 5
    assert spend_of(served, "veranza")["spendCents"] == 3840 + 1 + 5
    settle_late(served, "veranza", Decimal(0))
    assert spend_entries(served, "veranza")[-1] == entry


# ---------------------------------------------------------------- whether a call may go out
def test_check_call_refuses_at_the_cap_and_on_an_archived_project(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "cedar", 100)
    opened = call(served, "ai.openTurn", "cedar")
    turn = turns_for(served).get(opened["turnId"])
    assert turn is not None
    assert check_call(served, turn) is None
    run_calls(served, opened["turnId"], "98.9")
    assert check_call(served, turn) is None  # 99 cents of 100: one more call may still go out
    run_calls(served, opened["turnId"], "0.2")  # 99.1 counts as 100 cents, so any call would pass the cap
    code, reason = check_call(served, turn)  # type: ignore[misc]
    assert code == "cap-exceeded"
    assert reason == (
        "Cedar Row has spent $1.00 of its $1.00 monthly cap, so the conversation stops here. "
        "Raise the cap in Settings to go on."
    )
    call(served, "settings.setProjectCap", "cedar", 500)
    assert check_call(served, turn) is None
    served.project("cedar")["archived"] = True
    assert check_call(served, turn) == ("project-archived", "Cedar Row is archived. Bring it back before asking for work in it.")


def test_check_call_counts_spend_written_since_the_turn_opened(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "veranza", 3900)
    opened = call(served, "ai.openTurn", "veranza")
    turn = turns_for(served).get(opened["turnId"])
    assert turn is not None and opened["headroomCents"] == 60
    assert check_call(served, turn) is None
    # Something else is spent meanwhile (here, another turn written): the next call is checked on what is spent now.
    other = call(served, "ai.openTurn", "veranza")
    run_calls(served, other["turnId"], "60")
    call(served, "ai.closeTurn", other["turnId"])
    assert check_call(served, turn)[0] == "cap-exceeded"  # type: ignore[index]


# ---------------------------------------------------------------- reservations: calls in flight hold their most
def test_a_reservation_is_held_until_its_call_ends_and_refuses_what_would_pass_the_cap(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "cedar", 100)
    opened = call(served, "ai.openTurn", "cedar")
    turns = turns_for(served)
    turn = turns.get(opened["turnId"])
    assert turn is not None
    first, refusal = reserve_call(served, turn, Decimal("60.5"))
    assert first is not None and refusal is None
    assert turns.open_cents("cedar") == 61 and turns.holds("cedar") == 1
    assert call(served, "ai.openTurn", "cedar")["headroomCents"] == 39
    # 61 held and 40 more would pass 100: refused, and nothing is held for it.
    second, refusal = reserve_call(served, turn, Decimal(40))
    assert second is None and refusal == (
        "cap-exceeded",
        "Cedar Row has spent $0.00 of its $1.00 monthly cap, and this call could take it past the cap, so the "
        "conversation stops here. Raise the cap in Settings to go on.",
    )
    assert turns.holds("cedar") == 1
    third, _ = reserve_call(served, turn, Decimal("39.5"))  # 100 cents together: at the cap, not past it
    assert third is not None and turns.open_cents("cedar") == 100
    # At the cap, even a call that costs nothing is refused, as before.
    assert check_call(served, turn) is not None
    turns.release(third)
    assert check_call(served, turn) is None
    # As the first call is priced, its cost moves out of its reservation into the turn: the count stays the same.
    assert turns.add_call(turn) and turns.add_cost(turn, Decimal(20), first)
    assert turn.cost == 20 and first.unspent() == Decimal("40.5") and turns.open_cents("cedar") == 61
    # A call can cost more than was reserved for it (the reservation is a bound, not a limit): the count follows.
    assert turns.add_cost(turn, Decimal(50), first) and turns.open_cents("cedar") == 70
    turns.release(first)
    assert turns.holds("cedar") == 0 and turns.open_cents("cedar") == 70
    assert call(served, "ai.closeTurn", opened["turnId"]) == {"costCents": 70}


def test_what_a_call_spends_after_its_turn_is_written_stays_held_until_it_is_written(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "cedar", 100)
    opened = call(served, "ai.openTurn", "cedar")
    turns = turns_for(served)
    turn = turns.get(opened["turnId"])
    assert turn is not None
    hold, _ = reserve_call(served, turn, Decimal(50))
    assert hold is not None
    turns.add_call(turn)
    turns.add_cost(turn, Decimal(10), hold)
    assert call(served, "ai.closeTurn", opened["turnId"]) == {"costCents": 10}
    # The turn is written; the call runs on: what it may still spend (40) is held against the cap.
    assert turns.open_cents("cedar") == 40 and spend_of(served, "cedar")["spendCents"] == 10
    assert turns.add_cost(turn, Decimal("15.5"), hold) is False
    assert hold.late == Decimal("15.5") and turns.open_cents("cedar") == 40
    turns.release(hold)  # ended: what is left goes, what it spent late stays until written
    assert turns.holds("cedar") == 1 and turns.open_cents("cedar") == 16
    later = call(served, "ai.openTurn", "cedar")
    assert later["headroomCents"] == 100 - 10 - 16
    settle_late(served, "cedar", hold.late)
    turns.drop(hold)
    assert turns.holds("cedar") == 0 and turns.open_cents("cedar") == 0
    assert spend_of(served, "cedar")["spendCents"] == 26


def test_calls_checked_at_the_same_moment_are_counted_one_after_the_other(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "cedar", 95)
    opened = call(served, "ai.openTurn", "cedar")
    turn = turns_for(served).get(opened["turnId"])
    assert turn is not None
    start = threading.Barrier(32)
    held: list[Any] = []

    def one() -> None:
        start.wait()
        hold, _ = reserve_call(served, turn, Decimal(10))
        if hold is not None:
            held.append(hold)

    threads = [threading.Thread(target=one) for _ in range(32)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(10)
    assert len(held) == 9 and turns_for(served).open_cents("cedar") == 90


def test_reservations_are_kept_in_memory_only(served: GuardKernel) -> None:
    call(served, "settings.setProjectCap", "cedar", 100)
    opened = call(served, "ai.openTurn", "cedar")
    turn = turns_for(served).get(opened["turnId"])
    assert turn is not None
    assert reserve_call(served, turn, Decimal(90))[0] is not None
    served.persist()
    again = load_guard(served.config, clock=FixedClock.at(NOW), options={"now": NOW})
    again.runtime[URL_KEY] = lambda: MCP_BASE
    again.runtime[PROXY_URL_KEY] = lambda: PROXY_BASE
    # A Guard that starts again holds nothing for the calls of the one that stopped.
    assert turns_for(again).holds("cedar") == 0
    assert call(again, "ai.openTurn", "cedar")["headroomCents"] == 100


# ---------------------------------------------------------------- the most a call can cost
def body_of(**fields: Any) -> tuple[dict[str, Any], int]:
    sent = {"model": "claude-sonnet-5-5", "max_tokens": 1000, "messages": [{"role": "user", "content": "Make the counter oak."}], **fields}
    return sent, len(json.dumps(sent).encode())


def test_the_most_a_call_can_cost_is_its_prompt_bound_and_max_tokens_at_the_dearest_prices() -> None:
    sent, size = body_of()
    sonnet = PRICES["claude-sonnet-5-5"]
    # Its input at the dearest kind of input (the 1-hour cache write), its output at the output price.
    assert sonnet.cache_write_1h == max(sonnet.input, sonnet.cache_write_5m, sonnet.cache_write_1h, sonnet.cache_read)
    expected = ((size + ai_turns.PROMPT_FRAME_TOKENS) * sonnet.cache_write_1h + 1000 * sonnet.output) / Decimal(1_000_000)
    assert most_cost(sent, size) == expected
    # At least the price of any usage within its bounds, however the prompt is cached.
    tokens_in = size + ai_turns.PROMPT_FRAME_TOKENS
    for usage in ({"input": tokens_in}, {"cache_write": tokens_in}, {"cache_write_1h": tokens_in}, {"cache_read": tokens_in}):
        assert call_cost({**usage, "output": 1000}, "claude-sonnet-5-5") <= most_cost(sent, size)


def test_the_most_counts_the_long_prompt_price_and_an_unknown_model_at_the_dearest() -> None:
    sent, size = body_of(model="claude-haiku-5-5")
    long = LONG_PROMPT_PRICES["claude-haiku-5-5"]
    assert most_cost(sent, size) == ((size + ai_turns.PROMPT_FRAME_TOKENS) * long.cache_write_1h + 1000 * long.output) / Decimal(1_000_000)
    for model in ("claude-future-9", None, 7):
        sent, size = body_of(model=model)
        expected = ((size + ai_turns.PROMPT_FRAME_TOKENS) * DEAREST.cache_write_1h + 1000 * DEAREST.output) / Decimal(1_000_000)
        assert DEAREST.cache_write_1h >= DEAREST.input and most_cost(sent, size) == expected


def test_the_most_without_a_usable_max_tokens_and_with_a_larger_thinking_budget() -> None:
    sonnet = PRICES["claude-sonnet-5-5"]
    for max_tokens in (None, 0, -5, True, "64000", 2.5):
        sent, size = body_of(max_tokens=max_tokens)
        expected = ((size + ai_turns.PROMPT_FRAME_TOKENS) * sonnet.cache_write_1h + ai_turns.OUTPUT_TOKENS_MOST * sonnet.output) / Decimal(1_000_000)
        assert most_cost(sent, size) == expected, max_tokens
    sent, size = body_of(thinking={"type": "enabled", "budget_tokens": 30_000})
    assert most_cost(sent, size) == ((size + ai_turns.PROMPT_FRAME_TOKENS) * sonnet.cache_write_1h + 30_000 * sonnet.output) / Decimal(1_000_000)


def test_a_picture_counts_its_most_tokens_in_place_of_its_data() -> None:
    sonnet = PRICES["claude-sonnet-5-5"]
    data = "A" * 400_000
    picture = {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": data}}
    messages = [
        {"role": "user", "content": [{"type": "text", "text": "Look."}, picture]},
        {"role": "assistant", "content": [{"type": "tool_use", "id": "t1", "name": "mcp__guard-coordinator__guard_submit", "input": {"action": "viewport.grab"}}]},
        {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "content": [{"type": "text", "text": "{}"}, picture]}]},
    ]
    sent, size = body_of(messages=messages)
    tokens_in = size - 2 * len(data) + ai_turns.PROMPT_FRAME_TOKENS + 2 * ai_turns.PICTURE_TOKENS_MOST
    assert most_cost(sent, size) == (tokens_in * sonnet.cache_write_1h + 1000 * sonnet.output) / Decimal(1_000_000)
    # Something shaped like a picture outside a message's blocks (a tool's input) is text the model reads.
    shaped = [{"role": "assistant", "content": [{"type": "tool_use", "id": "t2", "name": "x", "input": picture}]}]
    sent, size = body_of(messages=shaped)
    assert most_cost(sent, size) == ((size + ai_turns.PROMPT_FRAME_TOKENS) * sonnet.cache_write_1h + 1000 * sonnet.output) / Decimal(1_000_000)


def test_a_block_whose_content_is_not_in_the_body_counts_the_largest_prompt() -> None:
    sonnet = PRICES["claude-sonnet-5-5"]
    plain, size = body_of()
    base = most_cost(plain, size)
    outside = ai_turns.PROMPT_TOKENS_MOST * sonnet.cache_write_1h / Decimal(1_000_000)
    blocks = [
        {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": "JVBERi0x"}},
        {"type": "document", "source": {"type": "url", "url": "https://example.invalid/a.pdf"}},
        {"type": "document", "source": {"type": "file", "file_id": "file_1"}},
    ]
    for block in blocks:
        sent, size = body_of(messages=[{"role": "user", "content": [block]}])
        assert most_cost(sent, size) > outside
    # Plain text in a document is in the body, and is counted by its bytes.
    text = {"type": "document", "source": {"type": "text", "media_type": "text/plain", "data": "Oak."}}
    sent, size = body_of(messages=[{"role": "user", "content": [text]}])
    assert base < most_cost(sent, size) < outside


# ---------------------------------------------------------------- turns that are never closed
def test_a_turn_ends_by_itself_and_is_written_at_the_next_open(served: GuardKernel) -> None:
    clock = Clock()
    turns = TurnRegistry(clock, idle_s=60, lifetime_s=600)
    served.runtime[RUNTIME_KEY] = turns
    opened = call(served, "ai.openTurn", "veranza")
    run_calls(served, opened["turnId"], "7.5")
    clock.now += 59
    assert turns.admit(opened["turnId"], opened["proxyToken"]) is not None
    clock.now += 61
    assert turns.admit(opened["turnId"], opened["proxyToken"]) is None
    assert [t.id for t in turns.due()] == [opened["turnId"]]
    # Its spend still counts against the cap until it is written.
    assert turns.open_cents("veranza") == 8
    before = len(spend_entries(served, "veranza"))
    call(served, "ai.openTurn", "veranza")
    assert len(spend_entries(served, "veranza")) == before + 1
    assert spend_of(served, "veranza")["spendCents"] == 3848
    for token in opened["roleTokens"].values():
        assert registry_for(served).validate(token) is None
    # Closing it afterwards answers what was written, and writes nothing more.
    assert call(served, "ai.closeTurn", opened["turnId"]) == {"costCents": 8}
    assert len(spend_entries(served, "veranza")) == before + 1


def test_a_turn_in_use_ends_at_its_lifetime(served: GuardKernel) -> None:
    clock = Clock()
    turns = TurnRegistry(clock, idle_s=60, lifetime_s=300)
    served.runtime[RUNTIME_KEY] = turns
    opened = call(served, "ai.openTurn", "veranza")
    turn = turns.get(opened["turnId"])
    assert turn is not None
    turns.begin(turn)
    clock.now += 200  # a long call: not idle while it runs
    assert turns.admit(opened["turnId"], opened["proxyToken"]) is not None
    clock.now += 101
    assert turns.admit(opened["turnId"], opened["proxyToken"]) is None
    turns.end(turn)
    call(served, "conversation.sdkSession", "veranza")  # any app-internal call writes the turns that ended
    assert turns.get(opened["turnId"]) is None


# ---------------------------------------------------------------- the conversation's app-internal methods
def test_append_message_writes_into_the_conversation(served: GuardKernel) -> None:
    message = call(served, "conversation.appendMessage", "veranza", {"kind": "role", "role": "material"}, [{"type": "text", "text": "Oak is on the counter."}])
    assert message["projectId"] == "veranza" and message["at"] == NOW and message["id"].startswith("msg-")
    assert message["author"] == {"kind": "role", "role": "material"}
    messages = call(served, "conversation.get", "veranza")["messages"]
    assert messages[-1] == message
    guard = call(served, "conversation.appendMessage", "veranza", {"kind": "guard"}, [{"type": "notice", "tone": "info", "text": "Stopped."}])
    assert guard["author"] == {"kind": "guard"}


def test_a_person_message_is_this_seats_person(served: GuardKernel) -> None:
    message = call(
        served,
        "conversation.appendMessage",
        "veranza",
        {"kind": "person", "person": {"seatId": "seat-09", "name": "Someone else"}},
        [{"type": "text", "text": "Make the counter oak."}],
    )
    assert message["author"] == {"kind": "person", "person": {"seatId": "seat-01", "name": "Meera"}}


@pytest.mark.parametrize(
    "author, blocks",
    [
        (None, [{"type": "text", "text": "x"}]),
        ({"kind": "someone"}, [{"type": "text", "text": "x"}]),
        ({"kind": "role", "role": "nobody"}, [{"type": "text", "text": "x"}]),
        ({"kind": "guard"}, []),
        ({"kind": "guard"}, "text"),
        ({"kind": "guard"}, [{"type": "shell"}]),
        ({"kind": "guard"}, ["text"]),
    ],
)
def test_append_message_refuses_what_it_cannot_read(served: GuardKernel, author: Any, blocks: Any) -> None:
    count = len(served.state["messages"])
    error = refused(served, "conversation.appendMessage", "veranza", author, blocks)
    assert error.code == "invalid-input" and error.message == "The Guard could not read this message."
    assert len(served.state["messages"]) == count


def test_append_message_to_a_project_that_does_not_exist(served: GuardKernel) -> None:
    assert refused(served, "conversation.appendMessage", "nowhere", {"kind": "guard"}, [{"type": "text", "text": "x"}]).code == "not-found"


def test_the_sdk_session_is_kept_cleared_and_survives_a_restart(served: GuardKernel) -> None:
    assert call(served, "conversation.sdkSession", "veranza") is None
    assert call(served, "conversation.setSdkSession", "veranza", "5f0e2c1a-7d1b-4e8a-9c3d-2b6a8f4e1d90") is UNDEFINED
    assert call(served, "conversation.sdkSession", "veranza") == "5f0e2c1a-7d1b-4e8a-9c3d-2b6a8f4e1d90"
    assert call(served, "conversation.sdkSession", "alder") is None
    call(served, "conversation.setSdkSession", "alder", "a-session")
    call(served, "conversation.setSdkSession", "alder", None)
    assert call(served, "conversation.sdkSession", "alder") is None
    served.persist()
    again = load_guard(served.config, clock=FixedClock.at(NOW), options={"now": NOW})
    assert call(again, "conversation.sdkSession", "veranza") == "5f0e2c1a-7d1b-4e8a-9c3d-2b6a8f4e1d90"
    assert call(again, "conversation.sdkSession", "alder") is None


@pytest.mark.parametrize("given", ["", " x", "a/b", "x" * 201, 12, True, {"id": "x"}])
def test_set_sdk_session_refuses_what_is_no_session(served: GuardKernel, given: Any) -> None:
    error = refused(served, "conversation.setSdkSession", "veranza", given)
    assert error.code == "invalid-input"
    assert call(served, "conversation.sdkSession", "veranza") is None


def test_sdk_session_of_a_project_that_does_not_exist(served: GuardKernel) -> None:
    assert refused(served, "conversation.sdkSession", "nowhere").code == "not-found"
    assert refused(served, "conversation.setSdkSession", "nowhere", "x").code == "not-found"


# ---------------------------------------------------------------- no key and no token in an answer or a file
def test_no_key_or_token_reaches_an_answer_or_a_file(served: GuardKernel) -> None:
    store = MemoryKeyStore()
    store.store("key-anthropic", MADE_UP_KEY)
    install_key_store(served, store)
    opened = call(served, "ai.openTurn", "veranza")
    run_calls(served, opened["turnId"], "3")
    closed = call(served, "ai.closeTurn", opened["turnId"])
    call(served, "conversation.appendMessage", "veranza", {"kind": "guard"}, [{"type": "text", "text": "Done."}])
    served.persist()
    assert MADE_UP_KEY not in repr(opened) and MADE_UP_KEY not in repr(closed)
    secrets = [MADE_UP_KEY, opened["proxyToken"], *opened["roleTokens"].values()]
    for path in served.config.data_dir.rglob("*"):
        if path.is_file():
            data = path.read_bytes()
            for secret in secrets:
                assert secret.encode() not in data, path


# ---------------------------------------------------------------- the price table
def test_prices_are_found_by_id_alias_and_dated_id() -> None:
    assert price_for("claude-opus-5-5") == (PRICES["claude-opus-5-5"], True)
    assert price_for("opus") == (PRICES["claude-opus-5-5"], True)
    assert price_for("sonnet") == (PRICES["claude-sonnet-5-5"], True)
    assert price_for("fable") == (PRICES["claude-fable-5-2"], True)
    assert price_for("haiku") == (PRICES["claude-haiku-5-5"], True)
    assert price_for("claude-sonnet-5-5-20261001") == (PRICES["claude-sonnet-5-5"], True)
    assert price_for(" Claude-Opus-5-5 ") == (PRICES["claude-opus-5-5"], True)


@pytest.mark.parametrize("model", [None, "", "claude-future-9", 5, "gpt"])
def test_an_unknown_model_is_priced_at_the_dearest(model: Any) -> None:
    assert price_for(model) == (DEAREST, False)


def test_the_dearest_price_is_at_least_every_price() -> None:
    for price in PRICES.values():
        assert DEAREST.input >= price.input and DEAREST.output >= price.output
        assert DEAREST.cache_write_5m >= price.cache_write_5m and DEAREST.cache_write_1h >= price.cache_write_1h
        assert DEAREST.cache_read >= price.cache_read


def test_a_call_is_priced_from_each_kind_of_token() -> None:
    # Claude Opus 5.5: $4 input, $5 and $8 cache writes, $0.20 cache read, $20 output, per million tokens.
    assert call_cost({"input": 1_000_000}, "claude-opus-5-5") == Decimal(400)
    assert call_cost({"output": 1000}, "claude-opus-5-5") == Decimal(2)
    assert call_cost({"cache_read": 1_000_000}, "claude-opus-5-5") == Decimal(20)
    assert call_cost({"cache_write": 1_000_000}, "claude-opus-5-5") == Decimal(500)
    assert call_cost({"cache_write": 1_000_000, "cache_write_1h": 400_000}, "claude-opus-5-5") == Decimal(300 + 320)
    assert call_cost({"cache_write_5m": 600_000, "cache_write_1h": 400_000}, "claude-opus-5-5") == Decimal(300 + 320)
    usage = {"input": 1200, "cache_write": 3000, "cache_read": 50_000, "output": 850}
    assert call_cost(usage, "claude-opus-5-5") == Decimal("4.68")
    assert call_cost({"input": 2000, "output": 500}, "claude-sonnet-5-5") == Decimal("0.9")
    assert call_cost({"web_search": 3}, "claude-sonnet-5-5") == Decimal(3)
    assert call_cost({}, "claude-sonnet-5-5") == Decimal(0)


def test_a_long_prompt_on_the_small_model_costs_more() -> None:
    short = {"input": LONG_PROMPT_TOKENS, "output": 1000}
    long = {"input": 40_000, "cache_read": 60_001, "output": 1000}
    assert call_cost(short, "claude-haiku-5-5") == Decimal(LONG_PROMPT_TOKENS) * Decimal(10) / Decimal(1_000_000) + Decimal("0.05")
    assert call_cost(long, "claude-haiku-5-5") == (Decimal(40_000) * 50 + Decimal(60_001) * 5 + Decimal(1000) * 250) / Decimal(1_000_000)


def test_usage_is_read_only_from_counts() -> None:
    usage = {
        "input_tokens": 10,
        "output_tokens": True,
        "cache_creation_input_tokens": -4,
        "cache_read_input_tokens": 2.5,
        "cache_creation": {"ephemeral_5m_input_tokens": 3, "ephemeral_1h_input_tokens": "7"},
        "server_tool_use": {"web_search_requests": 2},
    }
    assert read_usage(usage) == {"input": 10, "cache_write_5m": 3, "web_search": 2}
    assert read_usage(None) == {} and read_usage([1]) == {}


def test_usage_of_a_stream_keeps_the_running_totals() -> None:
    seen: dict[str, int] = {}
    merge_usage(seen, {"input_tokens": 1200, "cache_read_input_tokens": 50_000, "output_tokens": 1})
    merge_usage(seen, {"output_tokens": 850})
    merge_usage(seen, {"output_tokens": 600, "input_tokens": 1200})
    assert seen == {"input": 1200, "cache_read": 50_000, "output": 850}


def test_whole_cents_round_up() -> None:
    assert whole_cents(Decimal(0)) == 0
    assert whole_cents(Decimal("0.0001")) == 1
    assert whole_cents(Decimal("5")) == 5
    assert whole_cents(Decimal("5.58")) == 6
    assert whole_cents(Decimal("-1")) == 0
