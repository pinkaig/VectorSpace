"""Who am I — the first call the app makes after login — the one thing a person sets on
themselves (tutorial seen, rooms "New" badge seen), and my notifications.

The notification feed only ever returns the caller's own rows inside their own school: a row
can carry a grade, which only the student, their teacher and staff may see. Only students get
notifications in M3, so a teacher or admin reads an empty feed rather than an error.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..access import class_ids
from ..auth import get_current_actor
from ..db import get_db
from ..models import Actor, Notification

router = APIRouter(tags=["me"])


class MeResponse(BaseModel):
    id: uuid.UUID
    organisation_id: uuid.UUID
    display_name: str
    role: str
    class_ids: list[uuid.UUID]
    # the editor's "Getting started" tips were already shown to this account
    tutorial_seen: bool
    # the rooms button's "New" badge was already pressed
    rooms_new_seen: bool


@router.get("/me", response_model=MeResponse)
def me(actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)) -> MeResponse:
    answer = MeResponse(
        id=actor.id,
        organisation_id=actor.organisation_id,
        display_name=actor.display_name,
        role=actor.role,
        class_ids=class_ids(db, actor),
        tutorial_seen=actor.tutorial_seen,
        rooms_new_seen=actor.rooms_new_seen,
    )
    # the only place that knows a real person just arrived, so this is where "last active" comes from
    actor.last_seen_at = datetime.now(UTC)
    db.commit()
    return answer


class NotificationItem(BaseModel):
    id: uuid.UUID
    kind: str
    project_id: uuid.UUID | None
    submission_id: uuid.UUID | None
    # the words as they were when it happened: title, teacher, due, and for a review grade and comment
    payload: dict
    created_at: datetime
    seen_at: datetime | None
    read_at: datetime | None


class NotificationFeed(BaseModel):
    items: list[NotificationItem]
    # unseen across all of the caller's notifications, not only the ones returned
    unseen: int


def _mine(actor: Actor):
    """The caller's own rows, inside their own school."""
    return (Notification.recipient_actor_id == actor.id, Notification.organisation_id == actor.organisation_id)


def _item(row: Notification) -> NotificationItem:
    return NotificationItem(
        id=row.id, kind=row.kind, project_id=row.project_id, submission_id=row.submission_id,
        payload=row.payload, created_at=row.created_at, seen_at=row.seen_at, read_at=row.read_at,
    )


@router.get("/me/notifications", response_model=NotificationFeed)
def my_notifications(
    limit: int = Query(20, ge=1, le=50),
    actor: Actor = Depends(get_current_actor),
    db: Session = Depends(get_db),
) -> NotificationFeed:
    if actor.role != "student":
        return NotificationFeed(items=[], unseen=0)
    rows = db.scalars(
        select(Notification).where(*_mine(actor)).order_by(Notification.created_at.desc(), Notification.id).limit(limit)
    ).all()
    unseen = db.scalar(select(func.count()).select_from(Notification).where(*_mine(actor), Notification.seen_at.is_(None)))
    return NotificationFeed(items=[_item(row) for row in rows], unseen=unseen or 0)


@router.post("/me/notifications/seen", status_code=204, response_model=None)
def mark_notifications_seen(actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)) -> Response:
    """The student opened the bell: everything they have is seen, so the red dot clears."""
    db.execute(
        update(Notification).where(*_mine(actor), Notification.seen_at.is_(None)).values(seen_at=datetime.now(UTC))
    )
    db.commit()
    return Response(status_code=204)


@router.post("/me/notifications/{notification_id}/read", response_model=NotificationItem)
def mark_notification_read(
    notification_id: uuid.UUID, actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)
) -> NotificationItem:
    """The student opened this item's pop-up: it is read (and seen), so its banner clears."""
    row = db.scalar(select(Notification).where(Notification.id == notification_id, *_mine(actor)))
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    now = datetime.now(UTC)
    row.read_at = row.read_at or now
    row.seen_at = row.seen_at or now
    db.commit()
    return _item(row)


@router.post("/me/tutorial-seen", status_code=204, response_model=None)
def mark_tutorial_seen(actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)) -> Response:
    """The editor's "Getting started" tips were closed: never open them by themselves again for
    this account. Setting it again is harmless, so a retry after a dropped reply is safe."""
    actor.tutorial_seen = True
    db.commit()
    return Response(status_code=204)


@router.post("/me/rooms-new-seen", status_code=204, response_model=None)
def mark_rooms_new_seen(actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)) -> Response:
    """The rooms button was pressed: stop showing its "New" badge. Safe to call twice."""
    actor.rooms_new_seen = True
    db.commit()
    return Response(status_code=204)
