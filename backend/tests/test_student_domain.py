import os

os.environ["DATABASE_URL"] = "sqlite:///./test_student_domain.db"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-student-domain"

from datetime import date, datetime, timedelta, timezone
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.core.security import hash_password
from app.main import app
from app.models.academics import (
    Assignment,
    AttendanceRecord,
    Notification,
    TimetableEntry,
)
from app.models.campus import Document, DocumentStatus, Office
from app.models.user import User, UserRole
from app.services.academics import (
    build_student_attendance,
    classify_assignment_deadline,
    compute_classes_needed,
    compute_safe_to_skip_for_threshold,
    is_below_threshold,
)
from app.services.navigation import get_campus_graph
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data
from app.services.storage import resolve_stored_file


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    tmp_uploads = tempfile.TemporaryDirectory(prefix="campus360_uploads_")
    orig_upload_dir = settings.upload_dir
    settings.upload_dir = tmp_uploads.name

    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        seed_academics_data(db)
        # Extra student with no section to verify graceful empty handling
        db.add(
            User(
                name="Unassigned Student",
                email="unassigned@campus360.edu",
                password_hash=hash_password("Student@123"),
                role=UserRole.student,
                department="MECH",
                section=None,
                roll_number="25MECH001",
                year=1,
                is_active=True,
            )
        )
        db.commit()
    finally:
        db.close()

    yield

    settings.upload_dir = orig_upload_dir
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_student_domain.db"):
        os.remove("test_student_domain.db")
    tmp_uploads.cleanup()


@pytest.fixture(autouse=True)
def reset_limiter():
    limiter.reset()
    yield


client = TestClient(app)


def _login(email: str, password: str) -> tuple[dict[str, str], dict]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["user"]


def test_student_profile_includes_roll_year_full_section():
    cse_h, cse_user = _login("student@campus360.edu", "Student@123")
    assert cse_user["roll_number"] == "23CSE3A01"
    assert cse_user["year"] == 3
    assert cse_user["full_section"] == "CSE-3A"

    me = client.get("/api/auth/me", headers=cse_h).json()
    assert me["roll_number"] == "23CSE3A01"
    assert me["year"] == 3
    assert me["full_section"] == "CSE-3A"

    _, ece_user = _login("student2@campus360.edu", "Student@123")
    assert ece_user["roll_number"] == "24ECE2B01"
    assert ece_user["year"] == 2
    assert ece_user["full_section"] == "ECE-2B"


def test_notices_today_filter_and_read_authorization():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    ece_h, _ = _login("student2@campus360.edu", "Student@123")
    mgmt_h, _ = _login("management@campus360.edu", "Management@123")

    pub = client.post(
        "/api/notices",
        json={
            "title": "CSE-Only Lab Notice",
            "body": "Submit record in CSE Lab 302.",
            "category": "Academics",
            "priority": "normal",
            "target": "section:CSE-3A",
        },
        headers=mgmt_h,
    )
    assert pub.status_code == 201
    notice_id = pub.json()["id"]

    # Today filter returns newly published notice for CSE student
    today_cse = client.get("/api/notices?today_only=true", headers=cse_h).json()
    assert any(n["id"] == notice_id for n in today_cse)

    # ECE student cannot view or mark CSE notice as read
    ece_list = client.get("/api/notices", headers=ece_h).json()
    assert not any(n["id"] == notice_id for n in ece_list)
    assert client.get(f"/api/notices/{notice_id}", headers=ece_h).status_code == 403
    assert client.post(f"/api/notices/{notice_id}/read", headers=ece_h).status_code == 403

    # CSE student can read it
    assert client.get(f"/api/notices/{notice_id}", headers=cse_h).status_code == 200
    assert client.post(f"/api/notices/{notice_id}/read", headers=cse_h).status_code == 200
    receipts = client.get(f"/api/notices/{notice_id}/receipts", headers=mgmt_h).json()
    assert receipts["read_count"] == 1


