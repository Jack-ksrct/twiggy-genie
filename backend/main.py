import asyncio
import json as _json
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime
from functools import wraps
from secrets import token_urlsafe
from threading import RLock
from time import time
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from mcp.server.fastmcp import Context, FastMCP
from psycopg.types.json import Jsonb
from psycopg_pool import PoolTimeout
from pydantic import Field, StrictBool, StrictInt, field_validator
from starlette.concurrency import run_in_threadpool

from . import chats, contracts, groups, store
from .commerce import (
    IST,
    Input,
    Profile,
    availability_bounds,
    available,
    bill,
    dishes,
    eligible,
    exclusions,
    menus,
    next_city_opening,
    restaurants,
    travel,
)

app = FastAPI(title="Twiggy Genie • simulation")
app.include_router(chats.router)
logger = logging.getLogger(__name__)
lock = RLock()


@app.exception_handler(RequestValidationError)
async def invalid_request(request, error):
    # Never return the submitted body, passwords or arbitrary validation inputs.
    return JSONResponse({"detail": "Invalid request fields"}, status_code=422)


class Credentials(Input):
    email: str = Field(
        min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    )
    password: str = Field(min_length=8, max_length=256, repr=False)


class Signup(Credentials):
    profile: Profile

    @field_validator("password")
    @classmethod
    def check_password(cls, value: str) -> str:
        # Existing accounts can still sign in with their original password.
        if not store.valid_password(value):
            raise ValueError("Password requirements not met")
        return value


class PasswordReset(Input):
    email: str = Field(
        min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    )
    code: str = Field(min_length=12, max_length=64)
    password: str = Field(min_length=8, max_length=256, repr=False)

    @field_validator("password")
    @classmethod
    def check_password(cls, value: str) -> str:
        if not store.valid_password(value):
            raise ValueError("Password requirements not met")
        return value


@app.post("/api/eval/token")
def provision(profile: Profile):
    return store.create(profile, audience="mcp")


Bearer = Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())]


def previous_guest(
    auth: Annotated[
        HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))
    ],
):
    # A pre-upgrade guest cookie can only be consumed on explicit opt-in.
    return auth.credentials if auth else None


@app.post("/api/signup")
def signup(body: Signup, guest: Annotated[str | None, Depends(previous_guest)]):
    return store.create(body.profile, body.email.lower(), body.password, guest=guest)


@app.post("/api/login")
def login(body: Credentials, guest: Annotated[str | None, Depends(previous_guest)]):
    return store.login(body.email.lower(), body.password, guest=guest)


@app.post("/api/password/reset")
def password_reset(body: PasswordReset):
    return store.reset_password(body.email.lower(), body.code, body.password)


@app.post("/api/logout")
def logout(auth: Bearer):
    if not auth.credentials.startswith("web_"):
        raise HTTPException(401, "Invalid or expired token")
    with store.database().connection() as db:
        db.execute(
            "delete from tokens where digest=%s",
            (store.digest(auth.credentials),),
        )
    return {"ok": True}


def current(auth: Bearer):
    with store.transaction(auth.credentials) as session:
        yield session


# Commit database changes before FastAPI starts sending a response.
web_session = Depends(current, scope="function")


@app.get("/api/session")
def check_session(auth: Bearer):
    """Validate the web identity before starting a response stream or model work."""
    with store.database().connection() as db:
        store.owner_for(db, auth.credentials)
    return {"ok": True}


@app.get("/api/me")
def me(s=web_session):
    orders = [
        store.advance(s.db, row[0], s.owner)
        for row in s.db.execute(
            """select id from orders where owner=%s and
               (next_due is not null or id in
                (select id from orders where owner=%s order by created desc limit 10))
               order by created desc""",
            (s.owner, s.owner),
        ).fetchall()
    ]
    return {
        "profile": s.base,
        "email": s.email,
        "sessionExpires": s.expires,
        "limits": s.limits,
        "cart": snapshot(s, s.cart),
        **({"basket": basket_snapshot(s)} if s.drafts else {}),
        "drafts": [snapshot(s, draft) for draft in s.drafts.values()],
        "orders": orders,
    }


class Revision(Input):
    version: int = Field(ge=0)

    def check(self, s):
        if self.version != s.version:
            raise HTTPException(409, "STALE_CART")


class Preferences(Revision):
    profile: Profile
    remove: list[str] = Field(default_factory=list)


