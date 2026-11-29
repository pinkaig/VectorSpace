"""Assignment analytics: visitors post events inside a published museum; the teacher reads the numbers.

A visitor's page gets a session id from GET /visit/{slug} and posts every event with it. The server
finds the museum from that id, so the id is the proof the visitor was let in: a made-up id, an old one,
or the owner (who gets none) records nothing. The numbers are the designer's Results tiles: visits,
average visit, reached room 2 %, cards opened, most clicked.
"""

import uuid
from datetime import UTC, datetime, timedelta

from apps.api.app.models import AnalyticsEvent, Project, ProjectVersion
from apps.api.tests.test_visit import approved_project, as_user


def open_museum(client, project, who=None) -> str:
    reply = client.get(f"/visit/{project['slug']}", headers=as_user(who) if who else {})
    assert reply.status_code == 200, reply.text
    return reply.json()["session_id"]


def post(client, session, event_type, payload, headers=None):
    body = {"session_id": session, "event_type": event_type, "payload": payload}
    return client.post("/analytics/events", json=body, headers=headers or {})


def summary(client, project_id, who="t1"):
    return client.get(f"/projects/{project_id}/analytics/summary", headers=as_user(who))


def test_visitors_record_events_and_the_teacher_sees_a_summary(client, school) -> None:
    project = approved_project(client, school, "public")
    first = open_museum(client, project)
    second = open_museum(client, project)  # a reload inside 10 s: its own session, not a second visit
    assert first and second and first != second
    for event_type, payload, session in (
        ("room_reached", {"room_id": "a"}, first),
        ("room_reached", {"room_id": "b"}, first),  # walked through the door
        ("room_reached", {"room_id": "a"}, second),
        ("hotspot_click", {"object_id": "o1"}, first),
        ("card_opened", {"object_id": "o1"}, first),
        ("time_spent", {"seconds": 30}, first),
        ("time_spent", {"seconds": 90}, second),
    ):
        reply = post(client, session, event_type, payload)
        assert reply.status_code == 202, reply.text

    body = summary(client, project["id"]).json()
    assert body["visits"] == 1 and body["sessions"] == 2
    assert body["total_seconds"] == 120 and body["average_seconds"] == 60
    assert body["reached_second_room_pct"] == 50.0  # one of two sessions reached a second room
    assert body["cards_opened"] == 1
    assert body["rooms_reached"] == {"a": 2, "b": 1} and body["hotspot_clicks"] == {"o1": 1}
    assert body["names"] == {}  # the test scene names nothing; see the names test

    events = client.get(f"/projects/{project['id']}/analytics/events", headers=as_user("t1"))
    assert events.status_code == 200 and len(events.json()) == 9  # 7 posted + the visit + the reload


def test_a_museum_with_no_events_has_a_zero_summary(client, school) -> None:
    project = approved_project(client, school, "public")
    body = summary(client, project["id"]).json()
    assert (body["visits"], body["sessions"], body["average_seconds"], body["reached_second_room_pct"]) == (0, 0, 0, 0)


def test_the_owner_gets_no_session_and_is_not_counted(client, school) -> None:
    project = approved_project(client, school, "public")
    assert open_museum(client, project, "s1") == ""
    assert summary(client, project["id"]).json()["visits"] == 0


def test_only_a_session_the_server_handed_out_can_post(client, school, db) -> None:
    project = approved_project(client, school, "public")
    assert post(client, "made-up-session", "room_reached", {"room_id": "a"}).status_code == 404
    session = open_museum(client, project)
    # eight hours later the page has been left open too long
    for row in db.query(AnalyticsEvent).filter(AnalyticsEvent.session_id == session):
        row.occurred_at = datetime.now(UTC) - timedelta(hours=9)
    db.commit()
    assert post(client, session, "room_reached", {"room_id": "a"}).status_code == 404


def test_a_class_only_museum_hands_sessions_only_to_who_may_visit(client, school) -> None:
    project = approved_project(client, school, "sign_in_only")
    assert client.get(f"/visit/{project['slug']}").status_code == 401  # signed out: no session at all
    assert client.get(f"/visit/{project['slug']}", headers=as_user("s3")).status_code == 404
    session = open_museum(client, project, "s2")  # a classmate
    assert post(client, session, "room_reached", {"room_id": "a"}).status_code == 202


