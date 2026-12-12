"""The Guard's model price table (C8): what one call to Anthropic costs, from the usage its answer reports.

Prices are US cents per million tokens, per model, with Anthropic's own split of a prompt: tokens read fresh, tokens
written to the prompt cache (5 minutes or 1 hour), tokens read back from it, and tokens written by the model. The
conversation's SDK caches its prompts heavily, so a table of input and output prices alone would count too little.

A model is found by its id (`claude-opus-5-5`, a dated id without its date) or by the Role model alias Settings uses
(`fable`, `opus`, `sonnet`, and `haiku`, the SDK's small model). A model the table does not know is priced at the
dearest price of each kind in the table, so a new model can never make the cap count too little.

Money: a call's cost is an exact `Decimal` of cents; a turn's cost is rounded up to the whole cent when it is written
(`whole_cents`), as every other amount the Guard keeps is integer cents.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Final, Mapping

MILLION: Final = Decimal(1_000_000)


@dataclass(frozen=True)
class ModelPrice:
    """One model's prices, in US cents per million tokens."""

    model: str
    input: Decimal
    output: Decimal
    cache_write_5m: Decimal
    cache_write_1h: Decimal
    cache_read: Decimal


def _price(model: str, input: str, cache_write_5m: str, cache_write_1h: str, cache_read: str, output: str) -> ModelPrice:
    return ModelPrice(model, Decimal(input), Decimal(output), Decimal(cache_write_5m), Decimal(cache_write_1h), Decimal(cache_read))


# [key] C8: confirm before the first paid use: Anthropic's published prices as read on 12 Dec 2026 (platform.claude.com/docs/en/about-claude/pricing), US cents per million tokens.
# Columns: base input, 5-minute cache write, 1-hour cache write, cache read, output.
PRICES: Final[dict[str, ModelPrice]] = {
    p.model: p
    for p in (
        _price("claude-fable-5-2", "800", "1000", "1600", "20", "4000"),
        _price("claude-fable-5-1", "1000", "1250", "2000", "25", "5000"),
        _price("claude-fable-5", "1000", "1250", "2000", "100", "5000"),
        _price("claude-opus-5-5", "400", "500", "800", "20", "2000"),
        _price("claude-opus-5", "500", "625", "1000", "50", "2500"),
        _price("claude-sonnet-5-5", "200", "250", "400", "10", "1000"),
        _price("claude-sonnet-5", "200", "250", "400", "20", "1000"),
        _price("claude-haiku-5-5", "10", "12.5", "20", "1", "50"),
    )
}

# Claude Haiku 5.5 costs more for a prompt over 100,000 tokens (fresh, cache-written and cache-read tokens together).
LONG_PROMPT_TOKENS: Final = 100_000
LONG_PROMPT_PRICES: Final[dict[str, ModelPrice]] = {
    "claude-haiku-5-5": _price("claude-haiku-5-5", "50", "62.5", "100", "5", "250"),
}

# The Role model aliases of Settings, and the SDK's small model, as the published table names them today.
ALIASES: Final[dict[str, str]] = {
    "fable": "claude-fable-5-2",
    "opus": "claude-opus-5-5",
    "sonnet": "claude-sonnet-5-5",
    "haiku": "claude-haiku-5-5",
}

# A web search the model runs on Anthropic's side: $10 for 1,000 searches. The Anthropic proxy refuses every call that
# asks for a server tool, so no answer should report one; if one ever does, it is counted rather than left out.
WEB_SEARCH_CENTS: Final = Decimal(1)

_DATED = re.compile(r"-\d{8}$")


def _dearest(prices: Mapping[str, ModelPrice]) -> ModelPrice:
    every = list(prices.values()) + list(LONG_PROMPT_PRICES.values())
    return ModelPrice(
        "unknown",
        max(p.input for p in every),
        max(p.output for p in every),
        max(p.cache_write_5m for p in every),
        max(p.cache_write_1h for p in every),
        max(p.cache_read for p in every),
    )


