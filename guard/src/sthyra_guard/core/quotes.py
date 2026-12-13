"""Quotes for the areas (`k.quote`), and the price of a picture the AI asks for.

`k.quote` is the kernel's `quote` of sample/core/submit.ts: a paid step an area makes (a Finish, a film) goes through
the very submit path as `picture.generate`, so the NDA, Connector and cap rules apply unchanged. The amount is the
area's own, from its price table; `onRan` is kept in memory (`k.quote_ran`) and runs when the Quote is accepted.

The price of a picture the AI side asks for (`tools.submit`, `picture.generate`) comes from the Connector's price list
in the Guard's tables (P1, open point of PLAN-app), never from the request: `pictureCents` on the Connector.
[vendor] The vendors' terms set those prices; no Connector in the sample world carries one yet. Until one does:
- in carrier mode the request is refused `invalid-amount`: the Guard has no price it can vouch for;
- in stand-in and test modes the request's amount stands, as the sample's vectors send it (a departure named in the
  hand-back of T7: the plan's price rule and the vectors P1 to P3 cannot both hold without a price list).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable

from .rules import is_valid_amount

if TYPE_CHECKING:
    from ..kernel import GuardKernel

# The field of a Connector in the Guard's tables that gives its price for one picture, in cents.
PICTURE_PRICE_FIELD = "pictureCents"

SubmitFn = Callable[..., dict[str, Any]]


def listed_picture_price(k: GuardKernel, connector_id: Any) -> Any:
    """The price of one picture on the Connector's price list in the Guard's tables, or None."""
    connector = next((c for c in k.state["connectors"] if c.get("id") == connector_id), None)
    price = connector.get(PICTURE_PRICE_FIELD) if isinstance(connector, dict) else None
    return price if is_valid_amount(price) else None


def ai_picture_amount(k: GuardKernel, connector_id: Any, requested: Any) -> Any:
    """What a picture the AI side asks for costs: the listed price; with none listed, see the module's note."""
    listed = listed_picture_price(k, connector_id)
    if listed is not None:
        return listed
    if k.config.uses_stand_in:
        return requested
    return None


def install_quote(k: GuardKernel, submit: SubmitFn) -> None:
    """Installs `k.quote` on the submit path."""

    def quote(kernel: GuardKernel, input: dict[str, Any]) -> dict[str, Any]:
        request: dict[str, Any] = {
            "projectId": input.get("projectId"),
            "role": input.get("role"),
            "requestKind": "typed-action",
            "action": "picture.generate",
            "paid": {"connectorId": input.get("connectorId"), "amountCents": input.get("amountCents"), "label": input.get("label")},
        }
        if input.get("sendsPicture"):
            request["sendsPicture"] = {"connectorId": input.get("connectorId")}
        if input.get("requestedBy") is not None:
            request["requestedBy"] = input["requestedBy"]
        outcome = submit(kernel, request)
        if outcome["status"] == "quoted":
            on_ran = input.get("onRan")
            if on_ran is not None:
                kernel.quote_ran[outcome["quoteId"]] = on_ran
            return outcome
        if outcome["status"] == "refused":
            return outcome
        raise RuntimeError(f"A paid step answered {outcome['status']}.")

    k.install_quote(quote)


__all__ = ["PICTURE_PRICE_FIELD", "ai_picture_amount", "install_quote", "listed_picture_price"]
