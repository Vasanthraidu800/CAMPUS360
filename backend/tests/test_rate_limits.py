import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_rate_limits.db")
os.environ.setdefault("SEED_DEMO_DATA", "true")

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.services.seed import seed_demo_users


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
    limiter.reset()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_rate_limits.db"):
        os.remove("test_rate_limits.db")


client = TestClient(app)


def _token(email, password):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_main_write_endpoints_return_429(monkeypatch):
    """R4: attendance/notices/timetable (main writes) are rate-limited."""
    monkeypatch.setattr(settings, "write_rate_limit", "3/minute")
    limiter.reset()
    mgmt = _token("management@campus360.edu", "Management@123")
    codes = []
    for i in range(5):
        r = client.post(
            "/api/notices",
            headers=mgmt,
            json={"title": f"Rate limit probe {i}", "body": "probe", "target": "all"},
        )
        codes.append(r.status_code)
    assert codes[:3] == [201, 201, 201], codes
    assert 429 in codes[3:], codes
    limiter.reset()


def test_write_limit_configured_demo_safe():
    assert settings.write_rate_limit  # env WRITE_RATE_LIMIT, default 60/minute