@app.put("/api/profile")
def update(body: Preferences | Profile, s=web_session):
    # Only the explicit preferences form can replace chat-level restrictions.
    if isinstance(body, Preferences):
        body.check(s)
        profile, approved = body.profile, set(body.remove)
    else:
        profile, approved = body, set()
    candidate = store.clean(profile)
    removed = {
        key
        for cart in [s.cart, *s.drafts.values()]
        for key in cart
        if restaurants[dishes[key]["restaurant_id"]]["city"] != candidate.city
        or not eligible(dishes[key], candidate)
    }
    if removed != approved:
        return {"incompatible": [dishes[key] for key in sorted(removed)]}
    s.base = candidate
    for cart in [s.cart, *s.drafts.values()]:
        for key in removed:
            cart.pop(key, None)
    s.drafts = {k: v for k, v in s.drafts.items() if v}
    s.limits = {}
    s.quote = None
    s.version += 1
    return me(s) if isinstance(body, Preferences) else s.base


@app.post("/api/chat/reset")
def reset_chat(body: Revision, s=web_session):
    body.check(s)
    s.cart, s.drafts, s.limits = {}, {}, {}
    s.quote = None
    s.version += 1
    return me(s)


class Limits(Input):
    version: int | None = Field(None, ge=0)
    # Search caps are stored in paise. Bound them to the same ₹1,00,000 ceiling
    # as the saved profile maximum so temporary filters cannot exceed it.
    cap: int | None = Field(None, ge=0, le=10_000_000)
    eta: int | None = Field(None, gt=0)
    avoid: list[str] = Field(default_factory=list, max_length=32)
    diet: Literal["jain", "veg", "eggetarian", "nonveg"] | None = None
    spice: Literal[-1, 1, 2] | None = None


@app.put("/api/limits")
def restrict(body: Limits, s=web_session):
    if body.version is not None:
        Revision(version=body.version).check(s)
    new = body.model_dump(exclude_none=True, exclude={"version"})
    # A newly stated search budget starts a fresh decision for every restaurant.
    if "cap" in new:
        s.limits.pop("profile_budget_for", None)
    try:
        new["avoid"] = sorted(set(s.limits.get("avoid", [])) | exclusions(new["avoid"]))
    except ValueError:
        raise HTTPException(422, "Unknown allergen")
    if "diet" in new:
        # A meat-only diet is disjoint from the vegetarian/egg diets.
        # Keep the current restriction until the shopper edits preferences.
        current_diet = s.profile.diet
        if current_diet != "all" and (current_diet == "nonveg") != (
            new["diet"] == "nonveg"
        ):
            if body.version is not None:
                raise HTTPException(409, "RESTRICTED")
            # Legacy limit updates still apply the other, stricter constraints.
            new["diet"] = current_diet
    if "diet" in s.limits and "diet" in new:
        new["diet"] = max(
            [new["diet"], s.limits["diet"]],
            key=["nonveg", "eggetarian", "veg", "jain"].index,
        )
    s.limits = {**s.limits, **new}
    s.version += 1
    s.quote = None
    return s.limits


@app.post("/api/limits/clear")
def clear_search(body: Revision, s=web_session):
    body.check(s)
    # Undo every temporary chat filter. Saved diet and allergen constraints stay
    # in the account profile and continue to be enforced by Session.profile.
    s.limits = {}
    s.version += 1
    s.quote = None
    return me(s)


def now():
    if os.getenv("TWIGGY_DB") == "twiggy_eval" and not os.getenv("DATABASE_URL"):
        return datetime(2026, 12, 21, 19, tzinfo=IST)
    return datetime.now(IST)


def qualifies(d, p, limits):
    b = bill({d["id"]: 1}, p)
    return (
        eligible(d, p)
        and not b["conflicts"]
        and b["total_paise"] <= limits.get("cap", float("inf"))
    )


@app.get("/api/restaurants")
def search_restaurants(
    query: str = "",
    cuisine: str = "",
    min_rating: float = 0,
    max_eta: int | None = Query(None, gt=0),
    s=web_session,
    max_price: int | None = None,
    veg: bool = False,
):
    matches = matching_menus(
        s, now(), query, cuisine, min_rating, max_eta, max_price, veg
    )
    return [r for r, _ in matches]


