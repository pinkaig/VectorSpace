"""The visitor's page: a published project opened from its share link (#/visit/<slug>).

Who may open it is what the student chose in "Who can visit?" on the hand-in the teacher
approved (submissions.share_with):
  public, unlisted  anyone, signed in or not
  sign_in_only      signed in, in the same school, and in the project's class (or able to read
                    it anyway: its owner, the class teacher, an admin)
A project published without a hand-in (a teacher's own) has no choice on record, so it is
treated as sign_in_only. A project handed in and waiting for the teacher is a 409 ("waiting
for approval"), but only to a visitor its choice would let in. Anything else not published,
or not visible to this visitor, is a 404, so a link does not confirm that a draft exists.

Visitors see the save the teacher approved (the approved hand-in's version), not the student's
latest one: edits after approval are a draft until the teacher approves them as an update. A
project published without a hand-in (a teacher's own) shows its latest save.

The answer carries the scene and only what the page shows about who made it: the student's
first name, the class and the school. Uploaded media still needs a sign-in to load.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..access import can_read, class_ids
from ..auth import get_optional_actor
from ..db import get_db
from ..models import (
    Actor,
    AnalyticsEvent,
    Classroom,
    Organisation,
    Project,
    ProjectVersion,
    Submission,
)

router = APIRouter(prefix="/visit", tags=["visit"])

OPEN_TO_ANYONE = {"public", "unlisted"}


class VisitResponse(BaseModel):
    title: str
    student_name: str  # first name only
    class_name: str | None
    school_name: str
    share_with: str
    data: dict[str, Any]
    # the project's id, only to its owner: their page shows "Edit my project" and "Back to my
    # projects"; anyone else gets None, so the link reveals nothing more
    own_project_id: uuid.UUID | None = None
    # the id this page sends with its analytics events (routers/analytics.py); the server finds the
    # museum from it, so the page never needs the project's id. Empty for the owner: not counted.
    session_id: str = ""


def _newest_hand_in(db: Session, project: Project, status: str | None = None) -> Submission | None:
    query = select(Submission).where(Submission.project_id == project.id)
    if status is not None:
        query = query.where(Submission.status == status)
    return db.scalar(query.order_by(Submission.submitted_at.desc()).limit(1))


def _may_visit(db: Session, visitor: Actor, project: Project) -> bool:
    if visitor.organisation_id != project.organisation_id:
        return False
    return (project.class_id is not None and project.class_id in class_ids(db, visitor)) or can_read(db, visitor, project)


def _let_in(db: Session, visitor: Actor | None, project: Project, share_with: str, missing: HTTPException) -> None:
    """Raises unless share_with lets this visitor in: 401 to sign in first, else the 404."""
    if share_with in OPEN_TO_ANYONE:
        return
    if visitor is None:
        raise HTTPException(status_code=401, detail="Sign in to visit this project")
    if not _may_visit(db, visitor, project):
        raise missing


# A visit, as web analytics counts one: it ends after 30 minutes with nothing from that visitor
# (no event at all, so a visitor still walking around, or whose page sends its time every minute,
# is still on the same visit). Coming back after that is a new visit.
#
# Who "that visitor" is: their account when signed in; otherwise the random id their browser keeps
# (?visitor=, src/analytics/visitorId.ts), so 30 devices on one school network are 30 visitors.
# A browser that cannot keep the id (storage blocked) sends none: signed-out visitors without one
# can't be told apart, so only an immediate reload (the page asking twice) is left out for them.
SAME_VISIT = timedelta(minutes=30)
SAME_VISIT_UNKNOWN = timedelta(seconds=10)
VISITOR_KEY = re.compile(r"^[A-Za-z0-9-]{16,64}$")


def visitor_key_from(raw: str | None) -> str | None:
    """The browser's id if it looks like one; anything else is ignored, never refused: a visit must open."""
    return raw if raw and VISITOR_KEY.match(raw) else None


def _just_counted(db: Session, project: Project, visitor: Actor | None, key: str | None) -> bool:
    now = datetime.now(UTC)
    query = select(AnalyticsEvent.id).where(AnalyticsEvent.project_id == project.id)
    if visitor is not None:
        query = query.where(AnalyticsEvent.actor_id == visitor.id, AnalyticsEvent.occurred_at >= now - SAME_VISIT)
    elif key is not None:
        query = query.where(AnalyticsEvent.visitor_key == key, AnalyticsEvent.occurred_at >= now - SAME_VISIT)
    else:
        query = query.where(
            AnalyticsEvent.actor_id.is_(None),
            AnalyticsEvent.visitor_key.is_(None),
            AnalyticsEvent.event_type == "visit",
            AnalyticsEvent.occurred_at >= now - SAME_VISIT_UNKNOWN,
        )
    return db.scalar(query.limit(1)) is not None


@router.get("/{slug}", response_model=VisitResponse)
def visit(
    slug: str,
    visitor_id: str | None = Query(None, alias="visitor", description="The random id this browser keeps for analytics; ignored unless 16-64 letters, digits or dashes"),
    visitor: Actor | None = Depends(get_optional_actor),
    db: Session = Depends(get_db),
) -> VisitResponse:
    missing = HTTPException(status_code=404, detail="This project isn't open to visitors")
    project = db.scalar(select(Project).where(Project.slug == slug, Project.kind == "project").limit(1))
    if project is None or project.current_version_id is None:
        raise missing
    if project.status != "published":
        # handed in and not yet approved: say so, to whoever the student's choice lets in
        waiting = _newest_hand_in(db, project)
        if project.status != "draft" or waiting is None or waiting.status != "waiting":
            raise missing
        _let_in(db, visitor, project, waiting.share_with or "sign_in_only", missing)
        raise HTTPException(status_code=409, detail="Waiting for the teacher to approve this project")
    approved = _newest_hand_in(db, project, "approved")
    share_with = (approved.share_with if approved else None) or "sign_in_only"
    _let_in(db, visitor, project, share_with, missing)

    # the approved save; a teacher's own project (no hand-in) shows its latest
    version_id = approved.version_id if approved and approved.version_id else project.current_version_id
    version = db.get(ProjectVersion, version_id)
    if version is None or version.content_snapshot is None:
        raise missing
    # one visit for the teacher's Results, unless it is the student looking at their own museum.
    # A reload inside the same-visit window still gets its own session ("session_start", not a visit),
    # so its clicks and time count without counting the visit twice.
    session_id = ""
    if visitor is None or visitor.id != project.created_by_id:
        session_id = str(uuid.uuid4())
        key = visitor_key_from(visitor_id)
        db.add(AnalyticsEvent(
            project_id=project.id,
            actor_id=visitor.id if visitor else None,
            session_id=session_id,
            visitor_key=key,
            event_type="session_start" if _just_counted(db, project, visitor, key) else "visit",
            occurred_at=datetime.now(UTC),
        ))
        db.commit()
    student = db.get(Actor, project.created_by_id)
    school = db.get(Organisation, project.organisation_id)
    classroom = db.get(Classroom, project.class_id) if project.class_id else None
    return VisitResponse(
        title=project.name,
        student_name=student.display_name.split(" ")[0] if student else "",
        class_name=classroom.name if classroom else None,
        school_name=school.name if school else "",
        share_with=share_with,
        data=version.content_snapshot.data,
        own_project_id=project.id if visitor is not None and visitor.id == project.created_by_id else None,
        session_id=session_id,
    )
