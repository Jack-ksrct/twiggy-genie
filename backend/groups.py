"""Short-lived, invitation-only shopping lists. Only the host can import a list."""

from collections import Counter
from secrets import token_urlsafe
from typing import Annotated

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from pydantic import Field

from . import store
from .commerce import (
    Input,
    available,
    bill,
    dishes,
    eligible,
    menus,
    prices,
    restaurants,
)

Code = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{32}$")]


class Invite(Input):
    code: Code
    # Issued by the web server in an HttpOnly cookie, never taken from a name.
    participant: Code = Field(repr=False)
    restaurant_id: str | None = Field(default=None, max_length=32)


class Edit(Invite):
    revision: int = Field(ge=0)
    dish_id: str = Field(min_length=1, max_length=32)
    quantity: int = Field(ge=0, le=99)
    name: str = Field(default="Guest", max_length=32)


class HostAction(Input):
    code: Code
    revision: int = Field(ge=0)
    version: int = Field(ge=0)
    line_id: str | None = Field(default=None, max_length=32)


def find(db, code, *, owner=None, write=False):
    query = """select code,city,payload,expires_at from group_shares
               where expires_at > clock_timestamp()"""
    args = []
    if code is not None:
        query += " and code=%s"
        args.append(code)
    if owner is not None:
        query += " and owner=%s"
        args.append(owner)
    query += " order by created_at desc limit 1"
    if write:
        query += " for update"
    row = db.execute(query, args).fetchone()
    if not row and code is not None:
        raise HTTPException(404, "GROUP_NOT_FOUND")
    return row


def snapshot(s, cart):
    # Keep delivery coordinates, address, account details and allergies private.
    p = s.profile
    allowed = [
        d["id"]
        for rid, r in restaurants.items()
        if r["city"] == p.city
        for d in menus.get(rid, [])
        if eligible(d, p) and not bill({d["id"]: 1}, p)["conflicts"]
    ]
    return {
        "host": cart,
        "allowed": allowed,
        "budget": p.budget * 100 - int(p.exclusive) if p.budget else None,
        "cap": s.limits.get("cap"),
        "exceptions": s.limits.get("profile_budget_for", []),
    }


def totals(payload):
    quantities = Counter(payload["host"])
    for entry in payload["items"]:
        quantities[entry["dish_id"]] += entry["quantity"]
    return quantities, prices(quantities)


def view(row, instant, *, participant=None, restaurant_id=None, cart=None):
    code, city, payload, expires = row
    allowed = set(payload["allowed"])
    opened = {
        rid: r
        for rid, r in restaurants.items()
        if available(r, city, instant)
        and any(d["id"] in allowed for d in menus.get(rid, []))
    }
    lines = []
    for item in [
        *({"dish_id": key, "quantity": q} for key, q in payload["host"].items()),
        *payload["items"],
    ]:
        d = dishes[item["dish_id"]]
        rid = d["restaurant_id"]
        lines.append(
            {
                "id": item.get("id"),
                "dish_id": d["id"],
                "restaurant_id": rid,
                "restaurant_name": restaurants[rid]["name"],
                "name": d["name"],
                "price": d["price"],
                "quantity": item["quantity"],
                "guest": item.get("name", "Host"),
                "mine": bool(participant and item.get("participant") == participant),
                "available": rid in opened and d["id"] in allowed,
            }
        )
    _, prices = totals(payload)
    result = {
        "code": code,
        "city": city,
        "expires_at": expires.isoformat(),
        "revision": payload["revision"],
        "items": lines,
        **prices,
    }
    if participant is None:
        return {**result, "changed": cart != payload["host"]}
    selected = restaurant_id if restaurant_id in opened else next(iter(opened), None)
    return {
        **result,
        "restaurants": [
            {key: r[key] for key in ("id", "name", "cuisine", "open_hours")}
            for r in opened.values()
        ],
        "restaurant_id": selected,
        "menu": [
            {
                key: d[key]
                for key in (
                    "id",
                    "restaurant_id",
                    "name",
                    "price",
                    "veg_type",
                    "spice_level",
                    "allergens",
                    "rating",
                    "prep_minutes",
                )
            }
            for d in menus.get(selected, [])
            if d["id"] in allowed
        ],
    }


