"""Everything a person can do, as one table: the name of the database function and what it needs.

The rules (who may do it, is there enough stock, was it approved) live in the database. Here only the
shape of the request is checked. A function that is not in this table cannot be reached at all."""

from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Body, Header
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, create_model

from ..core.phones import e164
from ..core.wording import OUTCOMES
from ..db import Tx
from .base import Answer, C, Problem, once

router = APIRouter()


def _phone(text: str | None) -> str | None:
    if not text or not text.strip():
        return None
    number = e164(text)
    if number is None:
        raise ValueError("not a phone number")
    return number


Id = uuid.UUID
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None
Code = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
Pack = Annotated[int, Field(ge=1, le=10_000)]
Many = Annotated[int, Field(ge=0, le=1_000_000)]
Some = Annotated[int, Field(ge=1, le=1_000_000)]
Money = Annotated[int, Field(ge=1, le=10**13)]
Pin = Annotated[str, StringConstraints(pattern=r"^\d{4,12}$")]
Phone = Annotated[str | None, AfterValidator(_phone)]
Role = Literal["owner", "supervisor", "worker", "viewer"]
Says = Literal["yes", "no", "unsure"]
Lang = Literal["en", "ur"]
Share = Annotated[float, Field(ge=0, le=1)]


def _outcome(text: str) -> str:
    if text not in OUTCOMES:
        raise ValueError("not one of the outcomes a case can have")
    return text


class OrderLine(BaseModel):
    model_config = ConfigDict(extra="forbid")
    product: Id
    pack: Pack | None = None
    cartons: Many = 0
    loose: Many = 0
    price_paisa: Annotated[int, Field(ge=0, le=10**12)] | None = None


@dataclass(frozen=True)
class Action:
    needs: type[BaseModel]
    run: Callable[[Tx, str, dict[str, Any]], Any]


def _action(function: str, /, **fields: Any) -> Action:
    """`fields` stand in the order of the database function's arguments, after the token."""
    shape = {k: v if isinstance(v, tuple) else (v, ...) for k, v in fields.items()}
    model = create_model(function, __config__=ConfigDict(extra="forbid"), **shape)

    def run(tx: Tx, token: str, given: dict[str, Any]) -> Any:
        answer = tx.call(function, token, *(given[k] for k in fields))
        return None if answer == "" else answer  # a function that returns nothing

    return Action(model, run)


def _labels(tx: Tx, token: str, given: dict[str, Any]) -> Any:
    rows = tx.all("select code, batch from wi.labels_print(%s, %s) order by code", (token, given["count"]))
    return {"batch": rows[0]["batch"], "count": len(rows), "first": rows[0]["code"], "last": rows[-1]["code"]}


def _ask_count(tx: Tx, token: str, given: dict[str, Any]) -> Any:
    """Somebody wants a shelf counted. Asking changes nothing."""
    tx.call("require", token, "stock.adjust")
    account = "carton" if given["carton"] else "bulk" if given["pack"] else "loose"
    key = tx.call("count_ask", given["product"], account, given["carton"], given["pack"] if account == "bulk" else None, "asked")
    return {"id": key}


