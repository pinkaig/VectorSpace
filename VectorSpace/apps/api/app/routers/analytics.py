"""Assignment analytics: visitor events inside a published museum, and the teacher's views of them."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import can_read, visible_projects
from ..auth import get_current_actor, get_optional_actor
from ..db import get_db
from ..models import Actor, AnalyticsEvent, Project, ProjectVersion

router = APIRouter(prefix="/projects/{project_id}/analytics", tags=["analytics"])


class AnalyticsEventRequest(BaseModel):
    # the id GET /visit/{slug} handed the page; it names the museum, so the page never needs the project id
    session_id: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9-]+$")
    event_type: str = Field(max_length=40)
    payload: dict | None = None


class AnalyticsEventResponse(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    actor_id: uuid.UUID | None
    session_id: str
    event_type: str
    payload: dict | None
    occurred_at: datetime
    created_at: datetime


# ── Assignment analytics: what visitors do inside a published museum ──
# The viewer posts these; the server records "visit" and "session_start" itself (routers/visit.py),
# so a client may not send them. Notification rows are not events and never land here.
VISITOR_EVENTS = {"room_reached", "hotspot_click", "card_opened", "time_spent"}
OPENINGS = ("visit", "session_start")  # the rows routers/visit.py writes when a page opens
MAX_SECONDS = 4 * 60 * 60  # one time_spent report is capped at four hours
MAX_PAYLOAD_CHARS = 1000  # payloads are a room or object id and a number; anything bigger is junk
SESSION_LIFETIME = timedelta(hours=8)  # a page left open longer than a school day stops counting
MAX_EVENTS_PER_SESSION = 500  # one visitor cannot flood a museum's numbers


def _project_or_404(db: Session, project_id: uuid.UUID) -> Project:
    project = db.get(Project, project_id)
    if project is None or project.kind != "project":
        raise HTTPException(status_code=404, detail="Project not found")
    return project


class RecordedResponse(BaseModel):
    recorded: bool


def _check_payload(event_type: str, payload: dict) -> dict:
    if event_type not in VISITOR_EVENTS:
        raise HTTPException(status_code=422, detail=f"event_type must be one of {sorted(VISITOR_EVENTS)}")
    if len(json.dumps(payload)) > MAX_PAYLOAD_CHARS:
        raise HTTPException(status_code=422, detail="payload is too large")
    if event_type == "time_spent":
        seconds = payload.get("seconds")
        if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or seconds < 0:
            raise HTTPException(status_code=422, detail="time_spent needs payload.seconds >= 0")
        return {"seconds": min(float(seconds), MAX_SECONDS), **({"room_id": payload["room_id"]} if isinstance(payload.get("room_id"), str) else {})}
    key = "room_id" if event_type == "room_reached" else "object_id"
    if not isinstance(payload.get(key), str) or not payload[key]:
        raise HTTPException(status_code=422, detail=f"{event_type} needs payload.{key}")
    return {key: payload[key]}  # keep only the one field: nothing else is stored


events_router = APIRouter(prefix="/analytics", tags=["analytics"])


@events_router.post("/events", response_model=RecordedResponse, status_code=202)
def record_event(
    body: AnalyticsEventRequest,
    actor: Actor | None = Depends(get_optional_actor),
    db: Session = Depends(get_db),
) -> RecordedResponse:
    """One thing a visitor did: reached a room, clicked an exhibit, opened a fact card, or spent N seconds.

    The session id must be one GET /visit/{slug} handed out in the last 8 hours: that is the proof the
    sender was let in, and it names the museum. Made-up ids, the owner (who gets none) and museums that
    are no longer published get a 404. The time recorded is the server's, not the sender's.
    """
    missing = HTTPException(status_code=404, detail="Unknown or expired visit")
    now = datetime.now(UTC)
    opening = db.scalar(
        select(AnalyticsEvent)
        .where(
            AnalyticsEvent.session_id == body.session_id,
            AnalyticsEvent.event_type.in_(OPENINGS),
            AnalyticsEvent.occurred_at >= now - SESSION_LIFETIME,
        )
        .limit(1)
    )
    if opening is None:
        raise missing
    project = db.get(Project, opening.project_id)
    if project is None or project.status != "published":
        raise missing
    payload = _check_payload(body.event_type, body.payload or {})
    sent = db.scalar(select(func.count()).where(AnalyticsEvent.session_id == body.session_id)) or 0
    if sent > MAX_EVENTS_PER_SESSION:
        raise HTTPException(status_code=429, detail="Too many events for one visit")
    db.add(AnalyticsEvent(
        project_id=project.id,
        actor_id=opening.actor_id,
        session_id=body.session_id,
        visitor_key=opening.visitor_key,  # from the opening row, never the body
        event_type=body.event_type,
        payload=payload,
        occurred_at=now,
    ))
    db.commit()
    return RecordedResponse(recorded=True)


def _as_response(event: AnalyticsEvent) -> AnalyticsEventResponse:
    return AnalyticsEventResponse(
        id=event.id,
        project_id=event.project_id,
        actor_id=event.actor_id,
        session_id=event.session_id,
        event_type=event.event_type,
        payload=event.payload,
        occurred_at=_utc(event.occurred_at),
        created_at=_utc(event.created_at),
    )


def _teacher_project(db: Session, actor: Actor, project_id: uuid.UUID) -> Project:
    if actor.role == "student":
        raise HTTPException(status_code=403, detail="Only teachers can see results")
    project = _project_or_404(db, project_id)
    if not can_read(db, actor, project):
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@router.get("/events", response_model=list[AnalyticsEventResponse])
def list_events(
    project_id: uuid.UUID,
    limit: int = Query(default=200, ge=1, le=1000),
    actor: Actor = Depends(get_current_actor),
    db: Session = Depends(get_db),
) -> list[AnalyticsEventResponse]:
    """The newest events for one museum, for its teacher (or an admin)."""
    project = _teacher_project(db, actor, project_id)
    query = (
        select(AnalyticsEvent)
        .where(AnalyticsEvent.project_id == project.id)
        .order_by(AnalyticsEvent.occurred_at.desc())
        .limit(limit)
    )
    return [_as_response(event) for event in db.scalars(query)]


class Usage(BaseModel):
    visits: int
    sessions: int  # distinct session ids that sent any in-museum event
    total_seconds: float
    average_seconds: float  # per session that reported time
    reached_second_room_pct: float  # sessions that reached 2+ rooms, as % of sessions (0 when none)
    cards_opened: int
    rooms_reached: dict[str, int]  # room id -> sessions that reached it
    hotspot_clicks: dict[str, int]  # object id -> clicks


class AnalyticsSummary(Usage):
    project_id: uuid.UUID
    names: dict[str, str]  # object and room id -> its name in the museum, for the charts


def _names(db: Session, project_ids) -> dict[str, str]:
    """Object and room names from each museum's latest save. Ids stay the key: names can repeat."""
    names: dict[str, str] = {}
    for project in db.scalars(select(Project).where(Project.id.in_(list(project_ids)))):
        version = db.get(ProjectVersion, project.current_version_id) if project.current_version_id else None
        snapshot = version.content_snapshot.data if version is not None and version.content_snapshot is not None else None
        scenes = snapshot.get("scenes") if isinstance(snapshot, dict) else None
        for scene in scenes if isinstance(scenes, list) else []:
            if not isinstance(scene, dict):
                continue
            if isinstance(scene.get("id"), str) and isinstance(scene.get("name"), str):
                names.setdefault(scene["id"], scene["name"])
            for item in scene.get("objects") or []:
                if isinstance(item, dict) and isinstance(item.get("id"), str) and isinstance(item.get("name"), str):
                    names.setdefault(item["id"], item["name"])
    return names


