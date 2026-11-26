"""Writing a student notification, in the caller's transaction.

notify() adds one row to the caller's session and never commits: the notification lands in the
same commit as the assign / send-back / approve / remind that caused it, or not at all.

A repeat is skipped by the unique dedupe_key with INSERT ... ON CONFLICT DO NOTHING, so a
double-click writes one row and never fails the request. The insert is spelled per dialect
because Postgres runs in production and SQLite in the tests; both support the clause.

Keys:
    assigned   assigned:{student_project_id}
    sent_back  review:{submission_id}     (one decision per hand-in)
    approved   review:{submission_id}
    reminder   reminder:{student_project_id}:{YYYY-MM-DD}   (at most one a day)

Only students are notified in M3; a call for anyone else writes nothing.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Session

from .models import Actor, Assignment, Notification, Project, Submission

KINDS = ("assigned", "sent_back", "approved", "reminder")


def assigned_key(project: Project) -> str:
    return f"assigned:{project.id}"


def review_key(submission: Submission) -> str:
    return f"review:{submission.id}"


def reminder_key(project: Project, day: date) -> str:
    return f"reminder:{project.id}:{day.isoformat()}"


def notify(
    db: Session,
    recipient: Actor,
    kind: str,
    dedupe_key: str,
    *,
    project: Project | None = None,
    submission: Submission | None = None,
    payload: dict | None = None,
) -> bool:
    """Writes one notification for recipient. True if a row was written, False for a repeat or a non-student."""
    if kind not in KINDS:
        raise ValueError(f"unknown notification kind {kind!r}")
    if recipient.role != "student":
        return False
    insert = postgresql.insert if db.get_bind().dialect.name == "postgresql" else sqlite.insert
    statement = (
        insert(Notification)
        .values(
            id=uuid.uuid4(),
            recipient_actor_id=recipient.id,
            organisation_id=recipient.organisation_id,
            kind=kind,
            project_id=project.id if project is not None else None,
            submission_id=submission.id if submission is not None else None,
            payload=payload or {},
            dedupe_key=dedupe_key,
        )
        .on_conflict_do_nothing(index_elements=["dedupe_key"])
        # a skipped repeat returns no row; rowcount is not reliable for this on every driver
        .returning(Notification.id)
    )
    # the session's pending changes (the copy, the submission) go first, so their foreign keys exist
    db.flush()
    return db.execute(statement).scalar() is not None


RETENTION_DAYS = 90


def prune(db: Session, days: int = RETENTION_DAYS, *, apply: bool = False, now: datetime | None = None) -> int:
    """Notifications older than `days`, seen or not: counted, and deleted only when apply is True.

    Used by scripts/prune_notifications.py, run by hand; there is no scheduled job yet. Commits
    only when it deletes.
    """
    cutoff = (now or datetime.now(UTC)) - timedelta(days=days)
    old = Notification.created_at < cutoff
    count = db.scalar(select(func.count()).select_from(Notification).where(old)) or 0
    if apply and count:
        db.execute(delete(Notification).where(old))
        db.commit()
    return count


def project_payload(db: Session, copy: Project, teacher: Actor) -> dict:
    """The words every notification about a student's copy carries: its title, who did it, and when it is due."""
    assignment = db.get(Assignment, copy.assignment_id) if copy.assignment_id else None
    due = assignment.due_at.isoformat() if assignment is not None and assignment.due_at else None
    return {"title": copy.name, "teacher": teacher.display_name, "due": due}


def notify_assigned(db: Session, copy: Project, student: Actor, teacher: Actor) -> bool:
    """A teacher gave student this copy (assign or assign-class). Call after copy.assignment_id is set."""
    return notify(db, student, "assigned", assigned_key(copy), project=copy, payload=project_payload(db, copy, teacher))


def notify_review(db: Session, copy: Project, submission: Submission, teacher: Actor) -> bool:
    """The teacher approved or sent back this hand-in; kind follows submission.status."""
    student = db.get(Actor, copy.created_by_id)
    if student is None:
        return False
    payload = {**project_payload(db, copy, teacher), "grade": submission.grade, "comment": submission.comment}
    if submission.status == "approved":
        payload["slug"] = copy.slug  # the share link, /visit/{slug}, as the editor's share pop-up builds it
    return notify(db, student, submission.status, review_key(submission), project=copy, submission=submission,
                  payload=payload)