def test_bad_events_are_refused(client, school) -> None:
    project = approved_project(client, school, "public")
    session = open_museum(client, project)
    assert post(client, session, "visit", {}).status_code == 422  # the server records visits itself
    assert post(client, session, "session_start", {}).status_code == 422
    assert post(client, session, "time_spent", {"seconds": -1}).status_code == 422
    assert post(client, session, "time_spent", {"seconds": "lots"}).status_code == 422
    assert post(client, session, "time_spent", {"seconds": True}).status_code == 422
    assert post(client, session, "room_reached", {}).status_code == 422
    assert post(client, session, "card_opened", {}).status_code == 422
    assert post(client, session, "hotspot_click", {"object_id": "x" * 2000}).status_code == 422  # oversized
    assert post(client, "", "room_reached", {"room_id": "a"}).status_code == 422
    assert post(client, "<script>", "room_reached", {"room_id": "a"}).status_code == 422


def test_only_the_named_field_is_stored(client, school) -> None:
    project = approved_project(client, school, "public")
    session = open_museum(client, project)
    post(client, session, "hotspot_click", {"object_id": "o1", "email": "someone@example.com"})
    events = client.get(f"/projects/{project['id']}/analytics/events", headers=as_user("t1")).json()
    assert [event["payload"] for event in events if event["event_type"] == "hotspot_click"] == [{"object_id": "o1"}]


def test_one_report_of_time_is_capped(client, school) -> None:
    project = approved_project(client, school, "public")
    post(client, open_museum(client, project), "time_spent", {"seconds": 10**9})
    assert summary(client, project["id"]).json()["total_seconds"] == 4 * 60 * 60


def test_one_visit_cannot_flood_the_numbers(client, school, monkeypatch) -> None:
    from apps.api.app.routers import analytics

    monkeypatch.setattr(analytics, "MAX_EVENTS_PER_SESSION", 3)
    project = approved_project(client, school, "public")
    session = open_museum(client, project)
    codes = [post(client, session, "hotspot_click", {"object_id": "o1"}).status_code for _ in range(5)]
    assert codes == [202, 202, 202, 429, 429]


def test_an_unpublished_museum_stops_taking_events(client, school, db) -> None:
    project = approved_project(client, school, "public")
    session = open_museum(client, project)
    db.get(Project, uuid.UUID(project["id"])).status = "draft"
    db.commit()
    assert post(client, session, "room_reached", {"room_id": "a"}).status_code == 404


def test_only_the_teacher_can_read(client, school) -> None:
    project = approved_project(client, school, "public")
    assert summary(client, project["id"], "s1").status_code == 403  # even the owner
    assert summary(client, project["id"], "other").status_code in (403, 404)
    assert summary(client, project["id"], "admin").status_code == 200
    assert client.get(f"/projects/{project['id']}/analytics/events", headers=as_user("s2")).status_code == 403
    # signed out: refused (the test login override answers 422 for a missing header)
    assert client.get(f"/projects/{project['id']}/analytics/summary").status_code in (401, 403, 422)


def test_the_class_overview_adds_museums_together(client, school) -> None:
    one = approved_project(client, school, "public")
    two = approved_project(client, school, "public")
    for project in (one, two):
        session = open_museum(client, project)
        post(client, session, "hotspot_click", {"object_id": "o1"})
        post(client, session, "time_spent", {"seconds": 60})
    post(client, open_museum(client, one), "hotspot_click", {"object_id": "o1"})

    reply = client.get("/analytics/overview", headers=as_user("t1"))
    assert reply.status_code == 200, reply.text
    body = reply.json()
    assert body["museums"] == 2
    assert body["top_clicks"] == [{"object_id": "o1", "name": "o1", "clicks": 3, "museums": 2}]
    assert body["total_seconds"] == 120
    assert client.get("/analytics/overview", headers=as_user("s1")).status_code == 403
    assert client.get("/analytics/overview", headers=as_user("other")).json()["museums"] == 0  # another school


def test_charts_get_the_names_from_the_saved_scene(client, school, db) -> None:
    project = approved_project(client, school, "public")
    row = db.get(Project, uuid.UUID(project["id"]))
    version = db.get(ProjectVersion, row.current_version_id)
    version.content_snapshot.data = {"scenes": [{"id": "a", "name": "Entrance", "objects": [{"id": "o1", "name": "Mummy case"}]}]}
    db.commit()
    post(client, open_museum(client, project), "hotspot_click", {"object_id": "o1"})
    assert summary(client, project["id"]).json()["names"] == {"a": "Entrance", "o1": "Mummy case"}
    top = client.get("/analytics/overview", headers=as_user("t1")).json()["top_clicks"]
    assert top[0]["name"] == "Mummy case"


