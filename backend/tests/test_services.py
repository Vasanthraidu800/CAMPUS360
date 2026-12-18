import os

os.environ["DATABASE_URL"] = "sqlite:///./test_services.db"
os.environ["SEED_DEMO_DATA"] = "true"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.models.campus import Document, Office, Service
from app.models.user import AuditLog
from app.services.seed import seed_demo_users
from app.services.seed_campus import seed_campus_data


@pytest.fixture(scope="module", autouse=True)
def setup_test_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
    finally:
        db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_services.db"):
        os.remove("test_services.db")


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    limiter.reset()
    yield


client = TestClient(app)


def _login_headers(email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_unauthenticated_requests_return_401() -> None:
    assert client.get("/api/services").status_code == 401
    assert client.get("/api/offices").status_code == 401
    assert client.get("/api/documents").status_code == 401


def test_services_list_and_search() -> None:
    headers = _login_headers("student@campus360.edu", "Student@123")
    r_all = client.get("/api/services", headers=headers)
    assert r_all.status_code == 200
    assert len(r_all.json()) >= 15

    r_search = client.get("/api/services?q=bonafide", headers=headers)
    assert r_search.status_code == 200
    names = [s["name"].lower() for s in r_search.json()]
    assert any("bonafide" in n for n in names)


def test_service_detail_has_office_and_navigate_to() -> None:
    headers = _login_headers("student@campus360.edu", "Student@123")
    r = client.get("/api/services/bonafide-certificate", headers=headers)
    assert r.status_code == 200
    data = r.json()
    assert data["navigate_to"] == "admin-office-101"
    assert data["office"]["id"] == "admin-office-101"
    assert data["office"]["building"] == "Admin Block"


def test_documents_list_and_dates() -> None:
    headers = _login_headers("student@campus360.edu", "Student@123")
    r = client.get("/api/documents", headers=headers)
    assert r.status_code == 200
    docs = r.json()
    assert len(docs) >= 20
    assert all(d["doc_date"] for d in docs)


def test_student_post_service_forbidden() -> None:
    headers = _login_headers("student@campus360.edu", "Student@123")
    r = client.post(
        "/api/services",
        headers=headers,
        json={
            "id": "unauthorized-svc",
            "name": "Unauthorized Service",
            "description": "Should not be created by student",
            "category": "General",
            "fee": "Free",
            "processing_time": "1 day",
            "office_id": "admin-office-101",
        },
    )
    assert r.status_code == 403


def test_management_post_service_creates_and_audits() -> None:
    headers = _login_headers("management@campus360.edu", "Management@123")
    r = client.post(
        "/api/services",
        headers=headers,
        json={
            "id": "degree-attestation",
            "name": "Degree Attestation",
            "description": "Official university attestation for degree certificates.",
            "category": "Certificates",
            "required_documents": ["Original Degree", "ID Card"],
            "procedure_steps": ["Submit at Academic Office"],
            "fee": "INR 150",
            "processing_time": "3 working days",
            "office_id": "admin-office-101",
        },
    )
    assert r.status_code == 201
    assert r.json()["navigate_to"] == "admin-office-101"

    db = SessionLocal()
    try:
        audit = db.scalar(
            select(AuditLog).where(AuditLog.action == "service_created", AuditLog.detail == "Service degree-attestation")
        )
        assert audit is not None
    finally:
        db.close()


def test_seed_idempotency() -> None:
    db = SessionLocal()
    try:
        before_offices = db.scalar(select(func.count(Office.id)))
        before_services = db.scalar(select(func.count(Service.id)))
        before_docs = db.scalar(select(func.count(Document.id)))

        seed_campus_data(db)

        assert db.scalar(select(func.count(Office.id))) == before_offices
        assert db.scalar(select(func.count(Service.id))) == before_services
        assert db.scalar(select(func.count(Document.id))) == before_docs
    finally:
        db.close()
