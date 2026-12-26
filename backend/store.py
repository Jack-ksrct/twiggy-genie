import hashlib
import hmac
import os
import re
import secrets
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from secrets import token_urlsafe
from threading import BoundedSemaphore
from time import time
from unicodedata import category

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import HTTPException
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from .commerce import Profile, exclusions

SCHEMA = """
create table if not exists accounts(
 id text primary key, email text unique, password_hash text,
 profile jsonb not null, constraints_json jsonb not null default '{}',
 cart jsonb not null default '{}', version bigint not null default 0,
 active_quote jsonb, check((email is null)=(password_hash is null)));
create table if not exists tokens(
 digest text primary key, owner text references accounts not null,
 expires timestamptz not null);
alter table accounts add column if not exists recovery_digest text;
alter table accounts add column if not exists created_at timestamptz not null default now();
alter table accounts add column if not exists saved_drafts jsonb not null default '{}';
alter table accounts add column if not exists cart_line_order text[] not null default '{}';
create index if not exists guest_retention_idx on accounts(created_at) where email is null;
create index if not exists token_owner_idx on tokens(owner);
create table if not exists auth_windows(
 identity_digest text primary key, until_at timestamptz not null,
 attempts integer not null check (attempts>0));
create index if not exists auth_window_expiry on auth_windows(until_at);
create table if not exists orders(
 id text primary key, owner text references accounts not null, quote_id text unique not null,
 receipt jsonb not null, created double precision not null, status text not null,
 next_due double precision);
create index if not exists due_idx on orders(next_due);
create index if not exists owner_idx on orders(owner, created desc);
create table if not exists chat_threads(
 id uuid primary key, owner text not null references accounts on delete cascade,
 title text, updated_at timestamptz not null default now(),
 last_seq bigint not null default 0);
create index if not exists chat_recent_idx on chat_threads(owner, last_seq desc);
create table if not exists chat_messages(
 thread_id uuid not null references chat_threads on delete cascade,
 message_id uuid not null, seq bigserial primary key,
 author text not null check (author in ('user','genie')),
 body text not null, details text not null,
 unique(thread_id, message_id));
create index if not exists chat_messages_idx on chat_messages(thread_id, seq desc);
create table if not exists approvals(
 quote_id text primary key, owner text not null references accounts, source text not null,
 approved_at timestamptz default now(), extra_at timestamptz, consumed boolean default false);
create table if not exists order_events(
 order_id text references orders, seq int, previous text, status text not null,
 occurred timestamptz default now(), primary key(order_id,seq));
create table if not exists group_shares(
 code text primary key, owner text not null references accounts on delete cascade,
 city text not null, payload jsonb not null, created_at timestamptz not null default now(),
 expires_at timestamptz not null);
create index if not exists group_share_expiry_idx on group_shares(expires_at);
create index if not exists group_share_owner_idx on group_shares(owner, created_at desc);

"""
CENTRES = {
    "Bengaluru": (12.9716, 77.5946),
    "Mumbai": (19.076, 72.8777),
    "Delhi": (28.6139, 77.209),
    "Hyderabad": (17.385, 78.4867),
    "Chennai": (13.0827, 80.2707),
    "Pune": (18.5204, 73.8567),
}
hasher = PasswordHasher()
password_slots = BoundedSemaphore(2)
dummy = hasher.hash(token_urlsafe())
pool = None


def database():
    global pool
    if pool is None:
        url = os.getenv("DATABASE_URL")
        if not url:
            pwd = (
                (Path(__file__).resolve().parents[1] / "runtime/private/app")
                .read_text()
                .strip()
            )
            name = os.getenv("TWIGGY_DB", "twiggy")
            if name not in ("twiggy", "twiggy_test", "twiggy_eval"):
                raise RuntimeError("Invalid local database")
            url = f"postgresql://twiggy:{pwd}@127.0.0.1:55432/{name}"
        candidate = ConnectionPool(url, min_size=1, max_size=12, timeout=6, open=True)
        try:
            with candidate.connection() as db:
                # Several containers can start against the same fresh database.
                db.execute("select pg_advisory_xact_lock(hashtext('twiggy.schema'))")
                db.execute(SCHEMA)
        except Exception:
            candidate.close()
            raise
        pool = candidate
    return pool


