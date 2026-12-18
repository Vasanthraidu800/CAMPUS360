import os

os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-navigation"
os.environ["DATABASE_URL"] = "sqlite:///./test_navigation.db"

import pytest
from fastapi.testclient import TestClient

from app.core.db import Base, SessionLocal, engine
from app.main import app
from app.services.navigation import (
    CampusGraph,
    UnreachableError,
    find_shortest_path,
    get_campus_graph,
)
from app.services.seed import seed_demo_users
from app.services.seed_campus import OFFICES, seed_campus_data


@pytest.fixture(scope="module", autouse=True)
def setup_db():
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
    if os.path.exists("test_navigation.db"):
        os.remove("test_navigation.db")


client = TestClient(app)


def _student_headers() -> dict[str, str]:
    resp = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    )
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_navigation_requires_auth():
    assert client.get("/api/navigation/qr/QR-ADMIN-ENTRANCE").status_code == 401
    assert (
        client.post(
            "/api/navigation/route",
            json={
                "source_id": "admin-entrance-g1",
                "destination_id": "admin-office-101",
                "accessible": False,
            },
        ).status_code
        == 401
    )
    assert client.get("/api/navigation/buildings").status_code == 401
    assert client.get("/api/navigation/floors/admin-block").status_code == 401
    assert client.get("/api/navigation/destinations").status_code == 401


def test_qr_lookup_and_unknown_qr():
    headers = _student_headers()
    resp = client.get("/api/navigation/qr/QR-ADMIN-ENTRANCE", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["code"] == "QR-ADMIN-ENTRANCE"
    assert data["node"]["id"] == "admin-entrance-g1"
    assert data["building"] == "Admin Block"
    assert data["floor"] == "G1"

    bad = client.get("/api/navigation/qr/QR-DOES-NOT-EXIST", headers=headers)
    assert bad.status_code == 404


def test_every_office_reachable_from_admin_entrance():
    headers = _student_headers()
    qr_resp = client.get("/api/navigation/qr/QR-ADMIN-ENTRANCE", headers=headers)
    start_id = qr_resp.json()["node"]["id"]

    for office_id, *_ in OFFICES:
        resp = client.post(
            "/api/navigation/route",
            json={
                "source_id": start_id,
                "destination_id": office_id,
                "accessible": False,
            },
            headers=headers,
        )
        assert resp.status_code == 200, f"Failed routing to {office_id}: {resp.text}"
        body = resp.json()
        assert body["path"][0] == start_id
        assert body["path"][-1] == office_id
        assert body["total_distance_m"] == pytest.approx(
            sum(s["distance_m"] for s in body["steps"])
        )


def test_accessible_route_to_floor3_uses_lift_and_no_stairs():
    headers = _student_headers()
    resp = client.post(
        "/api/navigation/route",
        json={
            "source_id": "admin-entrance-g1",
            "destination_id": "placement-cell-301",
            "accessible": True,
        },
        headers=headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["accessible"] is True
    assert not any("stairs" in nid for nid in body["path"])
    assert any("lift" in nid for nid in body["path"])
    assert any(s["floor_change"] and "lift" in s["instruction"].lower() for s in body["steps"])
    assert not any("stairs" in s["instruction"].lower() for s in body["steps"])
    assert body["total_distance_m"] == pytest.approx(
        sum(s["distance_m"] for s in body["steps"])
    )


def test_cross_building_route():
    headers = _student_headers()
    resp = client.post(
        "/api/navigation/route",
        json={
            "source_id": "admin-office-101",
            "destination_id": "central-library-201",
            "accessible": True,
        },
        headers=headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "Admin Block" in body["buildings_crossed"]
    assert "Academic Block" in body["buildings_crossed"]
    assert body["total_distance_m"] == pytest.approx(
        sum(s["distance_m"] for s in body["steps"])
    )


def test_unknown_destination_returns_422():
    headers = _student_headers()
    resp = client.post(
        "/api/navigation/route",
        json={
            "source_id": "admin-entrance-g1",
            "destination_id": "nonexistent-room-999",
            "accessible": False,
        },
        headers=headers,
    )
    assert resp.status_code == 422


def test_synthetic_graph_shortest_path_and_unreachable_accessible():
    synthetic = CampusGraph(
        {
            "buildings": [{"id": "b1", "name": "B1", "floors": ["G1", "F1"]}],
            "qr_codes": {},
            "nodes": [
                {"id": "A", "name": "A", "building": "B1", "floor": "G1", "x": 0, "y": 0, "type": "entrance"},
                {"id": "B", "name": "B", "building": "B1", "floor": "G1", "x": 10, "y": 0, "type": "junction"},
                {"id": "C", "name": "C", "building": "B1", "floor": "G1", "x": 20, "y": 0, "type": "office"},
                {"id": "D", "name": "D", "building": "B1", "floor": "F1", "x": 20, "y": 20, "type": "office"},
            ],
            "edges": [
                {"from": "A", "to": "B", "distance_m": 5, "accessible": True, "kind": "corridor", "instruction": "A to B"},
                {"from": "B", "to": "C", "distance_m": 5, "accessible": True, "kind": "corridor", "instruction": "B to C"},
                {"from": "A", "to": "C", "distance_m": 25, "accessible": True, "kind": "corridor", "instruction": "A to C direct"},
                {"from": "C", "to": "D", "distance_m": 10, "accessible": False, "kind": "stairs", "instruction": "Stairs C to D"},
            ],
        }
    )
    res = find_shortest_path(synthetic, "A", "C", accessible=False)
    assert res["path"] == ["A", "B", "C"]
    assert res["total_distance_m"] == 10.0

    with pytest.raises(UnreachableError):
        find_shortest_path(synthetic, "A", "D", accessible=True)


def test_discovery_endpoints():
    headers = _student_headers()
    b_resp = client.get("/api/navigation/buildings", headers=headers)
    assert b_resp.status_code == 200
    buildings = b_resp.json()
    assert len(buildings) == 2

    f_resp = client.get("/api/navigation/floors/admin-block", headers=headers)
    assert f_resp.status_code == 200
    assert len(f_resp.json()["nodes"]) > 0
    assert len(f_resp.json()["edges"]) > 0

    d_resp = client.get("/api/navigation/destinations?q=library", headers=headers)
    assert d_resp.status_code == 200
    dests = d_resp.json()
    assert any(d["id"] == "central-library-201" for d in dests)
