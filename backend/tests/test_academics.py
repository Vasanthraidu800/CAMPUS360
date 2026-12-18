import os

os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-academics"
os.environ["DATABASE_URL"] = "sqlite:///./test_academics.db"

from datetime import date, datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient

from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.services.academics import (
    compute_classes_needed_to_75,
    compute_safe_to_skip,
    get_section_students,
)
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        seed_academics_data(db)
    finally:
        db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_academics.db"):
        os.remove("test_academics.db")


@pytest.fixture(autouse=True)
def reset_limiter():
    limiter.reset()
    yield


client = TestClient(app)


def _login(email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_timetable_non_empty_and_change_notifies_section():
    student_h = _login("student@campus360.edu", "Student@123")
    faculty_h = _login("faculty@campus360.edu", "Faculty@123")

    tt_resp = client.get("/api/timetable/me", headers=student_h)
    assert tt_resp.status_code == 200
    entries = tt_resp.json()
    assert len(entries) >= 25
    entry_id = entries[0]["id"]

    chg = client.post(
        "/api/timetable/change",
        json={
            "entry_id": entry_id,
            "room_node_id": "central-library-201",
            "status": "changed",
            "reason": "Lab maintenance",
        },
        headers=faculty_h,
    )
    assert chg.status_code == 200
    assert chg.json()["room_node_id"] == "central-library-201"
    assert chg.json()["status"] == "changed"

    notifs = client.get("/api/notifications", headers=student_h).json()
    assert any(n["type"] == "timetable_change" and n["related_id"] == entry_id for n in notifs)


def test_attendance_math_exact_and_brute_force_safe_skip():
    # 24/34 -> needs 6
    assert compute_classes_needed_to_75(24, 34) == 6
    assert compute_safe_to_skip(24, 34) == 0

    # Brute-force verification for safe_to_skip across several cases
    for att, tot in [(28, 32), (26, 30), (25, 30), (30, 40), (15, 20)]:
        expected_skip = 0
        while att / (tot + expected_skip + 1) >= 0.75:
            expected_skip += 1
        assert compute_safe_to_skip(att, tot) == expected_skip


def test_attendance_me_has_low_attendance_alert():
    student_h = _login("student@campus360.edu", "Student@123")
    resp = client.get("/api/attendance/me", headers=student_h)
    assert resp.status_code == 200
    data = resp.json()
    assert data["low_attendance_alert"] is True
    assert len(data["alerts"]) >= 1
    cs301 = next(s for s in data["subjects"] if s["course_id"] == "cs301")
    assert cs301["attended"] == 24
    assert cs301["total"] == 34
    assert cs301["classes_needed_to_75"] == 6


def test_bulk_mark_60_students_and_student_forbidden():
    student_h = _login("student@campus360.edu", "Student@123")
    faculty_h = _login("faculty@campus360.edu", "Faculty@123")

    # Student marking attendance -> 403
    forbidden = client.post(
        "/api/attendance/mark",
        json={"course_id": "cs302", "date": "2026-12-18", "records": []},
        headers=student_h,
    )
    assert forbidden.status_code == 403

    db = SessionLocal()
    try:
        roster = get_section_students(db, "CSE-3A")
    finally:
        db.close()
    assert len(roster) == 60

    records = [{"student_id": s.id, "present": (i % 2 == 0)} for i, s in enumerate(roster)]
    resp = client.post(
        "/api/attendance/mark",
        json={"course_id": "cs302", "date": "2026-12-18", "records": records},
        headers=faculty_h,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["inserted"] + body["updated"] == 60

    sec_resp = client.get("/api/attendance/section/CSE-3A", headers=faculty_h)
    assert sec_resp.status_code == 200
    assert len(sec_resp.json()) == 60


def test_notices_publish_receipts_and_emergency_notifications():
    student_h = _login("student@campus360.edu", "Student@123")
    mgmt_h = _login("management@campus360.edu", "Management@123")

    # Student publish -> 403
    forb = client.post(
        "/api/notices",
        json={"title": "Student Notice", "body": "Not allowed", "category": "General"},
        headers=student_h,
    )
    assert forb.status_code == 403

    # Management publishes emergency notice
    pub = client.post(
        "/api/notices",
        json={
            "title": "Emergency Power Shutdown",
            "body": "Power shutdown in CSE block at 16:00.",
            "category": "Safety",
            "priority": "emergency",
            "target": "section:CSE-3A",
        },
        headers=mgmt_h,
    )
    assert pub.status_code == 201
    notice_id = pub.json()["id"]

    # Student sees it and marks read
    notices = client.get("/api/notices", headers=student_h).json()
    assert any(n["id"] == notice_id for n in notices)

    r1 = client.get(f"/api/notices/{notice_id}/receipts", headers=mgmt_h).json()
    assert r1["read_count"] == 0

    read_resp = client.post(f"/api/notices/{notice_id}/read", headers=student_h)
    assert read_resp.status_code == 200

    r2 = client.get(f"/api/notices/{notice_id}/receipts", headers=mgmt_h).json()
    assert r2["read_count"] == 1
    assert r2["percent_read"] > 0

    # Emergency notice created notification for student
    notifs = client.get("/api/notifications", headers=student_h).json()
    assert any(n["type"] == "emergency_notice" and n["related_id"] == notice_id for n in notifs)


def test_assignment_create_by_faculty_visible_to_student():
    student_h = _login("student@campus360.edu", "Student@123")
    faculty_h = _login("faculty@campus360.edu", "Faculty@123")

    deadline = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    created = client.post(
        "/api/assignments",
        json={
            "course_id": "cs301",
            "title": "Dynamic Programming Lab",
            "description": "Solve 5 DP problems.",
            "deadline": deadline,
        },
        headers=faculty_h,
    )
    assert created.status_code == 201
    aid = created.json()["id"]

    student_list = client.get("/api/assignments", headers=student_h).json()
    assert any(a["id"] == aid for a in student_list)