def effective_profile(base, limits):
    """Combine saved profile constraints with temporary chat filters."""
    p = base.model_copy(deep=True)
    p.allergens = sorted(set(p.allergens + limits.get("avoid", [])))
    diets = ["all", "nonveg", "eggetarian", "veg", "jain"]
    if p.diet != "nonveg":
        p.diet = max([p.diet, limits.get("diet", "all")], key=diets.index)
    eta = limits.get("eta")
    if eta:
        p.max_eta = min(p.max_eta or eta, eta)
    return p


def clean(profile):
    profile.address = profile.address.strip()
    if not profile.address:
        raise HTTPException(422, "Delivery address is required")
    if (profile.lat is None) != (profile.lng is None):
        raise HTTPException(422, "Supply both lat and lng")
    if profile.lat is None:
        profile.lat, profile.lng = CENTRES[profile.city]
    else:
        center_lat, center_lng = CENTRES[profile.city]
        if (
            abs(profile.lat - center_lat) > 0.5
            or abs(profile.lng - center_lng) > 0.5
        ):
            raise HTTPException(422, "Coordinates outside the delivery city")
    try:
        profile.allergens = sorted(exclusions(profile.allergens))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return profile


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def recovery_code():
    """A high-entropy single-use code shown once at signup and after a reset."""
    raw = secrets.token_hex(8).upper()
    return '-'.join(raw[i : i + 4] for i in range(0, len(raw), 4))


def recovery_digest(code):
    return digest(re.sub(r'[\s-]+', '', code).upper())


def valid_password(value):
    kinds = {category(char) for char in value}
    return (
        8 <= len(value) <= 256
        and {"Lu", "Ll", "Nd"} <= kinds
        and any(kind[0] in {"P", "S"} for kind in kinds)
    )


def reset_password(email, code, password):
    """Atomic password reset using the single-use recovery code."""
    reserve_login(email)
    supplied = recovery_digest(code)
    with database().connection() as db:
        row = db.execute(
            "select id,recovery_digest from accounts where email=%s", (email,)
        ).fetchone()
    expected = row[1] if row and row[1] else recovery_digest(recovery_code())
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(401, "Invalid email or recovery code")
    if not valid_password(password):
        raise HTTPException(422, "Password requirements not met")
    new_code = recovery_code()
    with password_slots:
        password_hash = hasher.hash(password)
    with database().connection() as db:
        updated = db.execute(
            """update accounts set password_hash=%s, recovery_digest=%s
               where id=%s and recovery_digest=%s returning id""",
            (password_hash, recovery_digest(new_code), row[0], expected),
        ).fetchone()
        if not updated:
            raise HTTPException(401, "Invalid email or recovery code")
        # A password reset ends every existing session on the account.
        db.execute("delete from tokens where owner=%s", (row[0],))
        db.execute(
            "delete from auth_windows where identity_digest=%s", (digest(email),)
        )
        return {**issue(db, row[0], "web"), "recoveryCode": new_code}


def issue(db, owner, audience="web"):
    # The digest covers both the channel and random value. A prefix alone
    # never grants access, and pre-upgrade unscoped sessions fail closed.
    token = audience + "_" + token_urlsafe(32)
    db.execute(
        "insert into tokens values(%s,%s,now()+interval '12 hours')",
        (digest(token), owner),
    )
    return {"token": token}


def reserve_login(email):
    """Commit the attempt independently of the eventual credential check."""
    with database().connection() as db:
        db.execute("delete from auth_windows where until_at <= now()")
        row = db.execute(
            """insert into auth_windows values (%s, now()+interval '1 minute', 1)
               on conflict(identity_digest) do update set attempts=auth_windows.attempts+1
               where auth_windows.attempts < 8 returning attempts""",
            (digest(email),),
        ).fetchone()
    if not row:
        raise HTTPException(429, "Please wait a minute before trying again")