def _usage(events) -> Usage:
    """The prototype's numbers from one stream of events. "visit" rows come from routers/visit.py."""
    visits = 0
    sessions: set[str] = set()
    timed: dict[str, float] = {}
    rooms: dict[str, set[str]] = {}
    per_session_rooms: dict[str, set[str]] = {}
    clicks: dict[str, int] = {}
    cards = 0
    for event in events:
        payload = event.payload or {}
        if event.event_type == "visit":
            visits += 1
            continue
        if event.event_type == "session_start":
            continue
        sessions.add(event.session_id)
        if event.event_type == "time_spent":
            timed[event.session_id] = timed.get(event.session_id, 0.0) + float(payload.get("seconds", 0))
        elif event.event_type == "room_reached":
            room = str(payload.get("room_id"))
            rooms.setdefault(room, set()).add(event.session_id)
            per_session_rooms.setdefault(event.session_id, set()).add(room)
        elif event.event_type == "hotspot_click":
            key = str(payload.get("object_id"))
            clicks[key] = clicks.get(key, 0) + 1
        elif event.event_type == "card_opened":
            cards += 1
    total = sum(timed.values())
    walked = sum(1 for seen in per_session_rooms.values() if len(seen) >= 2)
    return Usage(
        visits=visits,
        sessions=len(sessions),
        total_seconds=total,
        average_seconds=total / len(timed) if timed else 0.0,
        reached_second_room_pct=round(100 * walked / len(sessions), 1) if sessions else 0.0,
        cards_opened=cards,
        rooms_reached={room: len(seen) for room, seen in rooms.items()},
        hotspot_clicks=clicks,
    )