def matching_menus(s, instant, query, cuisine, min_rating, max_eta, max_price, veg):
    p = s.profile
    if (max_eta or p.max_eta) and p.lat is None:
        raise HTTPException(422, "ADDRESS_REQUIRED")
    result = []
    for key, r in restaurants.items():
        if not available(r, p.city, instant) or r["rating"] < min_rating:
            continue
        if cuisine.lower() not in r["cuisine"].lower():
            continue
        minutes = travel(r, p)
        options = [
            d
            for d in menus[key]
            if qualifies(d, p, s.limits)
            and (not veg or d["veg_type"] == "veg")
            and (max_price is None or d["price"] <= max_price)
            and query.lower() in f"{r['name']} {r['cuisine']} {d['name']}".lower()
        ]
        if not options:
            continue
        eta = (
            None
            if minutes is None
            else minutes + min(d["prep_minutes"] for d in options)
        )
        if max_eta and eta > max_eta:
            continue
        restaurant = {
            "id": key,
            "name": r["name"],
            "open_hours": r["open_hours"],
            "rating": r["rating"],
            "cuisine": r["cuisine"],
            "provisional_minutes": eta,
        }
        result.append((restaurant, options))
    return sorted(result, key=lambda pair: -pair[0]["rating"])


@app.get("/api/restaurants/{restaurant_id}/menu")
def get_menu(
    restaurant_id: str,
    max_price: int | None = None,
    spice_level: int | None = Query(None, ge=1, le=5),
    s=web_session,
):
    p = s.profile
    if not available(restaurants.get(restaurant_id), p.city, now()):
        raise HTTPException(404, "UNAVAILABLE")
    if p.max_eta and p.lat is None:
        raise HTTPException(422, "ADDRESS_REQUIRED")
    return [
        d
        for d in menus[restaurant_id]
        if qualifies(d, p, s.limits)
        and (max_price is None or d["price"] <= max_price)
        and (spice_level is None or d["spice_level"] == spice_level)
    ]


class Line(Input):
    restaurant_id: str
    dish_id: str
    quantity: int = Field(gt=0, le=99)


class CartEdit(Revision):
    items: list[Line]
    approved_total_paise: int | None = Field(default=None, gt=0)
    grouped: bool = False


def forget_budget_choice(s, restaurant_id):
    remaining = [
        key for key in s.limits.get("profile_budget_for", []) if key != restaurant_id
    ]
    if remaining:
        s.limits["profile_budget_for"] = remaining
    else:
        s.limits.pop("profile_budget_for", None)


def snapshot(s, cart):
    result = bill(cart, s.profile)
    instant = now()
    for item in result["items"]:
        if not available(restaurants[item["restaurant_id"]], s.profile.city, instant):
            result["conflicts"].append("UNAVAILABLE")
            break
        if not eligible(item, s.profile):
            result["conflicts"].append("RESTRICTED")
            break
    if (
        result["items"]
        and result["total_paise"] > s.limits.get("cap", float("inf"))
        and result["items"][0]["restaurant_id"]
        not in s.limits.get("profile_budget_for", [])
        and "BUDGET_EXCEEDED" not in result["conflicts"]
    ):
        result["conflicts"].append("BUDGET_EXCEEDED")
    return dict(
        result,
        restaurant_name=restaurants[result["items"][0]["restaurant_id"]]["name"]
        if result["items"]
        else None,
        version=s.version,
        destination=s.base.address,
        city=s.base.city,
        coordinates=[s.base.lat, s.base.lng],
        limits=s.limits,
    )


def basket_items(s):
    return {
        key: qty for cart in [s.cart, *s.drafts.values()] for key, qty in cart.items()
    }


def split_kitchens(items):
    groups = {}
    for key, qty in items.items():
        groups.setdefault(dishes[key]["restaurant_id"], {})[key] = qty
    return groups


def basket_snapshot(s, groups=None):
    """Price each pickup independently, then enforce the limits on the whole bill."""
    if groups is None:
        groups = split_kitchens(basket_items(s))
    if len(groups) <= 1:
        return snapshot(s, next(iter(groups.values()), {}))
    bills = [snapshot(s, group) for group in groups.values()]
    totals = {
        k: sum(b[k] for b in bills)
        for k in ("subtotal_paise", "tax_paise", "delivery_paise", "total_paise")
    }
    total = totals["total_paise"]
    conflicts = {reason for b in bills for reason in b["conflicts"]}
    maximum = s.base.budget
    if (maximum and total > maximum * 100 - int(s.base.exclusive)) or (
        total > s.limits.get("cap", float("inf"))
        and not set(groups).issubset(s.limits.get("profile_budget_for", []))
    ):
        conflicts.add("BUDGET_EXCEEDED")
    times = [b["estimated_minutes"] for b in bills]
    return {
        **bills[0],
        **totals,
        "items": [d for b in bills for d in b["items"]],
        "restaurant_name": f"{len(bills)} restaurants",
        "estimated_minutes": None if None in times else max(times),
        "conflicts": sorted(conflicts),
        "deliveries": [
            dict(
                restaurant_id=b["items"][0]["restaurant_id"],
                **{
                    k: b[k]
                    for k in (
                        "restaurant_name",
                        "estimated_minutes",
                        "delivery_paise",
                        "total_paise",
                    )
                },
            )
            for b in bills
        ],
    }


