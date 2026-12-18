import os
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-final"
os.environ["DATABASE_URL"] = "sqlite:///./test_final.db"
from datetime import date, datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data

@pytest.fixture(scope="module", autouse=True)
def setup_db():
    Base.metadata.drop_all(bind=engine); Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db); seed_campus_data(db); seed_academics_data(db)
    finally:
        db.close()
    yield
    Base.metadata.drop_all(bind=engine); engine.dispose()
    if os.path.exists("test_final.db"): os.remove("test_final.db")

@pytest.fixture(autouse=True)
def reset_limiter():
    limiter.reset(); yield

client = TestClient(app)
def login(email, pw):
    r = client.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}

def test_faculty_classes_tests_materials_and_student_reflection():
    fac = login("faculty@campus360.edu", "Faculty@123")
    stu = login("student@campus360.edu", "Student@123")
    classes = client.get("/api/faculty/classes", headers=fac)
    assert classes.status_code == 200 and any(c["course_id"] == "cs301" for c in classes.json())
    assert client.get("/api/faculty/classes", headers=stu).status_code == 403
    # schedule test -> student sees + notified
    t = client.post("/api/tests", headers=fac, json={
        "course_id": "cs301", "section": "CSE-3A", "title": "Final Graphs Quiz",
        "description": "Shortest paths", "test_date": (date.today()+timedelta(days=3)).isoformat(),
        "start_time": "10:00", "room_node_id": "academic-room-101"})
    assert t.status_code == 201, t.text
    assert any(x["id"] == t.json()["id"] for x in client.get("/api/tests", headers=stu).json())
    assert any(n["type"] == "test_scheduled" for n in client.get("/api/notifications", headers=stu).json())
    # faculty uploads course material -> student materials + notes summary/ask
    up = client.post("/api/documents/upload", headers=fac,
        files={"file": ("graphs.txt", b"Dijkstra algorithm finds shortest paths in weighted graphs with non-negative edges. "
                                        b"A priority queue gives efficient extraction of the minimum distance vertex. "
                                        b"Bellman Ford handles negative edge weights and detects negative cycles in graphs.", "text/plain")},
        data={"title": "Final Graphs Notes", "category": "Study Material", "doc_date": "2026-12-19",
              "course_id": "cs301", "target": "department:CSE"})
    assert up.status_code == 201, up.text
    doc_id = up.json()["id"]; assert up.json()["chunk_count"] > 0
    summ = client.post("/api/assistant/notes-summary", headers=stu, json={"document_id": doc_id})
    assert summ.status_code == 200 and "Dijkstra" in summ.json()["summary"] and summ.json()["citations"]
    qa = client.post("/api/assistant/notes-ask", headers=stu,
                     json={"document_id": doc_id, "question": "How does Dijkstra find shortest paths in graphs?"})
    assert qa.status_code == 200 and not qa.json()["abstained"] and qa.json()["citations"][0]["date"]
    abst = client.post("/api/assistant/notes-ask", headers=stu,
                       json={"document_id": doc_id, "question": "What is the hostel mess menu tomorrow?"})
    assert abst.json()["abstained"] is True