@router.get("/summary", response_model=AnalyticsSummary)
def get_summary(
    project_id: uuid.UUID,
    days: int | None = Query(default=None, ge=1, le=366),
    actor: Actor = Depends(get_current_actor),
    db: Session = Depends(get_db),
) -> AnalyticsSummary:
    """How one museum was used: visits, time inside, rooms reached, hotspots clicked, cards opened."""
    project = _teacher_project(db, actor, project_id)
    query = select(AnalyticsEvent).where(AnalyticsEvent.project_id == project.id)
    if days is not None:
        query = query.where(AnalyticsEvent.occurred_at >= datetime.now(UTC) - timedelta(days=days))
    events = db.scalars(query)
    return AnalyticsSummary(project_id=project.id, names=_names(db, [project.id]), **_usage(events).model_dump())


# ── Visits for the teacher's Results tab ──
# The visitor's page (routers/visit.py) records one "visit" event each time a published museum is
# opened by anyone but its owner. Clicks, time inside and rooms reached are not recorded yet.

results_router = APIRouter(prefix="/analytics", tags=["analytics"])


class MuseumVisits(BaseModel):
    project_id: uuid.UUID
    visits: int  # in the chosen range
    last_7_days: list[int]  # oldest day first, today last


def _utc(moment: datetime) -> datetime:
    # SQLite hands back naive datetimes; they were stored as UTC
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


@results_router.get("/visits", response_model=list[MuseumVisits])
def museum_visits(
    days: int | None = Query(default=None, ge=1, le=366),
    actor: Actor = Depends(get_current_actor),
    db: Session = Depends(get_db),
) -> list[MuseumVisits]:
    # Visit counts for the published museums this teacher can see, over the last `days` days (or all time).
    if actor.role == "student":
        raise HTTPException(status_code=403, detail="Only teachers can see results")
    readable = visible_projects(db, actor).where(Project.kind == "project", Project.status == "published")
    project_ids = select(readable.subquery().c.id)
    now = datetime.now(UTC)
    today = now.date()
    since = now - timedelta(days=max(days or 0, 7))
    query = select(AnalyticsEvent.project_id, AnalyticsEvent.occurred_at).where(
        AnalyticsEvent.project_id.in_(project_ids), AnalyticsEvent.event_type == "visit"
    )
    if days is not None:
        query = query.where(AnalyticsEvent.occurred_at >= since)
    range_start = now - timedelta(days=days) if days is not None else None
    rows: dict[uuid.UUID, MuseumVisits] = {}
    for project_id, occurred in db.execute(query):
        occurred = _utc(occurred)
        row = rows.setdefault(project_id, MuseumVisits(project_id=project_id, visits=0, last_7_days=[0] * 7))
        if range_start is None or occurred >= range_start:
            row.visits += 1
        back = (today - occurred.date()).days
        if 0 <= back < 7:
            row.last_7_days[6 - back] += 1
    return list(rows.values())


class ClassClicks(BaseModel):
    object_id: str
    name: str  # its name in the museum (the lesson's name when copied from one)
    clicks: int
    museums: int  # how many museums it was clicked in ("Mummy case, in 7 museums")


class ClassUsage(Usage):
    museums: int  # published museums counted
    top_clicks: list[ClassClicks]  # most clicked first, at most 10


@results_router.get("/overview", response_model=ClassUsage)
def class_overview(
    class_id: uuid.UUID | None = Query(default=None),
    # one assignment: the Results page passes the published copies it lists (repeat the parameter)
    project_id: list[uuid.UUID] | None = Query(default=None, max_length=200),
    days: int | None = Query(default=None, ge=1, le=366),
    actor: Actor = Depends(get_current_actor),
    db: Session = Depends(get_db),
) -> ClassUsage:
    """The whole class at once: the Results tiles across every published museum this teacher can see.

    Objects copied from the same lesson keep their ids, so clicks on one lesson object add up across museums.
    """
    if actor.role == "student":
        raise HTTPException(status_code=403, detail="Only teachers can see results")
    readable = visible_projects(db, actor).where(Project.kind == "project", Project.status == "published")
    if class_id is not None:
        readable = readable.where(Project.class_id == class_id)
    if project_id:
        readable = readable.where(Project.id.in_(project_id))  # still only what this teacher can see
    project_ids = list(db.scalars(select(readable.subquery().c.id)))
    query = select(AnalyticsEvent).where(AnalyticsEvent.project_id.in_(project_ids))
    if days is not None:
        query = query.where(AnalyticsEvent.occurred_at >= datetime.now(UTC) - timedelta(days=days))
    events = list(db.scalars(query))
    usage = _usage(events)
    where: dict[str, set[uuid.UUID]] = {}
    for event in events:
        if event.event_type == "hotspot_click":
            where.setdefault(str((event.payload or {}).get("object_id")), set()).add(event.project_id)
    top = sorted(usage.hotspot_clicks.items(), key=lambda item: -item[1])[:10]
    names = _names(db, {event.project_id for event in events if event.event_type == "hotspot_click"})
    return ClassUsage(
        museums=len(project_ids),
        top_clicks=[
            ClassClicks(object_id=key, name=names.get(key, key), clicks=count, museums=len(where.get(key, ())))
            for key, count in top
        ],
        **usage.model_dump(),
    )