@app.get("/api/cart")
def view_cart(s=web_session):
    with lock:
        return snapshot(s, s.cart)


@app.put("/api/cart")
def replace_cart(lines: list[Line] | CartEdit, s=web_session):
    with lock:
        approved = None
        grouped = False
        if isinstance(lines, CartEdit):
            lines.check(s)
            approved = lines.approved_total_paise
            grouped = lines.grouped
            lines = lines.items
        cart = {}
        if not grouped and len({line.restaurant_id for line in lines}) > 1:
            raise HTTPException(409, "ONE_RESTAURANT_ONLY")
        if not grouped and lines and lines[0].restaurant_id in s.drafts:
            raise HTTPException(409, "SWITCH_REQUIRED")
        for line in lines:
            d = dishes.get(line.dish_id)
            if (
                not d
                or d["restaurant_id"] != line.restaurant_id
                or line.dish_id in cart
            ):
                raise HTTPException(422, "INVALID_LINE")
            cart[line.dish_id] = line.quantity
        original = basket_items(s) if grouped else s.cart
        groups = split_kitchens(cart)
        for removed in split_kitchens(original).keys() - groups.keys():
            forget_budget_choice(s, removed)
        if approved is not None:
            # Only lift the chat cap after the customer accepts this exact total.
            # The profile, diet, availability, ETA and checkout checks still apply.
            if (
                not lines
                or not s.base.budget
                or approved > s.base.budget * 100 - int(s.base.exclusive)
                or approved <= s.limits.get("cap", float("inf"))
                or basket_snapshot(s, groups)["total_paise"] != approved
            ):
                raise HTTPException(409, "BILL_CHANGED")
            choices = set(s.limits.get("profile_budget_for", []))
            choices.update(groups)
            s.limits["profile_budget_for"] = sorted(choices)
        result = basket_snapshot(s, groups)
        # Allow removals even when another line still conflicts with new limits.
        reducing = (
            all(q <= original.get(k, 0) for k, q in cart.items()) and cart != original
        )
        if result["conflicts"] and not reducing:
            raise HTTPException(
                409, {"reasons": result["conflicts"], "version": s.version}
            )
        s.quote = None
        if grouped:
            # Reuse the existing per-restaurant storage within the owner transaction.
            s.cart = groups.pop(next(iter(groups))) if groups else {}
            s.drafts = groups
        else:
            s.cart = cart
        s.version += 1
        return dict(result, version=s.version)


class QuantityEdit(Revision):
    restaurant_id: str
    dish_id: str
    quantity: int = Field(ge=0, le=99)
    approved_total_paise: int | None = Field(default=None, gt=0)
    grouped: bool = False


def set_quantity(s, edit: QuantityEdit, *, allow_new=False):
    """Change only the named line in the locked account and reprice the bill."""
    edit.check(s)
    key = edit.dish_id
    candidate = basket_items(s) if edit.grouped else s.cart.copy()
    if not allow_new and key not in candidate:
        raise HTTPException(409, "STALE_CART")
    if key not in dishes or dishes[key]["restaurant_id"] != edit.restaurant_id:
        raise HTTPException(422, "INVALID_LINE")
    if edit.quantity:
        candidate[key] = edit.quantity
    else:
        del candidate[key]
    return replace_cart(
        CartEdit(
            version=edit.version,
            grouped=edit.grouped,
            approved_total_paise=edit.approved_total_paise,
            items=[
                Line(restaurant_id=dishes[k]["restaurant_id"], dish_id=k, quantity=q)
                for k, q in candidate.items()
            ],
        ),
        s,
    )


@app.patch("/api/cart")
def change_quantity(edit: QuantityEdit, s=web_session):
    with lock:
        return set_quantity(s, edit)


@app.post("/api/cart")
def add_to_cart(line: Line, s=web_session, grouped: bool = False):
    with lock:
        current = basket_items(s) if grouped else s.cart
        quantity = line.quantity + current.get(line.dish_id, 0)
        if quantity > 99:
            raise HTTPException(422, "QUANTITY_LIMIT")
        return set_quantity(
            s,
            QuantityEdit(
                version=s.version,
                grouped=grouped,
                restaurant_id=line.restaurant_id,
                dish_id=line.dish_id,
                quantity=quantity,
            ),
            allow_new=True,
        )