DEAREST: Final = _dearest(PRICES)


def price_for(model: object) -> tuple[ModelPrice, bool]:
    """The prices of a model, and whether the table knows it. An unknown model is priced at `DEAREST`."""
    if isinstance(model, str) and model:
        name = model.strip().lower()
        for candidate in (name, _DATED.sub("", name)):
            if candidate in PRICES:
                return PRICES[candidate], True
            if candidate in ALIASES:
                return PRICES[ALIASES[candidate]], True
    return DEAREST, False


# ---------------------------------------------------------------- usage
# A call's usage, flattened: what each field of Anthropic's `usage` object counts.
USAGE_FIELDS: Final = ("input", "output", "cache_write", "cache_write_5m", "cache_write_1h", "cache_read", "web_search")


def _count(value: Any) -> int | None:
    """A token or request count: a whole number of at least 0. Anything else is not read."""
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        return None
    return value


def read_usage(usage: Any) -> dict[str, int]:
    """Anthropic's `usage` object (a JSON answer, `message_start` or `message_delta`) as flat counts. Fields that are
    missing or not counts are left out."""
    if not isinstance(usage, dict):
        return {}
    found: dict[str, int | None] = {
        "input": _count(usage.get("input_tokens")),
        "output": _count(usage.get("output_tokens")),
        "cache_write": _count(usage.get("cache_creation_input_tokens")),
        "cache_read": _count(usage.get("cache_read_input_tokens")),
    }
    split = usage.get("cache_creation")
    if isinstance(split, dict):
        found["cache_write_5m"] = _count(split.get("ephemeral_5m_input_tokens"))
        found["cache_write_1h"] = _count(split.get("ephemeral_1h_input_tokens"))
    server = usage.get("server_tool_use")
    if isinstance(server, dict):
        found["web_search"] = _count(server.get("web_search_requests"))
    return {name: value for name, value in found.items() if value is not None}


def merge_usage(seen: dict[str, int], usage: Any) -> dict[str, int]:
    """Adds what one more event reports. Anthropic's counts are running totals, so the larger of each is kept."""
    for name, value in read_usage(usage).items():
        if value > seen.get(name, 0):
            seen[name] = value
    return seen


def call_cost(usage: Mapping[str, int], model: object) -> Decimal:
    """What a call cost, in cents (exact), from its flat usage and the model that answered."""
    price, _ = price_for(model)
    fresh = usage.get("input", 0)
    read = usage.get("cache_read", 0)
    write_1h = usage.get("cache_write_1h", 0)
    write_total = max(usage.get("cache_write", 0), usage.get("cache_write_5m", 0) + write_1h)
    write_1h = min(write_1h, write_total)
    write_5m = write_total - write_1h
    long = LONG_PROMPT_PRICES.get(price.model)
    if long is not None and fresh + read + write_total > LONG_PROMPT_TOKENS:
        price = long
    tokens = (
        fresh * price.input
        + write_5m * price.cache_write_5m
        + write_1h * price.cache_write_1h
        + read * price.cache_read
        + usage.get("output", 0) * price.output
    )
    return tokens / MILLION + usage.get("web_search", 0) * WEB_SEARCH_CENTS


def whole_cents(cents: Decimal) -> int:
    """An exact amount of cents, rounded up to the whole cent: the cap never counts less than was spent."""
    return int(math.ceil(cents)) if cents > 0 else 0


__all__ = [
    "ALIASES",
    "DEAREST",
    "LONG_PROMPT_PRICES",
    "LONG_PROMPT_TOKENS",
    "PRICES",
    "USAGE_FIELDS",
    "WEB_SEARCH_CENTS",
    "ModelPrice",
    "call_cost",
    "merge_usage",
    "price_for",
    "read_usage",
    "whole_cents",
]
