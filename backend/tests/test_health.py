from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint(monkeypatch) -> None:
    monkeypatch.setattr("app.main.check_db_health", lambda: True)
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "db": "ok"}


def test_health_endpoint_db_down(monkeypatch) -> None:
    monkeypatch.setattr("app.main.check_db_health", lambda: False)
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "db": "down"}