def create(s, cart, instant):
    # The caller already holds the account lock. Reopening never issues a second link.
    existing = find(s.db, None, owner=s.owner)
    if existing:
        return view(existing, instant, cart=cart)
    payload = {**snapshot(s, cart), "revision": 0, "items": []}
    row = s.db.execute(
        """insert into group_shares(code,owner,city,payload,expires_at)
           values(%s,%s,%s,%s,now()+interval '6 hours')
           returning code,city,payload,expires_at""",
        (token_urlsafe(24), s.owner, s.base.city, Jsonb(payload)),
    ).fetchone()
    return view(row, instant, cart=cart)


def save(db, row):
    code, _, payload, _ = row
    payload["revision"] += 1
    if not db.execute(
        "update group_shares set payload=%s where code=%s and expires_at>clock_timestamp()",
        (Jsonb(payload), code),
    ).rowcount:
        raise HTTPException(404, "GROUP_NOT_FOUND")


def guest(body, instant):
    actor = store.digest(body.code + ":" + body.participant)
    with store.database().connection() as db:
        editing = isinstance(body, Edit)
        row = find(db, body.code, write=editing)
        if editing:
            edit(row, actor, body, instant)
            save(db, row)
        return view(row, instant, participant=actor, restaurant_id=body.restaurant_id)


def edit(row, actor, body, instant):
    _, city, payload, _ = row
    if payload["revision"] != body.revision:
        raise HTTPException(409, "GROUP_CHANGED")
    d = dishes.get(body.dish_id)
    if not d or d["restaurant_id"] != body.restaurant_id:
        raise HTTPException(422, "INVALID_LINE")
    items = payload["items"]
    entry = next(
        (
            i
            for i in items
            if i["dish_id"] == body.dish_id and i["participant"] == actor
        ),
        None,
    )
    if body.quantity == 0:
        if not entry:
            raise HTTPException(409, "INVALID_LINE")
        items.remove(entry)
        return
    increasing = not entry or body.quantity > entry["quantity"]
    if increasing:
        if body.dish_id not in payload["allowed"]:
            raise HTTPException(409, "RESTRICTED")
        if not available(restaurants[d["restaurant_id"]], city, instant):
            raise HTTPException(409, "UNAVAILABLE")
    name = " ".join(body.name.split()) or "Guest"
    if name.casefold() in {"host", "you"}:
        name = "Guest"
    # Apply a display-name edit consistently to this guest's servings only.
    for line in items:
        if line["participant"] == actor:
            line["name"] = name
    if entry:
        entry["quantity"] = body.quantity
    else:
        if len(items) >= 100:
            raise HTTPException(409, "GROUP_FULL")
        items.append(
            {
                "id": token_urlsafe(12),
                "participant": actor,
                "name": name,
                "dish_id": body.dish_id,
                "quantity": body.quantity,
            }
        )
    quantities, amounts = totals(payload)
    if quantities[body.dish_id] > 99:
        raise HTTPException(409, "QUANTITY_LIMIT")
    cap = payload["cap"]
    total = amounts["total_paise"]
    budget = payload["budget"]
    kitchens = {dishes[key]["restaurant_id"] for key in quantities}
    if increasing and (
        (budget is not None and total > budget)
        or (
            cap is not None
            and total > cap
            and not kitchens.issubset(payload["exceptions"])
        )
    ):
        raise HTTPException(409, "BUDGET_EXCEEDED")


def host_row(s, body):
    row = find(s.db, body.code, owner=s.owner, write=True)
    if row[2]["revision"] != body.revision:
        raise HTTPException(409, "GROUP_CHANGED")
    return row


def close(s, code):
    if not s.db.execute(
        "delete from group_shares where code=%s and owner=%s and expires_at>clock_timestamp()",
        (code, s.owner),
    ).rowcount:
        raise HTTPException(404, "GROUP_NOT_FOUND")
