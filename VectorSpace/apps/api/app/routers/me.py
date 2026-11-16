"""Who am I — the first call the app makes after login — and the one thing a person sets on themselves."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..access import class_ids
from ..auth import get_current_actor
from ..db import get_db
from ..models import Actor

router = APIRouter(tags=["me"])


class MeResponse(BaseModel):
    id: uuid.UUID
    organisation_id: uuid.UUID
    display_name: str
    role: str
    class_ids: list[uuid.UUID]
    # the editor's "Getting started" tips were already shown to this account
    tutorial_seen: bool


@router.get("/me", response_model=MeResponse)
def me(actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)) -> MeResponse:
    answer = MeResponse(
        id=actor.id,
        organisation_id=actor.organisation_id,
        display_name=actor.display_name,
        role=actor.role,
        class_ids=class_ids(db, actor),
        tutorial_seen=actor.tutorial_seen,
    )
    # the only place that knows a real person just arrived, so this is where "last active" comes from
    actor.last_seen_at = datetime.now(UTC)
    db.commit()
    return answer


@router.post("/me/tutorial-seen", status_code=204, response_model=None)
def mark_tutorial_seen(actor: Actor = Depends(get_current_actor), db: Session = Depends(get_db)) -> Response:
    """The editor's "Getting started" tips were closed: never open them by themselves again for
    this account. Setting it again is harmless, so a retry after a dropped reply is safe."""
    actor.tutorial_seen = True
    db.commit()
    return Response(status_code=204)