def keep_guest_chats(db, owner, guest):
    """Consume the previous guest session in the same transaction as sign-in."""
    if not guest:
        return
    row = (
        db.execute(
            """delete from tokens t using accounts a
           where t.digest=%s and t.expires>clock_timestamp()
             and a.id=t.owner and a.email is null
           returning t.owner""",
            (digest(guest),),
        ).fetchone()
        if guest.startswith("web_")
        else None
    )
    if not row:
        raise HTTPException(409, "GUEST_SESSION_CHANGED")
    db.execute("update chat_threads set owner=%s where owner=%s", (owner, row[0]))


def create(profile, email=None, password=None, *, audience="web", guest=None):
    if audience == "web" and not (email and password):
        raise HTTPException(403, "SIGN_IN_REQUIRED")
    owner = token_urlsafe(20)
    clean(profile)
    password_hash = None
    if password:
        with password_slots:
            password_hash = hasher.hash(password)
    code = recovery_code() if email and audience == "web" else None
    try:
        with database().connection() as db:
            db.execute(
                """insert into accounts(id,email,password_hash,profile,recovery_digest)
                   values(%s,%s,%s,%s,%s)""",
                (
                    owner,
                    email,
                    password_hash,
                    Jsonb(profile.model_dump()),
                    recovery_digest(code) if code else None,
                ),
            )
            if email and audience == "web":
                keep_guest_chats(db, owner, guest)
            result = issue(db, owner, audience)
            if code:
                result["recoveryCode"] = code
            return result
    except UniqueViolation:
        raise HTTPException(409, "Account already exists")


def login(email, password, *, guest=None):
    reserve_login(email)
    with database().connection() as db:
        row = db.execute(
            "select id,password_hash from accounts where email=%s", (email,)
        ).fetchone()
    try:
        with password_slots:
            hasher.verify(row[1] if row else dummy, password)
    except VerificationError:
        raise HTTPException(401, "Invalid email or password") from None
    if not row:
        raise HTTPException(401, "Invalid email or password")
    with database().connection() as db:
        keep_guest_chats(db, row[0], guest)
        db.execute(
            "delete from auth_windows where identity_digest=%s", (digest(email),)
        )
        return issue(db, row[0])


@dataclass
class Session:
    db: object
    owner: str
    email: str | None
    base: Profile
    limits: dict
    cart: dict
    version: int
    quote: dict | None
    drafts: dict = field(default_factory=dict)
    expires: float = 0

    @property
    def profile(self):
        return effective_profile(self.base, self.limits)


def session_for(db, token, audience="web"):
    if not token.startswith(audience + "_"):
        raise HTTPException(401, "Invalid or expired token")
    row = db.execute(
        """select t.owner, t.expires, a.email is not null
           from tokens t join accounts a on a.id=t.owner
           where t.digest=%s and t.expires>clock_timestamp() for share of t""",
        (digest(token),),
    ).fetchone()
    if not row:
        raise HTTPException(401, "Invalid or expired token")
    # Old guest tokens are still eligible for one-time history import at login.
    # They cannot authorize a web request, even during the upgrade window.
    if audience == "web" and not row[2]:
        raise HTTPException(403, "SIGN_IN_REQUIRED")
    return row[0], row[1].timestamp()


def owner_for(db, token, audience="web"):
    return session_for(db, token, audience)[0]