none = None
ACTIONS: dict[str, Action] = {
    # people
    "person_save": _action("person_save", id=(Id | None, none), name=Text, role=Role, phone=(Phone, none), language=(Lang, "en"), badge=(Annotated[int, Field(ge=0, le=199)] | None, none), active=(bool, True), pin=(Pin | None, none)),
    "permission_set": _action("permission_set", role=Role, action=Code, allowed=bool),
    "shift_set": _action("shift_set", person=Id, on=bool),
    # cartons and stock
    "labels_print": Action(create_model("labels_print", __config__=ConfigDict(extra="forbid"), count=(Annotated[int, Field(ge=1, le=1000)], ...)), _labels),
    "carton_label": _action("carton_label", code=Code, product=Id, pack=Pack, zone=(Id | None, none)),
    "carton_move_to": _action("carton_move_to", code=Code, zone=Id),
    "carton_open": _action("carton_open", code=Code),
    "bulk_open": _action("bulk_open", product=Id, pack=Pack, cartons=(Some, 1)),
    "carton_take": _action("carton_take", code=Code, pieces=Annotated[int, Field(ge=-1_000_000, le=1_000_000)], product=(Id | None, none), to_code=(Code | None, none)),
    "stock_opening": _action("stock_opening", product=Id, pack=(Pack | None, none), cartons=(Many, 0), loose=(Many, 0)),
    "stock_damage": _action("stock_damage", product=Id, pieces=Some, note=(Note, none), code=(Code | None, none), pack=(Pack | None, none)),
    "stock_return": _action("stock_return", direction=Literal["in", "out"], product=Id, pieces=Some, note=(Note, none), pack=(Pack | None, none), code=(Code | None, none), party=(Id | None, none)),
    "stock_reverse": _action("stock_reverse", tx=Annotated[int, Field(ge=1)], reason=Reason),
    "count_ask": Action(create_model("count_ask", __config__=ConfigDict(extra="forbid"), product=(Id, ...), pack=(Pack | None, None), carton=(Id | None, None)), _ask_count),
    "count_enter": _action("count_enter", count=Id, pieces=Many),
    "count_decide": _action("count_decide", count=Id, approve=bool, note=(Note, none)),
    # bills and money
    "invoice_by_hand": _action("invoice_by_hand", document=(Id | None, none), supplier=(Id | None, none)),
    "invoice_confirm": _action("invoice_confirm", invoice=Id),
    "invoice_cancel": _action("invoice_cancel", invoice=Id, reason=Reason),
    "payment_record": _action("payment_record", supplier=Id, amount=Money, invoice=(Id | None, none), paid_on=(dt.date | None, none), method=(Literal["cash", "bank", "cheque", "easypaisa", "jazzcash", "other"], "cash"), reference=(Note, none)),
    "payment_undo": _action("payment_undo", payment=Id),
    # deliveries
    "receiving_open": _action("receiving_open", supplier=(Id | None, none), invoice=(Id | None, none), vehicle=(Note, none), note=(Note, none)),
    "receiving_count": _action("receiving_count", receiving=Id, product=Id, pack=Pack, cartons=Many, loose=(Many, 0), damaged=(Many, 0)),
    "receiving_label": _action("receiving_label", receiving=Id, code=Code, product=Id, pack=Pack, zone=(Id | None, none)),
    "receiving_unlabel": _action("receiving_unlabel", receiving=Id, code=Code),
    "receiving_done": _action("receiving_done", receiving=Id),
    "receiving_cancel": _action("receiving_cancel", receiving=Id, reason=Reason),
    "receiving_verify": _action("receiving_verify", receiving=Id, note=(Note, none)),
    "receiving_link_invoice": _action("receiving_link_invoice", receiving=Id, invoice=(Id | None, none)),
    # dispatches
    "dispatch_create": _action("dispatch_create", customer=(Id | None, none), lines=Annotated[list[OrderLine], Field(min_length=1, max_length=300)], vehicle=(Note, none), driver=(Note, none), note=(Note, none)),
    "dispatch_authorise": _action("dispatch_authorise", dispatch=Id, hours=(Annotated[int, Field(ge=1, le=168)], 24)),
    "dispatch_load_carton": _action("dispatch_load_carton", dispatch=Id, code=Code),
    "dispatch_unload_carton": _action("dispatch_unload_carton", dispatch=Id, code=Code),
    "dispatch_load_count": _action("dispatch_load_count", dispatch=Id, product=Id, pack=Pack, cartons=Many, loose=(Many, 0)),
    "dispatch_close": _action("dispatch_close", dispatch=Id, note=(Note, none)),
    "dispatch_ask_owner": _action("dispatch_ask_owner", dispatch=Id, note=(Note, none)),
    "dispatch_cancel": _action("dispatch_cancel", dispatch=Id, reason=(Note, none)),
    # answers
    "question_answer": _action("question_answer", question=Id, answer=Says),
    "movement_review": _action("movement_review", movement=Id, answer=Says),
    "movement_explain": _action("movement_explain", movement=Id, type=(Literal["receiving", "dispatch", "return", "scan"] | None, none), id=(Id | None, none), note=(Note, none), worker=(Id | None, none)),
    "frame_fix": _action("frame_fix", frame=Id, boxes=Annotated[list[tuple[Literal["carton", "person"], Share, Share, Share, Share]], Field(max_length=300)]),
    "case_close": _action("case_close", case=Id, outcome=Annotated[str, AfterValidator(_outcome)], note=(Note, none)),
    "model_rollback": _action("model_rollback", model=Id, reason=(Literal["by_owner"], "by_owner")),
}

Key = Annotated[uuid.UUID | None, Header(alias="X-Request-Key")]


@router.post("/api/do/{name}")
def do(c: C, name: str, given: Annotated[dict[str, Any], Body()], key: Key = None) -> Answer:
    action = ACTIONS.get(name)
    if action is None:
        raise Problem("WI003", "This was not found.")
    checked = action.needs(**given)
    values = {k: getattr(checked, k) for k in type(checked).model_fields}
    if name in ("dispatch_create", "frame_fix"):
        values = checked.model_dump(mode="json")
    if name == "payment_record" and values["paid_on"] is None:
        from ..core.clock import today

        values["paid_on"] = today(c.site)
    return Answer(once(c, key, name, lambda tx: action.run(tx, c.token, values)))