class DraftChange(Revision):
    restaurant_id: str
    add: Line | None = None
    discard: bool = False
    approved_total_paise: int | None = Field(default=None, gt=0)


@app.post("/api/cart/draft")
def change_draft(body: DraftChange, s=web_session):
    """Only the active cart can have a quote. Swap under the account row lock."""
    body.check(s)
    target = body.restaurant_id
    active = dishes[next(iter(s.cart))]["restaurant_id"] if s.cart else None
    if body.add and (body.add.restaurant_id != target or body.discard):
        raise HTTPException(422, "INVALID_LINE")
    if target == active or (not body.add and target not in s.drafts):
        raise HTTPException(409, "STALE_CART")
    if body.discard:
        del s.drafts[target]
        forget_budget_choice(s, target)
        s.version += 1
        s.quote = None
    else:
        if active:
            s.drafts[active] = s.cart
        s.cart = s.drafts.pop(target, {})
        if not body.add and body.approved_total_paise is None:
            # A lower profile maximum or shorter ETA must not trap a saved
            # selection. Reopen it for edits without adding or approving food.
            # The snapshot still reports conflicts and blocks preview.
            s.quote = None
            s.version += 1
            return me(s)
        candidate = s.cart.copy()
        if body.add:
            key = body.add.dish_id
            candidate[key] = candidate.get(key, 0) + body.add.quantity
            if candidate[key] > 99:
                raise HTTPException(422, "QUANTITY_LIMIT")
        edit = CartEdit(
            version=body.version,
            approved_total_paise=body.approved_total_paise,
            items=[
                Line(restaurant_id=target, dish_id=k, quantity=q)
                for k, q in candidate.items()
            ],
        )
        replace_cart(edit, s)
    return me(s)


@app.post("/api/preview")
def preview_order(s=web_session, grouped: bool = False):
    with lock:
        result = basket_snapshot(s) if grouped else view_cart(s)
        if not result["items"] or result["conflicts"]:
            raise HTTPException(409, result["conflicts"] or ["EMPTY_CART"])
        s.quote = {
            "confirmation_id": token_urlsafe(24),
            "expires": time() + 180,
            "receipt": result,
            "web": True,
            "grouped": grouped,
        }
        return s.quote


server = FastMCP("Twiggy", stateless_http=True, json_response=True)


def authorized(fn):
    @wraps(fn)
    async def invoke(ctx, *args, **kwargs):
        request = ctx.request_context.request
        token = request.headers["authorization"].split()[1]
        audience = channel(request)

        def transact():
            with store.transaction(token, audience) as s:
                s.request_web = audience == "web"
                return fn(s, *args, **kwargs)

        # FastMCP turns exception messages into client-visible text. Keep
        # database / runtime details out of tool results and off the event loop.
        try:
            return await run_in_threadpool(transact)
        except HTTPException as error:
            detail = error.detail
            if isinstance(detail, dict):
                detail = detail.get("reasons", [])
            if isinstance(detail, list):
                detail = ", ".join(detail)
            raise ValueError(detail or "REQUEST_REJECTED") from None
        except Exception as error:  # noqa: BLE001 - redact all internal errors at the MCP boundary
            logger.error("Tool %s failed (%s)", fn.__name__, type(error).__name__)
            raise RuntimeError("TOOL_TEMPORARILY_UNAVAILABLE") from None

    return invoke


def channel(request):
    # Only the loopback Next.js client sends this header. The public
    # gateway strips it before forwarding any request to the MCP port.
    return "web" if request.headers.get("x-twiggy-client") == "web" else "mcp"


def validate(token, audience):
    with store.database().connection() as db:
        store.owner_for(db, token, audience)


@app.middleware("http")
async def protect_mcp(request, call_next):
    if request.url.path.rstrip("/") == "/mcp":
        parts = request.headers.get("authorization", "").split()
        try:
            if len(parts) != 2 or parts[0].lower() != "bearer":
                raise HTTPException(401)
            await run_in_threadpool(validate, parts[1], channel(request))
        except HTTPException:
            return JSONResponse(
                {"detail": "Unauthorized"},
                status_code=401,
                headers={"Cache-Control": "no-store", "WWW-Authenticate": "Bearer"},
            )
        except PoolTimeout:
            return JSONResponse(
                {"detail": "Service busy"},
                status_code=503,
                headers={"Cache-Control": "no-store", "Retry-After": "5"},
            )
        # Stateless JSON tools have no unsolicited server notifications.
        # Decline the optional SSE subscription after authentication instead of
        # holding an idle connection open until the host terminates it.
        if request.method in {"GET", "HEAD"}:
            return JSONResponse(
                {"detail": "Use POST for MCP requests"},
                status_code=405,
                headers={"Allow": "POST", "Cache-Control": "private, no-store"},
            )
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


