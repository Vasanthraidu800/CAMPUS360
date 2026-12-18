import os

os.environ["DATABASE_URL"] = "sqlite:///./test_auth.db"
os.environ["SEED_DEMO_DATA"] = "true"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.models.user import User
from app.services.seed import DEMO_USERS, seed_demo_users


@pytest.fixture(scope="module", autouse=True)
def setup_test_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
    finally:
        db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_auth.db"):
        os.remove("test_auth.db")


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    limiter.reset()
    yield


client = TestClient(app)


@pytest.mark.parametrize(
    "email,password,expected_role",
    [
        ("student@campus360.edu", "Student@123", "student"),
        ("faculty@campus360.edu", "Faculty@123", "faculty"),
        ("management@campus360.edu", "Management@123", "management"),
        ("admin@campus360.edu", "Admin@123", "admin"),
    ],
)
def test_login_success_per_role(email: str, password: str, expected_role: str) -> None:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert data["access_token"]
    assert data["user"]["role"] == expected_role
    assert "password_hash" not in data["user"]


def test_login_wrong_password_and_unknown_email_same_401() -> None:
    r_wrong_pw = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "WrongPassword!"},
    )
    r_unknown = client.post(
        "/api/auth/login",
        json={"email": "nobody@campus360.edu", "password": "WrongPassword!"},
    )
    assert r_wrong_pw.status_code == 401
    assert r_unknown.status_code == 401
    assert r_wrong_pw.json() == r_unknown.json()


def test_me_with_and_without_token() -> None:
    r_unauth = client.get("/api/auth/me")
    assert r_unauth.status_code == 401

    login = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    )
    token = login.json()["access_token"]
    r_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r_me.status_code == 200
    profile = r_me.json()
    assert profile["email"] == "student@campus360.edu"
    assert profile["role"] == "student"
    assert "password_hash" not in profile


def test_audit_logs_rbac_and_entries() -> None:
    student_token = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    ).json()["access_token"]
    r_forbidden = client.get(
        "/api/admin/audit-logs",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert r_forbidden.status_code == 403

    admin_token = client.post(
        "/api/auth/login",
        json={"email": "admin@campus360.edu", "password": "Admin@123"},
    ).json()["access_token"]
    r_ok = client.get(
        "/api/admin/audit-logs",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert r_ok.status_code == 200
    actions = [entry["action"] for entry in r_ok.json()]
    assert "login_success" in actions


def test_login_rate_limit(monkeypatch) -> None:
    monkeypatch.setattr(settings, "login_rate_limit", "2/minute")
    limiter.reset()
    for _ in range(2):
        r = client.post(
            "/api/auth/login",
            json={"email": "student@campus360.edu", "password": "Student@123"},
        )
        assert r.status_code == 200

    r_limited = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    )
    assert r_limited.status_code == 429


def test_seeded_passwords_are_hashed() -> None:
    db = SessionLocal()
    try:
        raw_by_email = {email: raw_pw for _, email, raw_pw, _, _, _ in DEMO_USERS}
        users = db.scalars(select(User)).all()
        assert len(users) >= 4
        for u in users:
            assert u.password_hash != raw_by_email[u.email]
            assert u.password_hash.startswith("$2")
    finally:
        db.close()


def test_login_validation_errors() -> None:
    r_bad_email = client.post("/api/auth/login", json={"email": "not-an-email", "password": "abc"})
    r_empty_pw = client.post("/api/auth/login", json={"email": "student@campus360.edu", "password": ""})
    assert r_bad_email.status_code == 422
    assert r_empty_pw.status_code == 422
