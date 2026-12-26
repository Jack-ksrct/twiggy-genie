"""Short-lived, invitation-only shopping lists. Only the host can import a list."""

from collections import Counter
from secrets import token_urlsafe
from typing import Annotated
from unicodedata import category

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


class Rename(Invite):
    name: str = Field(max_length=32)


class HostAction(Input):
    code: Code
    revision: int = Field(ge=0)
    version: int = Field(ge=0)
    line_id: str | None = Field(default=None, max_length=32)


def clean_name(value):
    """Trim and validate a guest display name without rejecting scripts or marks."""
    name = " ".join((value or "").split())
    # Unicode Cf covers bidi overrides and other invisible direction controls
    # while leaving combining marks and normal multilingual text intact.
    if any(category(ch) == "Cf" for ch in name):
        raise HTTPException(422, "INVALID_NAME")
    if not name:
        return "Guest"
    if name.casefold() in {"host", "you"}:
        return "Guest"
    return name[:32]


def find(db, code, *, owner=None, write=False):
    # Host queries only see open invitations. Guest lookups also find closed or
    # expired rows so the page can show an imported/closed state, then deny edits.
    query = """select code,city,payload,expires_at,owner,
                      (expires_at > clock_timestamp()) as live
               from group_shares where true"""
    args = []
    if code is not None:
        query += " and code=%s"
        args.append(code)
    if owner is not None:
        query += (
            " and owner=%s and expires_at > clock_timestamp()"
            " and (payload->>'closed') is null"
        )
        args.append(owner)
    query += " order by created_at desc limit 1"
    if write:
        query += " for update"
    row = db.execute(query, args).fetchone()
    if not row:
        if code is not None:
            raise HTTPException(404, "GROUP_NOT_FOUND")
        return None
    code_, city, payload, expires, row_owner, live = row
    closed = payload.get("closed")
    if closed and owner is None:
        raise HTTPException(
            404, "GROUP_IMPORTED" if closed == "imported" else "GROUP_CLOSED"
        )
    if not live:
        raise HTTPException(404, "GROUP_NOT_FOUND")
    return row


def state_for(profile, limits, cart):
    """The host cart and preferences that affect the shared list and import."""
    p = profile
    return {
        "cart": cart,
        "city": p.city,
        "diet": p.diet,
        "allergens": sorted(p.allergens),
        "budget": p.budget,
        "exclusive": p.exclusive,
        "max_eta": p.max_eta,
        "cap": limits.get("cap"),
        "exceptions": sorted(limits.get("profile_budget_for", [])),
        "limit_diet": limits.get("diet"),
        "limit_eta": limits.get("eta"),
        "avoid": sorted(limits.get("avoid", [])),
    }


def host_state(s, cart):
    return state_for(s.profile, s.limits, cart)


def live_host_state(db, owner):
    """Read the host snapshot without exposing account data to the guest."""
    row = db.execute(
        """select profile,constraints_json,cart,saved_drafts from accounts
           where id=%s""",
        (owner,),
    ).fetchone()
    if not row:
        return None
    profile, limits, cart, drafts = row
    limits = limits or {}
    p = store.effective_profile(store.Profile(**profile), limits)
    merged = {}
    for items in [cart or {}, *(drafts or {}).values()]:
        merged.update(items)
    return state_for(p, limits, merged)


def is_changed(payload, state):
    if state is None:
        return False
    if "state" in payload:
        old = payload["state"]
        # Older invitations predate the limit_eta snapshot key. Ignore only that
        # missing key so they do not report a false host change.
        if "limit_eta" not in old:
            state = {k: v for k, v in state.items() if k != "limit_eta"}
        return state != old
    return state.get("cart") != payload["host"]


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
        "state": host_state(s, cart),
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


def limits(payload, quantities):
    """Resolve the effective spending limit for the current set of kitchens."""
    budget = payload.get("budget")
    cap = payload.get("cap")
    exceptions = set(payload.get("exceptions", []))
    kitchens = {dishes[key]["restaurant_id"] for key in quantities}
    effective_cap = None if cap is None or kitchens.issubset(exceptions) else cap
    options = [(v, "saved maximum") for v in (budget,) if v is not None]
    if effective_cap is not None:
        options.append((effective_cap, "search limit"))
    return min(options) if options else (None, None)


def budget_view(payload, amounts):
    """Expose only the spending limit and remaining room, never private account data."""
    quantities, _ = totals(payload)
    limit, source = limits(payload, quantities)
    total = amounts["total_paise"]
    return {
        "budget_paise": payload.get("budget"),
        "limit_paise": limit,
        "limit_source": source,
        "remaining_paise": max(0, limit - total) if limit is not None else None,
        "over_budget": limit is not None and total > limit,
    }