class Approval(Input):
    confirmation_id: str
    extra: bool = False


def verify(s, key):
    q = s.quote
    if not q or q["confirmation_id"] != key or time() >= q["expires"]:
        raise HTTPException(409, "PREVIEW_REQUIRED")
    # A pre-upgrade MCP quote may have omitted another kitchen. Require a
    # fresh preview instead of placing a partial order or expanding consent.
    if q.get("web") is False and s.drafts and not q.get("grouped"):
        raise HTTPException(409, "BILL_CHANGED")
    current_bill = basket_snapshot(s) if q.get("grouped") else snapshot(s, s.cart)
    if current_bill != q["receipt"]:
        raise HTTPException(409, "BILL_CHANGED")
    return q


@app.post("/api/decline")
def decline(body: Approval | None = None, s=web_session):
    if body and s.quote and body.confirmation_id != s.quote["confirmation_id"]:
        raise HTTPException(409, "BILL_CHANGED")
    s.quote = None
    return {"ok": True}


@app.post("/api/approve")
def approve(body: Approval, s=web_session, source: Literal["web"] = "web"):
    if s.db.execute(
        "select 1 from orders where owner=%s and quote_id=%s",
        (s.owner, body.confirmation_id),
    ).fetchone():
        return {"second_confirmation": False}
    q = verify(s, body.confirmation_id)
    return record(s, q, body.extra, source)


def record(s, q, extra, source):
    key = q["confirmation_id"]
    high = q["receipt"]["total_paise"] > 200000
    if extra:
        row = s.db.execute(
            """update approvals set extra_at=now() where owner=%s and quote_id=%s
                            and not consumed returning quote_id""",
            (s.owner, key),
        ).fetchone()
        if not row:
            raise HTTPException(409, "FIRST_APPROVAL_REQUIRED")
    else:
        s.db.execute(
            "insert into approvals(quote_id,owner,source) values(%s,%s,%s) on conflict do nothing",
            (key, s.owner, source),
        )
    return {"second_confirmation": high and not extra}


@server.tool(name="search_restaurants")
@authorized
def search(
    ctx: Context,
    query: str = "",
    cuisine: str = "",
    max_eta: int | None = None,
    min_rating: float = 0,
    max_price: int | None = None,
    veg: bool = False,
    explain_servings: StrictInt | None = None,
    include_upcoming: bool = False,
) -> contracts.Restaurants:
    """Find open restaurants with optional price/time bounds. Upcoming menus are for browsing only."""
    instant = now()
    filters = (query, cuisine, min_rating, max_eta, max_price, veg)
    live = matching_menus(ctx, instant, *filters)
    result = {"restaurants": [r for r, _ in live]}
    if include_upcoming and not live:
        opening = next_city_opening(ctx.profile.city, instant)
        if opening:
            # Never imply a current delivery deadline can be met after a wait.
            previews = []
            if not (max_eta or ctx.profile.max_eta):
                previews = [
                    {"restaurant": r, "dishes": priced_menu(rows, ctx.profile)}
                    for r, rows in matching_menus(ctx, opening, *filters)
                ]
            result["upcoming"] = {"opens_at": opening.isoformat(), "menus": previews}
    if explain_servings is not None:
        if not 1 <= explain_servings <= 99:
            raise ValueError("Servings must be between 1 and 99")
        result["availability"] = availability_bounds(
            ctx.profile, ctx.limits, explain_servings, instant
        )
    return result


@server.tool(name="get_menu")
@authorized
def menu(
    ctx: Context,
    restaurant_id: str,
    max_price: int | None = None,
    spice_level: int | None = None,
) -> contracts.Menu:
    """List eligible dishes with single-serving total and estimated delivery."""
    rows = get_menu(restaurant_id, max_price, spice_level, ctx)
    return {"dishes": priced_menu(rows, ctx.profile)}


def priced_menu(rows, profile):
    result = []
    for d in rows:
        b = bill({d["id"]: 1}, profile)
        result.append(
            dict(
                d,
                estimated_minutes=b["estimated_minutes"],
                total_paise=b["total_paise"],
            )
        )
    return result