def test_management_offices_events_stats_and_circular_notification():
    mgmt = login("management@campus360.edu", "Management@123")
    stu = login("student@campus360.edu", "Student@123")
    fac = login("faculty@campus360.edu", "Faculty@123")
    stats = client.get("/api/management/stats", headers=mgmt)
    assert stats.status_code == 200 and stats.json()["services"] >= 10 and stats.json()["offices"] >= 5
    assert client.get("/api/management/stats", headers=stu).status_code == 403
    # office contact/timings update reflected in service finder
    offices = client.get("/api/offices", headers=mgmt).json()
    oid = offices[0]["id"]
    upd = client.put(f"/api/offices/{oid}", headers=mgmt, json={"timings": "Mon-Fri 9:30 AM - 4:30 PM", "contact_name": "Final Demo Officer"})
    assert upd.status_code == 200 and upd.json()["contact_name"] == "Final Demo Officer"
    assert client.put(f"/api/offices/{oid}", headers=stu, json={"timings": "x"}).status_code == 403
    # event + holiday publish -> student sees + notified
    for kind, title in [("event", "Final Demo Expo"), ("holiday", "Final Demo Holiday")]:
        ev = client.post("/api/events", headers=mgmt, json={
            "kind": kind, "title": title, "description": "Demo", "venue": "Auditorium",
            "event_date": (date.today()+timedelta(days=5)).isoformat(), "target": "all"})
        assert ev.status_code == 201, ev.text
    titles = [e["title"] for e in client.get("/api/events", headers=stu).json()]
    assert "Final Demo Expo" in titles and "Final Demo Holiday" in titles
    # normal circular now notifies student + faculty, receipts capped at 100
    n = client.post("/api/notices", headers=mgmt, json={
        "title": "Final Circular Test", "body": "Circular body for final verification.",
        "category": "Circular", "priority": "normal", "target": "all"})
    assert n.status_code == 201
    nid = n.json()["id"]
    assert any(x["related_id"] == nid for x in client.get("/api/notifications", headers=stu).json())
    assert any(x["related_id"] == nid for x in client.get("/api/notifications", headers=fac).json())
    client.post(f"/api/notices/{nid}/read", headers=stu)
    client.post(f"/api/notices/{nid}/read", headers=mgmt)  # author read must not inflate
    rec = client.get(f"/api/notices/{nid}/receipts", headers=mgmt).json()
    assert rec["read_count"] == 1 and rec["percent_read"] <= 100

def test_validation_rbac_and_assignment_notification():
    fac = login("faculty@campus360.edu", "Faculty@123")
    stu = login("student@campus360.edu", "Student@123")
    admin = login("admin@campus360.edu", "Admin@123")
    mgmt = login("management@campus360.edu", "Management@123")
    # invalid attendance payloads -> 422 not 500
    assert client.post("/api/attendance/mark", headers=fac, json={
        "course_id": "cs301", "date": date.today().isoformat(), "records": []}).status_code == 422
    assert client.post("/api/attendance/mark", headers=fac, json={
        "course_id": "cs301", "date": date.today().isoformat(),
        "records": [{"student_id": "nope", "present": True}]}).status_code == 422
    # faculty campus-wide emergency forbidden, invalid target 422
    assert client.post("/api/notices", headers=fac, json={
        "title": "Emergency All", "body": "body text", "category": "Safety",
        "priority": "emergency", "target": "all"}).status_code == 403
    assert client.post("/api/notices", headers=mgmt, json={
        "title": "Bad Target", "body": "body text", "category": "General",
        "priority": "normal", "target": "role:studentx"}).status_code == 422
    # assignment create notifies student
    a = client.post("/api/assignments", headers=fac, json={
        "course_id": "cs301", "title": "Final Verification Assignment",
        "description": "Verify cross-domain flow.",
        "deadline": (datetime.now(timezone.utc)+timedelta(days=2)).isoformat()})
    assert a.status_code == 201, a.text
    assert any(x["type"] == "assignment_created" and x["related_id"] == a.json()["id"]
               for x in client.get("/api/notifications", headers=stu).json())
    # admin-only users/audit; management forbidden
    assert client.get("/api/admin/users", headers=admin).status_code == 200
    assert client.get("/api/admin/users", headers=mgmt).status_code == 403
    assert client.get("/api/admin/audit-logs", headers=mgmt).status_code == 403
    logs = client.get("/api/admin/audit-logs", headers=admin).json()
    assert any(l["action"] in ("notice_published", "assignment_created", "event_published") for l in logs)
    # JSON document create is indexed for RAG
    d = client.post("/api/documents", headers=mgmt, json={
        "title": "Final Indexed Circular", "category": "Circular", "source": "Admin Office",
        "doc_date": "2026-12-19", "content_text": "The final indexed circular explains bonafide certificate verification steps for students in detail."})
    assert d.status_code == 201 and d.json()["chunk_count"] > 0 and d.json()["indexed"] is True