def affordable(payload, quantities, limit, instant, city, exclude=None, count=6):
    """Cheapest available eligible dishes that fit the remaining room."""
    if limit is None:
        return []
    # Price against the list before the rejected addition. The edit flow calls
    # this after tentatively appending the rejected pick, so payload totals
    # include it and would make alternatives look cheaper than zero.
    base_total = prices(quantities)["total_paise"]
    room = limit - base_total
    allowed = set(payload["allowed"])
    options = []
    for key in allowed - {exclude}:
        d = dishes.get(key)
        if not d:
            continue
        cost = prices(quantities + Counter({key: 1}))["total_paise"] - base_total
        rid = d["restaurant_id"]
        # Snapshot eligibility does not check opening hours. Do not suggest a
        # pick that the guest would immediately be unable to add.
        if not available(restaurants[rid], city, instant):
            continue
        if cost <= room:
            options.append(
                {
                    "dish_id": key,
                    "name": d["name"],
                    "restaurant_id": rid,
                    "restaurant_name": restaurants[rid]["name"],
                    "price": d["price"],
                    "cost_paise": cost,
                }
            )
    options.sort(key=lambda o: (o["cost_paise"], o["name"]))
    return options[:count]


def view(
    row,
    instant,
    *,
    participant=None,
    restaurant_id=None,
    cart=None,
    state=None,
    host_changed=None,
):
    code, city, payload, expires, owner, _live = row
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
    _, amounts = totals(payload)
    result = {
        "code": code,
        "city": city,
        "expires_at": expires.isoformat(),
        "revision": payload["revision"],
        "items": lines,
        **amounts,
        **budget_view(payload, amounts),
    }
    if participant is None:
        # Guest edits increment the revision but never touch the host snapshot.
        # Only a real host cart or relevant preference change marks it stale.
        stale = host_changed if host_changed is not None else is_changed(payload, state)
        return {**result, "changed": stale}
    selected = restaurant_id if restaurant_id in opened else next(iter(opened), None)
    own_name = payload.get("names", {}).get(participant)
    if not own_name:
        own_name = next((line["guest"] for line in lines if line["mine"]), "")
    stale = (
        host_changed
        if host_changed is not None
        else is_changed(payload, state)
    )
    return {
        **result,
        "name": own_name,
        "host_changed": stale,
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
    state = host_state(s, cart)
    if existing:
        return view(existing, instant, cart=cart, state=state)
    payload = {**snapshot(s, cart), "revision": 0, "items": [], "names": {}}
    row = s.db.execute(
        """insert into group_shares(code,owner,city,payload,expires_at)
           values(%s,%s,%s,%s,now()+interval '6 hours')
           returning code,city,payload,expires_at,owner,(true)""",
        (token_urlsafe(24), s.owner, s.base.city, Jsonb(payload)),
    ).fetchone()
    return view(row, instant, cart=cart, state=state)


def save(db, row):
    code, _, payload = row[0], row[1], row[2]
    payload["revision"] += 1
    if not db.execute(
        "update group_shares set payload=%s where code=%s and expires_at>clock_timestamp()",
        (Jsonb(payload), code),
    ).rowcount:
        raise HTTPException(404, "GROUP_NOT_FOUND")


def guest(body, instant):
    actor = store.digest(body.code + ":" + body.participant)
    with store.database().connection() as db:
        editing = isinstance(body, (Edit, Rename))
        row = find(db, body.code, write=editing)
        if isinstance(body, Rename):
            rename(row, actor, body)
            save(db, row)
        elif isinstance(body, Edit):
            edit(row, actor, body, instant)
            save(db, row)
        payload, owner = row[2], row[4]
        host_changed = is_changed(payload, live_host_state(db, owner))
        return view(
            row,
            instant,
            participant=actor,
            restaurant_id=body.restaurant_id,
            host_changed=host_changed,
        )


def rename(row, actor, body):
    """Save a guest display name independently of any dish quantity."""
    payload = row[2]
    name = clean_name(body.name)
    payload.setdefault("names", {})[actor] = name
    for line in payload["items"]:
        if line["participant"] == actor:
            line["name"] = name


def edit(row, actor, body, instant):
    city, payload = row[1], row[2]
    if payload["revision"] != body.revision:
        raise HTTPException(409, "GROUP_CHANGED")
    before_quantities, before_amounts = totals(payload)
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
    name = clean_name(body.name)
    # Apply a display-name edit consistently to this guest's servings only.
    payload.setdefault("names", {})[actor] = name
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
    limit, source = limits(payload, quantities)
    if increasing and limit is not None and amounts["total_paise"] > limit:
        raise HTTPException(
            409,
            {
                "error": "BUDGET_EXCEEDED",
                "cost_paise": amounts["total_paise"] - before_amounts["total_paise"],
                "limit_paise": limit,
                "limit_source": source,
                "remaining_paise": max(0, limit - before_amounts["total_paise"]),
                "alternatives": affordable(
                    payload,
                    before_quantities,
                    limit,
                    instant,
                    city,
                    exclude=body.dish_id,
                ),
            },
        )


def host_row(s, body):
    row = find(s.db, body.code, owner=s.owner, write=True)
    if row[2]["revision"] != body.revision:
        raise HTTPException(409, "GROUP_CHANGED")
    return row


def close(s, code, reason="closed"):
    if not s.db.execute(
        """update group_shares
           set payload=jsonb_set(payload,'{closed}',to_jsonb(%s::text))
           where code=%s and owner=%s and expires_at>clock_timestamp()
             and (payload->>'closed') is null""",
        (reason, code, s.owner),
    ).rowcount:
        raise HTTPException(404, "GROUP_NOT_FOUND")