def test_the_overview_can_be_one_assignment_and_ranges_apply(client, school, db) -> None:
    one = approved_project(client, school, "public")
    two = approved_project(client, school, "public")
    post(client, open_museum(client, one), "hotspot_click", {"object_id": "o1"})
    old = open_museum(client, two)
    post(client, old, "hotspot_click", {"object_id": "o1"})
    for row in db.query(AnalyticsEvent).filter(AnalyticsEvent.session_id == old):
        row.occurred_at = datetime.now(UTC) - timedelta(days=10)
    db.commit()

    only_one = client.get(f"/analytics/overview?project_id={one['id']}", headers=as_user("t1")).json()
    assert only_one["museums"] == 1 and only_one["visits"] == 1
    week = client.get("/analytics/overview?days=7", headers=as_user("t1")).json()
    assert week["visits"] == 1 and week["top_clicks"][0]["clicks"] == 1
    assert summary(client, two["id"]).json()["visits"] == 1
    assert client.get(f"/projects/{two['id']}/analytics/summary?days=7", headers=as_user("t1")).json()["visits"] == 0
    # another school's teacher naming this museum still sees nothing
    assert client.get(f"/analytics/overview?project_id={one['id']}", headers=as_user("other")).json()["museums"] == 0


# ── Who is a new visitor: the browser's random id (?visitor=), and 30 minutes with nothing from them ──

PHONE, LAPTOP = "a" * 8 + "-1111-2222-3333-444444444444", "b" * 8 + "-1111-2222-3333-444444444444"


def visit_as(client, project, key=None) -> str:
    reply = client.get(f"/visit/{project['slug']}", params={"visitor": key} if key else None)
    assert reply.status_code == 200, reply.text
    return reply.json()["session_id"]


def age(db, minutes: int) -> None:
    """Move every event so far back in time, as if the visitors had walked away."""
    for row in db.query(AnalyticsEvent):
        row.occurred_at = row.occurred_at - timedelta(minutes=minutes)
    db.commit()


def test_devices_on_one_school_network_are_each_a_visitor(client, school) -> None:
    project = approved_project(client, school, "public")
    visit_as(client, project, PHONE)
    visit_as(client, project, LAPTOP)  # the same moment, another device: its own visit
    visit_as(client, project, PHONE)  # the phone reloading: the same visit
    assert summary(client, project["id"]).json()["visits"] == 2


def test_a_visitor_back_after_30_quiet_minutes_is_a_new_visit(client, school, db) -> None:
    project = approved_project(client, school, "public")
    visit_as(client, project, PHONE)
    age(db, 31)
    visit_as(client, project, PHONE)
    assert summary(client, project["id"]).json()["visits"] == 2


def test_a_visitor_still_active_is_on_the_same_visit(client, school, db) -> None:
    project = approved_project(client, school, "public")
    session = visit_as(client, project, PHONE)
    age(db, 25)
    assert post(client, session, "time_spent", {"seconds": 60}).status_code == 202  # still here 25 min later
    age(db, 25)  # opened 50 min ago, but the last sign of them was 25 min ago
    visit_as(client, project, PHONE)
    assert summary(client, project["id"]).json()["visits"] == 1


def test_the_key_is_kept_on_every_event_of_the_visit(client, school, db) -> None:
    project = approved_project(client, school, "public")
    session = visit_as(client, project, PHONE)
    post(client, session, "room_reached", {"room_id": "a"})
    assert {row.visitor_key for row in db.query(AnalyticsEvent).filter(AnalyticsEvent.session_id == session)} == {PHONE}


def test_a_malformed_key_is_ignored_and_the_visit_still_opens(client, school, db) -> None:
    project = approved_project(client, school, "public")
    session = visit_as(client, project, "short")
    assert db.query(AnalyticsEvent).filter(AnalyticsEvent.session_id == session).one().visitor_key is None
    visit_as(client, project, "x" * 65 + "'; drop table")
    assert {row.visitor_key for row in db.query(AnalyticsEvent)} == {None}


def test_signed_in_visitors_use_their_account_and_the_same_30_minutes(client, school, db) -> None:
    project = approved_project(client, school, "public")
    open_museum(client, project, "s2")
    open_museum(client, project, "s2")  # soon after: the same visit
    age(db, 31)
    open_museum(client, project, "s2")
    assert summary(client, project["id"]).json()["visits"] == 2