def mcp_grouped(s, requested: bool) -> bool:
    # Resolve under the same owner lock as the operation. A client may send
    # false by default even when a previous call opted into multiple kitchens.
    return requested or bool(s.drafts)


@server.tool(name="add_to_cart")
@authorized
def add(
    ctx: Context,
    restaurant_id: str,
    dish_id: str,
    quantity: StrictInt,
    version: StrictInt | None = None,
    grouped: StrictBool = False,
) -> contracts.Bill:
    """Add servings. Pass grouped=true to add a second restaurant. Later calls keep the combined cart."""
    if version is not None:
        Revision(version=version).check(ctx)
    return add_to_cart(
        Line(restaurant_id=restaurant_id, dish_id=dish_id, quantity=quantity),
        ctx,
        mcp_grouped(ctx, grouped),
    )


@server.tool(name="view_cart")
@authorized
def cart(ctx: Context, grouped: StrictBool = False) -> contracts.Bill:
    """Read the full bill. An existing multi-restaurant cart always includes all deliveries."""
    return basket_snapshot(ctx) if mcp_grouped(ctx, grouped) else view_cart(ctx)


@server.tool(name="preview_order")
@authorized
def preview(
    ctx: Context, version: StrictInt | None = None, grouped: StrictBool = False
) -> contracts.Quote:
    """Quote the entire cart across all kitchens for 180 seconds. Wait for explicit consent."""
    if version is not None:
        Revision(version=version).check(ctx)
    q = preview_order(ctx, mcp_grouped(ctx, grouped))
    q["web"] = ctx.request_web
    return q


def checkout(s, key, extra):
    db = s.db
    prior = db.execute(
        "select id from orders where owner=%s and quote_id=%s", (s.owner, key)
    ).fetchone()
    if prior:
        return store.advance(db, prior[0], s.owner)
    q = verify(s, key)
    high = q["receipt"]["total_paise"] > 200000
    row = db.execute(
        "select extra_at from approvals where owner=%s and quote_id=%s and not consumed",
        (s.owner, key),
    ).fetchone()
    if not row:
        if s.email or q.get("web"):
            raise HTTPException(409, "APPROVAL_REQUIRED")
        # Evaluation hosts signal first consent by explicitly calling place_order.
        record(s, q, False, "mcp")
        if high:
            return {"second_confirmation": True}
    elif high and not row[0]:
        if not s.email and not q.get("web") and extra:
            record(s, q, True, "mcp")
        else:
            return {"second_confirmation": True}
    db.execute(
        "update approvals set consumed=true where owner=%s and quote_id=%s",
        (s.owner, key),
    )
    order_id = token_urlsafe(12)
    instant = time()
    db.execute(
        "insert into orders values(%s,%s,%s,%s,%s,'PLACED',%s)",
        (order_id, s.owner, key, Jsonb(q["receipt"]), instant, instant + 10),
    )
    store.event(db, order_id, None, "PLACED")
    if q.get("grouped"):
        s.drafts = {}
    else:
        forget_budget_choice(s, q["receipt"]["items"][0]["restaurant_id"])
    s.cart = {}
    if not s.drafts:
        s.limits = {}
    s.version += 1
    s.quote = None
    return store.advance(db, order_id, s.owner)


@server.tool(name="place_order")
@authorized
def place(
    ctx: Context, confirmation_id: str, high_value_approved: StrictBool = False
) -> contracts.PlacementResult:
    """Only after explicit yes to a preview. If second_confirmation is true ask again before retrying with high_value_approved."""
    return checkout(ctx, confirmation_id, high_value_approved)


@server.tool(name="track_order")
@authorized
def track(ctx: Context, order_id: str) -> contracts.Order:
    """Track an owned order."""
    return store.advance(ctx.db, order_id, ctx.owner)


@server.tool(name="cancel_order")
@authorized
def cancel(ctx: Context, order_id: str) -> contracts.Order:
    """Cancel before preparation starts."""
    return store.advance(ctx.db, order_id, ctx.owner, True)


class Placement(Approval):
    pass


