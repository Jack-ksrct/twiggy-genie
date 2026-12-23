"""Saved transcripts are display-only. They never restore cart or checkout state."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import Field

from . import store
from .commerce import Input, restaurants

router = APIRouter(prefix="/api/chat")
hours_by_name = {
    r["name"]: r["open_hours"] if r["is_open"] else None for r in restaurants.values()
}
Key = Annotated[str, Field(pattern=r"^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$")]


class Page(Input):
    before: int | None = Field(default=None, gt=0, le=2**53 - 1)


class History(Page):
    query: str = Field(default="", max_length=100, pattern=r"^[^\x00]*$")


class Thread(Input):
    id: Key


class ReadThread(Thread, Page):
    pass


class Message(Input):
    id: Key
    author: Literal["user", "genie"]
    text: str = Field(min_length=1, max_length=2000, pattern=r"^[^\x00]+$")
    details: str = Field(default="", max_length=4000, pattern=r"^[^\x00]*$")


class Append(Thread):
    create: bool = False
    messages: list[Message] = Field(min_length=1, max_length=4)


def web_owner(auth: Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())]):
    with store.database().connection() as db:
        yield db, store.owner_for(db, auth.credentials)


Account = Annotated[tuple, Depends(web_owner, scope="function")]


@router.post("/list")
def recent(body: History, account: Account):
    db, owner = account
    query = body.query.strip()
    rows = db.execute(
        """select id, title, updated_at, last_seq from chat_threads t
           where owner=%s and last_seq < %s and (%s = '' or exists (
               select 1 from chat_messages m where m.thread_id=t.id
               and strpos(lower(m.body || ' ' || m.details), lower(%s)) > 0
           )) order by last_seq desc limit 31""",
        (owner, body.before or 2**53, query, query),
    ).fetchall()
    return {
        "threads": [
            {"id": key, "title": title or "Meal preferences", "updated": updated}
            for key, title, updated, _ in rows[:30]
        ],
        "before": rows[29][3] if len(rows) > 30 else None,
    }


@router.post("/read")
def read(body: ReadThread, account: Account):
    db, owner = account
    if not db.execute(
        "select 1 from chat_threads where owner=%s and id=%s for share",
        (owner, body.id),
    ).fetchone():
        raise HTTPException(404, "CHAT_NOT_FOUND")
    rows = db.execute(
        """select seq, author, body, details from chat_messages
           where thread_id=%s and seq < %s order by seq desc limit 61""",
        (body.id, body.before or 2**53),
    ).fetchall()
    # Resolve current schedules even for transcripts saved before hours existed.
    names = {
        parts[1]
        for _, author, _, details in rows[:60]
        if author == "genie" and details
        for line in details.splitlines()
        if len(parts := line.split(" · ")) == 3 and parts[1] in hours_by_name
    }
    return {
        "hours": {name: hours_by_name[name] for name in names},
        "messages": [
            {"author": author, "text": text, "details": details}
            for _, author, text, details in reversed(rows[:60])
        ],
        "before": rows[59][0] if len(rows) > 60 else None,
    }


@router.post("/append")
def append(body: Append, account: Account):
    db, owner = account
    if body.create:
        db.execute(
            "insert into chat_threads(id,owner) values(%s,%s) on conflict do nothing",
            (body.id, owner),
        )
    if not db.execute(
        "select 1 from chat_threads where owner=%s and id=%s for update",
        (owner, body.id),
    ).fetchone():
        raise HTTPException(404, "CHAT_NOT_FOUND")
    # A lost response can be retried without duplicating or reordering a turn.
    latest = title = None
    for message in body.messages:
        row = db.execute(
            """insert into chat_messages(thread_id,message_id,author,body,details)
               values(%s,%s,%s,%s,%s) on conflict(thread_id,message_id)
               do nothing returning seq""",
            (body.id, message.id, message.author, message.text, message.details),
        ).fetchone()
        if row:
            latest = row[0]
            if message.author == "user" and not title:
                title = " ".join(message.text.split())[:100] or None
    if latest:
        db.execute(
            """update chat_threads set title=coalesce(title,%s), last_seq=%s,
               updated_at=clock_timestamp() where owner=%s and id=%s""",
            (title, latest, owner, body.id),
        )
    return {"ok": True}


@router.post("/delete")
def delete(body: Thread, account: Account):
    db, owner = account
    if not db.execute(
        "delete from chat_threads where owner=%s and id=%s returning id",
        (owner, body.id),
    ).fetchone():
        raise HTTPException(404, "CHAT_NOT_FOUND")
    return {"ok": True}
