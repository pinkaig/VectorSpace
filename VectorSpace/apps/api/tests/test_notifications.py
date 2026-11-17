"""Student notifications: the feed, seen and read, and the notify() helper's repeat and role rules."""

import uuid
from datetime import UTC, datetime

from apps.api.app.models import Actor, Notification
from apps.api.app.notifications import notify
from sqlalchemy import func, select


def as_user(key: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {key}"}


def tell(db, student, key: str, kind: str = "assigned", **payload) -> bool:
    written = notify(db, student, kind, key, payload={"title": "Dinosaur museum", "teacher": "t1", **payload})
    db.commit()
    return written


def feed(client, key: str) -> dict:
    answer = client.get("/me/notifications", headers=as_user(key))
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_a_student_reads_their_own_feed_newest_first(client, db, school) -> None:
    tell(db, school["s1"], "assigned:one")
    tell(db, school["s1"], "review:two", kind="approved", grade="A", comment="Lovely")
    # SQLite's clock has whole seconds; date the first one earlier so the order is certain
    older = db.scalar(select(Notification).where(Notification.dedupe_key == "assigned:one"))
    older.created_at = datetime(2026, 11, 1, tzinfo=UTC)
    db.commit()
    body = feed(client, "s1")
    assert body["unseen"] == 2
    assert [item["kind"] for item in body["items"]] == ["approved", "assigned"]
    approved = body["items"][0]
    assert approved["payload"]["grade"] == "A"
    assert approved["seen_at"] is None and approved["read_at"] is None


def test_a_classmate_never_sees_another_students_notifications(client, db, school) -> None:
    # grades are private: s2 is in s1's class and still sees nothing of s1's
    tell(db, school["s1"], "review:graded", kind="approved", grade="A")
    assert feed(client, "s2") == {"items": [], "unseen": 0}


def test_another_school_never_sees_this_schools_notifications(client, db, school) -> None:
    tell(db, school["s1"], "assigned:a-school")
    b_student = Actor(organisation_id=school["other"].organisation_id, auth0_subject="b-student",
                      email="b-student@x.test", display_name="B student", role="student")
    db.add(b_student)
    db.commit()
    assert feed(client, "b-student") == {"items": [], "unseen": 0}


def test_teachers_and_admins_read_an_empty_feed_not_an_error(client, school) -> None:
    for key in ("t1", "admin"):
        assert feed(client, key) == {"items": [], "unseen": 0}


def test_only_students_are_notified(db, school) -> None:
    assert tell(db, school["t1"], "assigned:teacher") is False
    assert db.scalar(select(func.count()).select_from(Notification)) == 0


def test_a_repeated_key_writes_one_row(db, school) -> None:
    assert tell(db, school["s1"], "review:double-click", kind="approved") is True
    assert tell(db, school["s1"], "review:double-click", kind="approved") is False
    assert db.scalar(select(func.count()).select_from(Notification)) == 1


def test_the_limit_caps_the_items_but_not_the_unseen_count(client, db, school) -> None:
    for n in range(3):
        tell(db, school["s1"], f"assigned:{n}")
    body = client.get("/me/notifications?limit=2", headers=as_user("s1")).json()
    assert len(body["items"]) == 2
    assert body["unseen"] == 3
    assert client.get("/me/notifications?limit=0", headers=as_user("s1")).status_code == 422


def test_opening_the_bell_marks_everything_seen(client, db, school) -> None:
    tell(db, school["s1"], "assigned:a")
    tell(db, school["s1"], "assigned:b")
    tell(db, school["s2"], "assigned:c")
    assert client.post("/me/notifications/seen", headers=as_user("s1")).status_code == 204
    body = feed(client, "s1")
    assert body["unseen"] == 0
    assert all(item["seen_at"] and item["read_at"] is None for item in body["items"])
    # someone else's dot is untouched
    assert feed(client, "s2")["unseen"] == 1


def test_opening_an_item_marks_it_read_and_seen(client, db, school) -> None:
    tell(db, school["s1"], "review:sent-back", kind="sent_back", comment="Add a sign")
    item = feed(client, "s1")["items"][0]
    answer = client.post(f"/me/notifications/{item['id']}/read", headers=as_user("s1"))
    assert answer.status_code == 200, answer.text
    assert answer.json()["read_at"] and answer.json()["seen_at"]
    assert feed(client, "s1")["unseen"] == 0


def test_reading_someone_elses_notification_is_404(client, db, school) -> None:
    tell(db, school["s1"], "assigned:private")
    item = feed(client, "s1")["items"][0]
    assert client.post(f"/me/notifications/{item['id']}/read", headers=as_user("s2")).status_code == 404
    assert client.post(f"/me/notifications/{uuid.uuid4()}/read", headers=as_user("s1")).status_code == 404
    assert feed(client, "s1")["items"][0]["read_at"] is None


# ── what writes them: assign, assign-class, send back, approve, remind ──

SCENE = {"schemaVersion": 1, "scenes": []}


def assigned_copy(client, school, student: str = "s1", due: str | None = "2026-11-20") -> dict:
    """t1 saves a project and sends `student` their own copy of it."""
    project = client.post("/projects", json={"name": "Dinosaur museum"}, headers=as_user("t1")).json()
    client.post(f"/projects/{project['id']}/versions", json={"base_revision": 0, "data": SCENE}, headers=as_user("t1"))
    body = {"student_id": str(school[student].id), **({"due_at": due} if due else {})}
    copy = client.post(f"/projects/{project['id']}/assign", json=body, headers=as_user("t1"))
    assert copy.status_code == 201, copy.text
    return copy.json()


def kinds(db, student) -> list[str]:
    rows = db.scalars(select(Notification).where(Notification.recipient_actor_id == student.id)).all()
    return sorted(row.kind for row in rows)


def review(client, copy, decision: str, **body):
    sent = client.post(f"/projects/{copy['id']}/submit", json={}, headers=as_user("s1"))
    assert sent.status_code == 201, sent.text
    return client.post(f"/projects/{copy['id']}/{decision}", json=body, headers=as_user("t1"))


def test_sending_a_student_a_copy_tells_them(client, db, school) -> None:
    copy = assigned_copy(client, school)
    item = feed(client, "s1")["items"][0]
    assert (item["kind"], item["project_id"]) == ("assigned", copy["id"])
    assert item["payload"] == {"title": copy["name"], "teacher": "t1", "due": "2026-11-20"}
    assert feed(client, "s2")["items"] == []


def test_assigning_a_class_tells_each_student_once(client, db, school) -> None:
    project = client.post("/projects", json={"name": "Museum hall", "kind": "template"}, headers=as_user("t1")).json()
    body = {"class_id": str(school["class1"].id), "due_at": "2026-11-21"}
    assert client.post(f"/projects/{project['id']}/assign-class", json=body, headers=as_user("t1")).status_code == 200
    # assigning again updates the brief; students who already have a copy are not told twice
    assert client.post(f"/projects/{project['id']}/assign-class", json=body, headers=as_user("t1")).status_code == 200
    assert kinds(db, school["s1"]) == ["assigned"]
    assert kinds(db, school["s2"]) == ["assigned"]
    assert kinds(db, school["s3"]) == []  # another class


def test_approving_tells_the_student_with_grade_comment_and_link(client, db, school) -> None:
    copy = assigned_copy(client, school)
    assert review(client, copy, "approve", grade="A", comment="Lovely").status_code == 200
    # a second click finds nothing waiting (409), and no second notification is written
    assert client.post(f"/projects/{copy['id']}/approve", json={}, headers=as_user("t1")).status_code == 409
    assert kinds(db, school["s1"]) == ["approved", "assigned"]
    approved = next(item for item in feed(client, "s1")["items"] if item["kind"] == "approved")
    assert approved["payload"]["grade"] == "A" and approved["payload"]["comment"] == "Lovely"
    assert approved["payload"]["slug"] == client.get(f"/projects/{copy['id']}", headers=as_user("s1")).json()["slug"]
    assert approved["submission_id"]


def test_each_send_back_is_its_own_notification(client, db, school) -> None:
    copy = assigned_copy(client, school)
    assert review(client, copy, "send-back", comment="Add a sign").status_code == 200
    assert review(client, copy, "send-back", comment="Nearly there").status_code == 200
    assert kinds(db, school["s1"]) == ["assigned", "sent_back", "sent_back"]


def test_a_review_notification_is_written_only_once_per_hand_in(db, school, client) -> None:
    from apps.api.app.models import Project, Submission
    from apps.api.app.notifications import notify_review

    copy = assigned_copy(client, school)
    review(client, copy, "approve", grade="B")
    project = db.get(Project, uuid.UUID(copy["id"]))
    submission = db.scalar(select(Submission).where(Submission.project_id == project.id))
    assert notify_review(db, project, submission, school["t1"]) is False


def remind(client, copy, key: str = "t1"):
    return client.post(f"/projects/{copy['id']}/remind", headers=as_user(key))


def test_a_reminder_tells_the_student_once_a_day(client, db, school) -> None:
    copy = assigned_copy(client, school)
    first = remind(client, copy)
    assert first.status_code == 200, first.text
    assert first.json() == {"already_sent": False}
    assert remind(client, copy).json() == {"already_sent": True}
    assert kinds(db, school["s1"]) == ["assigned", "reminder"]
    reminder = next(item for item in feed(client, "s1")["items"] if item["kind"] == "reminder")
    assert reminder["project_id"] == copy["id"] and reminder["payload"]["due"] == "2026-11-20"


def test_only_the_students_teacher_can_remind(client, db, school) -> None:
    copy = assigned_copy(client, school)
    for key in ("t2", "other"):  # another class in the school, another school
        assert remind(client, copy, key).status_code == 404
    assert remind(client, copy, "s1").status_code == 404
    assert kinds(db, school["s1"]) == ["assigned"]


def test_no_reminder_once_it_is_handed_in_or_approved(client, db, school) -> None:
    copy = assigned_copy(client, school)
    assert client.post(f"/projects/{copy['id']}/submit", json={}, headers=as_user("s1")).status_code == 201
    assert remind(client, copy).status_code == 409  # waiting
    client.post(f"/projects/{copy['id']}/approve", json={}, headers=as_user("t1"))
    assert remind(client, copy).status_code == 409  # approved
    assert "reminder" not in kinds(db, school["s1"])


def test_a_sent_back_copy_can_be_reminded(client, db, school) -> None:
    copy = assigned_copy(client, school)
    review(client, copy, "send-back", comment="Add a sign")
    assert remind(client, copy).json() == {"already_sent": False}


def test_a_teachers_own_project_cannot_be_reminded_about(client, school) -> None:
    # it belongs to no class, so it is not one of the teacher's students' copies
    project = client.post("/projects", json={"name": "Mine"}, headers=as_user("t1")).json()
    assert client.post(f"/projects/{project['id']}/remind", headers=as_user("t1")).status_code == 404


# ── retention: scripts/prune_notifications.py ──


def test_prune_is_a_dry_run_unless_applied(db, school) -> None:
    from apps.api.app.notifications import prune

    tell(db, school["s1"], "assigned:old")
    tell(db, school["s1"], "assigned:new")
    old = db.scalar(select(Notification).where(Notification.dedupe_key == "assigned:old"))
    old.created_at = datetime(2026, 1, 1, tzinfo=UTC)
    db.commit()
    now = datetime(2026, 11, 16, tzinfo=UTC)
    assert prune(db, 90, now=now) == 1
    assert db.scalar(select(func.count()).select_from(Notification)) == 2  # dry run: nothing gone
    assert prune(db, 90, apply=True, now=now) == 1
    assert [row.dedupe_key for row in db.scalars(select(Notification))] == ["assigned:new"]