@app.get("/api/orders/stream")
async def order_stream(auth: Bearer):
    async def events():
        seen = None
        while True:
            def read():
                with store.database().connection() as db:
                    owner = store.owner_for(db, auth.credentials)
                    rows = db.execute(
                        """select id from orders where owner=%s and status not in ('DELIVERED','CANCELLED')
                           order by created desc limit 20""",
                        (owner,),
                    ).fetchall()
                    active = [store.advance(db, row[0], owner) for row in rows]
                    if active:
                        return active
                    recent = db.execute(
                        """select id from orders where owner=%s
                           order by created desc limit 1""",
                        (owner,),
                    ).fetchone()
                    return [store.advance(db, recent[0], owner)] if recent else []
            try:
                orders = await run_in_threadpool(read)
            except HTTPException:
                return
            payload = _json.dumps({"orders": orders}, default=str)
            if payload != seen:
                seen = payload
                yield f"data: {payload}\n\n"
            else:
                yield ": keepalive\n\n"
            await asyncio.sleep(2)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "private, no-store", "X-Accel-Buffering": "no"},
    )


@app.post("/api/orders")
def submit(body: Placement, s=web_session):
    verify_or_existing = s.db.execute(
        "select 1 from approvals where owner=%s and quote_id=%s",
        (s.owner, body.confirmation_id),
    ).fetchone()
    if not verify_or_existing:
        raise HTTPException(409, "APPROVAL_REQUIRED")
    return checkout(s, body.confirmation_id, body.extra)


@app.get("/api/orders/{key}")
def tracking(key: str, s=web_session):
    return store.advance(s.db, key, s.owner)


@app.post("/api/group/browse")
def group_browse(body: groups.Invite):
    return groups.guest(body, now())


@app.post("/api/group/edit")
def group_edit(body: groups.Edit):
    return groups.guest(body, now())


@app.post("/api/group/name")
def group_name(body: groups.Rename):
    return groups.guest(body, now())


@app.get("/api/group/current")
def group_current(s=web_session):
    row = groups.find(s.db, None, owner=s.owner)
    if not row:
        return None
    cart = basket_items(s)
    return groups.view(row, now(), cart=cart, state=groups.host_state(s, cart))


@app.post("/api/group/create")
def group_create(body: Revision, s=web_session):
    body.check(s)
    return groups.create(s, basket_items(s), now())


@app.post("/api/group/host/{action}")
def group_manage(
    action: Literal["close", "sync", "remove", "import"],
    body: groups.HostAction,
    s=web_session,
):
    row = groups.host_row(s, body)
    city, payload = row[1], row[2]
    if action == "close":
        groups.close(s, body.code, "closed")
        return {"closed": True}
    Revision(version=body.version).check(s)
    if city != s.base.city:
        raise HTTPException(409, "CITY_MISMATCH")
    cart = basket_items(s)
    if action == "import":
        if cart != payload["host"] or groups.is_changed(
            payload, groups.host_state(s, cart)
        ):
            raise HTTPException(409, "HOST_CHANGED")
        if not payload["items"]:
            raise HTTPException(409, "GROUP_EMPTY")
        # Only add friends' servings. The read-only host snapshot is already
        # in the cart. Reprice and enforce the live profile in this transaction.
        for entry in payload["items"]:
            key = entry["dish_id"]
            cart[key] = cart.get(key, 0) + entry["quantity"]
            if cart[key] > 99:
                raise HTTPException(409, "QUANTITY_LIMIT")
        update = CartEdit(
            version=s.version,
            grouped=True,
            items=[
                Line(
                    restaurant_id=dishes[key]["restaurant_id"], dish_id=key, quantity=q
                )
                for key, q in cart.items()
            ],
        )
        result = replace_cart(update, s)
        groups.close(s, body.code, "imported")
        return result
    if action == "sync":
        payload.update(groups.snapshot(s, cart))
        if any(q > 99 for q in groups.totals(payload)[0].values()):
            raise HTTPException(409, "QUANTITY_LIMIT")
    else:
        items = payload["items"]
        target = next((i for i in items if i["id"] == body.line_id), None)
        if not target:
            raise HTTPException(409, "INVALID_LINE")
        items.remove(target)
    groups.save(s.db, row)
    return groups.view(
        row, now(), cart=cart, state=groups.host_state(s, cart)
    )


@app.post("/api/orders/{key}/cancel")
def cancellation(key: str, s=web_session):
    return store.advance(s.db, key, s.owner, True)


async def worker():
    while True:
        try:
            await run_in_threadpool(store.tick)
        except Exception:
            logger.exception("Order worker will retry")
        await asyncio.sleep(2)


@asynccontextmanager
async def lifespan(app):
    await run_in_threadpool(store.database)
    task = asyncio.create_task(worker())
    try:
        async with server.session_manager.run():
            yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


app.router.lifespan_context = lifespan
app.mount("/", server.streamable_http_app())