def test_timetable_room_names_departments_and_empty_state():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    ece_h, _ = _login("student2@campus360.edu", "Student@123")
    unassigned_h, _ = _login("unassigned@campus360.edu", "Student@123")

    cse_tt = client.get("/api/timetable/me", headers=cse_h).json()
    assert len(cse_tt) == 30
    assert all(e["section"] == "CSE-3A" for e in cse_tt)
    assert all(e["room_name"] and e["room_name"] != e["room_node_id"] for e in cse_tt)
    assert all(e["navigable"] is True for e in cse_tt)

    ece_tt = client.get("/api/timetable/me", headers=ece_h).json()
    assert len(ece_tt) >= 5
    assert all(e["section"] == "ECE-2B" for e in ece_tt)
    assert all(e["course_code"].startswith("EC") for e in ece_tt)

    assert client.get("/api/timetable/me", headers=unassigned_h).json() == []


def test_timetable_change_ownership_and_old_new_notification():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    fac1_h, fac1_user = _login("faculty@campus360.edu", "Faculty@123")
    fac2_h, _ = _login("faculty2@campus360.edu", "Faculty@123")

    cse_tt = client.get("/api/timetable/me", headers=cse_h).json()
    fac1_slot = next(e for e in cse_tt if e["faculty_id"] == fac1_user["id"])

    # Faculty 2 must be forbidden from changing Faculty 1's slot
    forb = client.post(
        "/api/timetable/change",
        json={"entry_id": fac1_slot["id"], "room_node_id": "central-library-201"},
        headers=fac2_h,
    )
    assert forb.status_code == 403

    # Invalid room node returns 422
    bad_room = client.post(
        "/api/timetable/change",
        json={"entry_id": fac1_slot["id"], "room_node_id": "ghost-room-999"},
        headers=fac1_h,
    )
    assert bad_room.status_code == 422

    # Owner changes room and time -> notification includes both old and new details
    old_room_name = fac1_slot["room_name"]
    old_start = fac1_slot["start_time"]
    old_end = fac1_slot["end_time"]
    ok = client.post(
        "/api/timetable/change",
        json={
            "entry_id": fac1_slot["id"],
            "room_node_id": "central-library-201",
            "start_time": "15:00",
            "end_time": "15:50",
            "reason": "Project demo",
        },
        headers=fac1_h,
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "changed"
    assert ok.json()["room_name"] == "Central Library"

    notifs = client.get("/api/notifications", headers=cse_h).json()
    match = next(n for n in notifs if n["type"] == "timetable_change" and n["related_id"] == fac1_slot["id"])
    assert old_room_name in match["body"]
    assert "Central Library" in match["body"]
    assert f"{old_start}–{old_end}" in match["body"]
    assert "15:00–15:50" in match["body"]


def test_attendance_calculator_precision_and_zero_records():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    ece_h, _ = _login("student2@campus360.edu", "Student@123")

    # Zero attendance student still sees enrolled subjects with 0/0
    ece_att = client.get("/api/attendance/me", headers=ece_h).json()
    assert ece_att["total_classes"] == 0
    assert ece_att["low_attendance_alert"] is False
    assert len(ece_att["subjects"]) >= 2
    assert all(s["total"] == 0 for s in ece_att["subjects"])

    # Interactive calculator validation & exact edge cases
    assert client.get("/api/attendance/calculate?attended=10&total=5", headers=cse_h).status_code == 422
    assert client.get("/api/attendance/calculate?attended=-1&total=5", headers=cse_h).status_code == 422
    assert client.get("/api/attendance/calculate?attended=0&total=0&threshold=75", headers=cse_h).json()["classes_needed"] == 0
    assert client.get("/api/attendance/calculate?attended=24&total=34&threshold=75", headers=cse_h).json()["classes_needed"] == 6
    assert client.get("/api/attendance/calculate?attended=30&total=40&threshold=75", headers=cse_h).json()["safe_to_skip"] == 0
    assert client.get("/api/attendance/calculate?attended=31&total=40&threshold=75", headers=cse_h).json()["safe_to_skip"] == 1
    assert client.get("/api/attendance/calculate?attended=20&total=30&threshold=80", headers=cse_h).json()["classes_needed"] == 20

    # Rounding mismatch edge case: 3752/5003 = 74.995003% rounds to 75.0%, yet is strictly below 75%
    assert is_below_threshold(3752, 5003, 75) is True
    assert compute_classes_needed(3752, 5003, 75) == 1
    assert compute_safe_to_skip_for_threshold(3752, 5003, 75) == 0

    # Exact verification for database rounding edge case
    db = SessionLocal()
    try:
        ece_user = db.scalar(select(User).where(User.email == "student2@campus360.edu"))
        assert ece_user is not None
        assert build_student_attendance(db, ece_user.id)["overall_low_attendance"] is False
    finally:
        db.close()


def test_assignments_completion_deadline_statuses_and_update_auth():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    ece_h, _ = _login("student2@campus360.edu", "Student@123")
    fac1_h, _ = _login("faculty@campus360.edu", "Faculty@123")
    fac2_h, _ = _login("faculty2@campus360.edu", "Faculty@123")

    now = datetime.now(timezone.utc)
    assert classify_assignment_deadline(now - timedelta(minutes=2), False, now) == "overdue"
    assert classify_assignment_deadline(now + timedelta(minutes=30), False, now) == "due_today"
    assert classify_assignment_deadline(now + timedelta(days=3), True, now) == "completed"

    # Faculty 1 creates an assignment already 5 minutes overdue
    dl_past = (now - timedelta(minutes=5)).isoformat()
    created = client.post(
        "/api/assignments",
        json={
            "course_id": "cs301",
            "title": "Short Overdue Quiz",
            "description": "Verify overdue status precision.",
            "deadline": dl_past,
        },
        headers=fac1_h,
    )
    assert created.status_code == 201
    aid = created.json()["id"]
    assert created.json()["deadline_status"] == "overdue"
    assert created.json()["faculty_name"] == "Dr. Kavita Rao"

    # ECE student forbidden from toggling CSE assignment completion
    assert client.post(f"/api/assignments/{aid}/completion", json={"completed": True}, headers=ece_h).status_code == 403

    # CSE student marks completed -> status becomes completed
    done = client.post(f"/api/assignments/{aid}/completion", json={"completed": True}, headers=cse_h)
    assert done.status_code == 200
    assert done.json()["is_completed"] is True
    assert done.json()["deadline_status"] == "completed"

    # Faculty 2 forbidden from updating Faculty 1's assignment
    new_dl = (now + timedelta(days=4)).isoformat()
    assert client.put(f"/api/assignments/{aid}", json={"deadline": new_dl}, headers=fac2_h).status_code == 403

    # Owner updates deadline -> notifies section
    upd = client.put(f"/api/assignments/{aid}", json={"deadline": new_dl}, headers=fac1_h)
    assert upd.status_code == 200
    notifs = client.get("/api/notifications", headers=cse_h).json()
    assert any(n["type"] == "assignment_updated" and n["related_id"] == aid for n in notifs)


def test_study_materials_download_and_access_restrictions():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    ece_h, _ = _login("student2@campus360.edu", "Student@123")
    mgmt_h, _ = _login("management@campus360.edu", "Management@123")
    admin_h, _ = _login("admin@campus360.edu", "Admin@123")

    cse_docs = client.get("/api/documents?materials_only=true", headers=cse_h).json()
    ece_docs = client.get("/api/documents?materials_only=true", headers=ece_h).json()
    assert len(cse_docs) >= 6
    assert all(d["course_code"].startswith("CS") for d in cse_docs)
    assert len(ece_docs) >= 2
    assert all(d["course_code"].startswith("EC") for d in ece_docs)

    # Department access restriction enforced on both preview & download
    ece_doc_id = ece_docs[0]["id"]
    assert client.get(f"/api/documents/{ece_doc_id}", headers=cse_h).status_code == 403
    assert client.get(f"/api/documents/{ece_doc_id}/download", headers=cse_h).status_code == 403

    # Real file download succeeds for authorized student with nosniff header
    cse_doc_id = cse_docs[0]["id"]
    dl = client.get(f"/api/documents/{cse_doc_id}/download", headers=cse_h)
    assert dl.status_code == 200
    assert dl.headers.get("x-content-type-options") == "nosniff"
    assert len(dl.content) > 20

    # Pending document hidden from students
    pend = client.post(
        "/api/documents",
        json={
            "title": "Draft Pending Policy",
            "category": "Academics",
            "source": "Admin",
            "doc_date": date.today().isoformat(),
            "content_text": "Internal draft policy text not yet approved for students.",
            "status": "pending",
            "target": "all",
        },
        headers=mgmt_h,
    )
    assert pend.status_code == 201
    pend_id = pend.json()["id"]
    assert client.get(f"/api/documents/{pend_id}", headers=cse_h).status_code == 403
    assert not any(d["id"] == pend_id for d in client.get("/api/documents", headers=cse_h).json())
    assert client.delete(f"/api/documents/{pend_id}", headers=admin_h).status_code == 200


def test_student_notes_crud_and_private_ownership():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    ece_h, _ = _login("student2@campus360.edu", "Student@123")
    fac_h, _ = _login("faculty@campus360.edu", "Faculty@123")

    # Faculty blocked from student notes API
    assert client.get("/api/notes", headers=fac_h).status_code == 403

    # Empty fields & unsafe javascript: URL rejected
    assert client.post("/api/notes", json={"title": "   ", "content": "x"}, headers=cse_h).status_code == 422
    assert (
        client.post(
            "/api/notes",
            json={"title": "Bad Link", "content": "Body", "resource_url": "javascript:alert(1)"},
            headers=cse_h,
        ).status_code
        == 422
    )

    # Create
    created = client.post(
        "/api/notes",
        json={
            "title": "Graph Notes",
            "content": "Dijkstra requires non-negative weights.",
            "course_id": "cs301",
            "resource_url": "https://example.com/graphs",
        },
        headers=cse_h,
    )
    assert created.status_code == 201
    nid = created.json()["id"]
    assert created.json()["course_code"] == "CS301"

    # Other student cannot view, edit, or delete
    assert client.get(f"/api/notes/{nid}", headers=ece_h).status_code == 403
    assert client.put(f"/api/notes/{nid}", json={"title": "Hacked"}, headers=ece_h).status_code == 403
    assert client.delete(f"/api/notes/{nid}", headers=ece_h).status_code == 403

    # Owner updates & deletes
    upd = client.put(f"/api/notes/{nid}", json={"title": "Updated Graph Notes"}, headers=cse_h)
    assert upd.status_code == 200
    assert upd.json()["title"] == "Updated Graph Notes"
    assert client.delete(f"/api/notes/{nid}", headers=cse_h).status_code == 200
    assert client.get(f"/api/notes/{nid}", headers=cse_h).status_code == 404


def test_notifications_mark_all_read_and_sync():
    cse_h, _ = _login("student@campus360.edu", "Student@123")
    before = client.get("/api/notifications/unread-count", headers=cse_h).json()["unread_count"]
    assert before >= 1

    res = client.post("/api/notifications/read-all", headers=cse_h)
    assert res.status_code == 200
    assert res.json()["unread_count"] == 0
    assert client.get("/api/notifications/unread-count", headers=cse_h).json()["unread_count"] == 0


def test_services_search_includes_documents_offices_and_matching_buildings():
    cse_h, _ = _login("student@campus360.edu", "Student@123")

    # Search by required document keyword (passport)
    r_doc = client.get("/api/services?q=passport", headers=cse_h)
    assert r_doc.status_code == 200
    assert len(r_doc.json()) >= 1
    assert all(s["office"] is not None for s in r_doc.json())

    # Search by office room number
    r_room = client.get("/api/services?q=102", headers=cse_h)
    assert r_room.status_code == 200
    assert any(s["office_id"] == "exam-cell-102" for s in r_room.json())

    # Verify every Office building matches campus_graph.json
    graph = get_campus_graph()
    db = SessionLocal()
    try:
        offices = db.scalars(select(Office)).all()
        assert len(offices) >= 10
        for o in offices:
            node = graph.nodes.get(o.id)
            assert node is not None, f"Missing graph node for office {o.id}"
            assert o.building == node["building"], f"Building mismatch for {o.id}"
            assert o.floor == node["floor"], f"Floor mismatch for {o.id}"
    finally:
        db.close()