@contextmanager
def transaction(token, audience="web"):
    with database().connection() as db:
        owner, expires = session_for(db, token, audience)
        email, profile, limits, cart, version, quote, drafts, line_order = db.execute(
            """select email,profile,constraints_json,cart,version,active_quote,
                      saved_drafts,cart_line_order from accounts where id=%s for update""",
            (owner,),
        ).fetchone()
        # JSONB object keys have no insertion order. Dish IDs are unique across
        # restaurants, so one ordered list covers both active and saved carts.
        # Existing carts without metadata keep the order in which we found them.
        if line_order:
            positions = {key: i for i, key in enumerate(line_order)}

            def ordered(items):
                keys = sorted(items, key=lambda k: positions.get(k, len(line_order)))
                return {key: items[key] for key in keys}

            cart = ordered(cart)
            # Preserve restaurant order too. JSONB would otherwise reorder groups
            # between an edit and a reload of the same combined bill.
            drafts = {
                key: ordered(items)
                for key, items in sorted(
                    drafts.items(),
                    key=lambda pair: min(
                        (positions.get(k, len(line_order)) for k in pair[1]),
                        default=len(line_order),
                    ),
                )
            }
        s = Session(
            db,
            owner,
            email,
            Profile(**profile),
            limits,
            cart,
            version,
            quote,
            drafts,
            expires,
        )
        yield s
        db.execute(
            """update accounts set profile=%s,constraints_json=%s,cart=%s,version=%s,
                      active_quote=%s,saved_drafts=%s,cart_line_order=%s where id=%s""",
            (
                Jsonb(s.base.model_dump()),
                Jsonb(s.limits),
                Jsonb(s.cart),
                s.version,
                Jsonb(s.quote) if s.quote else None,
                Jsonb(s.drafts),
                [key for items in (s.cart, *s.drafts.values()) for key in items],
                owner,
            ),
        )


STATES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]


def event(db, key, old, new):
    db.execute(
        """insert into order_events(order_id,seq,previous,status)
                  select %s,coalesce(max(seq),0)+1,%s,%s from order_events where order_id=%s""",
        (key, old, new, key),
    )


def advance(db, key, owner=None, cancel=False):
    row = db.execute(
        """select owner,receipt,created,status,quote_id from orders
                     where id=%s and (%s::text is null or owner=%s) for update""",
        (key, owner, owner),
    ).fetchone()
    if not row:
        raise HTTPException(404, "ORDER_NOT_FOUND")
    _, receipt, created, state, qid = row
    duration = max(90, (receipt["estimated_minutes"] or 30) * 60)
    due = [created + x for x in (10, 30, duration * 0.65, duration)]
    instant = time()
    original = state
    while state in STATES[:-1] and due[STATES.index(state)] <= instant:
        new = STATES[STATES.index(state) + 1]
        event(db, key, state, new)
        state = new
    if cancel and state != "CANCELLED":
        if state not in STATES[:2]:
            raise HTTPException(409, "TOO_LATE_TO_CANCEL")
        event(db, key, state, "CANCELLED")
        state = "CANCELLED"
    if original != state:
        db.execute(
            "update orders set status=%s,next_due=%s where id=%s",
            (state, due[STATES.index(state)] if state in STATES[:-1] else None, key),
        )
    from math import ceil

    return {
        "order_id": key,
        "confirmation_id": qid,
        "receipt": receipt,
        "created": created,
        "status": state,
        "cancelled": state == "CANCELLED",
        "remaining_minutes": 0
        if state == "CANCELLED"
        else max(0, ceil((created + duration - instant) / 60)),
    }


def purge_expired_guests(db):
    owners = [
        row[0]
        for row in db.execute("""
        select id from accounts a
        where email is null and created_at <= now() - interval '24 hours'
          and not exists (select 1 from tokens where owner=a.id and expires > now())
          and not exists (select 1 from orders where owner=a.id and next_due is not null)
        order by created_at limit 50 for update of a skip locked
    """).fetchall()
    ]
    if owners:
        db.execute(
            "delete from order_events where order_id in (select id from orders where owner=any(%s))",
            (owners,),
        )
        db.execute("delete from orders where owner=any(%s)", (owners,))
        db.execute("delete from approvals where owner=any(%s)", (owners,))
        db.execute("delete from tokens where owner=any(%s)", (owners,))
        db.execute("delete from accounts where id=any(%s)", (owners,))


def tick():
    with database().connection() as db:
        for (key,) in db.execute(
            "select id from orders where next_due<=%s order by next_due limit 50 for update skip locked",
            (time(),),
        ).fetchall():
            advance(db, key)
    with database().connection() as db:
        db.execute("delete from group_shares where expires_at <= now()")
        purge_expired_guests(db)
