import os

os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-google-maps"
os.environ["DATABASE_URL"] = "sqlite:///./test_google_maps_hybrid.db"

from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.main import app
from app.models.campus import CampusLocation, MapApiCache
from app.services.google_maps import validate_lat_lng
from app.services.seed import seed_demo_users
from app.services.seed_campus import seed_campus_data, seed_campus_locations


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        seed_campus_locations(db)
    finally:
        db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_google_maps_hybrid.db"):
        os.remove("test_google_maps_hybrid.db")


client = TestClient(app)


_TOKEN_CACHE: dict[str, dict[str, str]] = {}


def _login(email: str, password: str) -> dict[str, str]:
    if email not in _TOKEN_CACHE:
        resp = client.post("/api/auth/login", json={"email": email, "password": password})
        assert resp.status_code == 200
        _TOKEN_CACHE[email] = {"Authorization": f"Bearer {resp.json()['access_token']}"}
    return _TOKEN_CACHE[email]


def test_validate_lat_lng_bounds():
    assert validate_lat_lng(17.385, 78.4867) == (17.385, 78.4867)
    with pytest.raises(ValueError):
        validate_lat_lng(91.0, 0.0)
    with pytest.raises(ValueError):
        validate_lat_lng(0.0, -181.0)
    with pytest.raises(ValueError):
        validate_lat_lng(float("nan"), 0.0)


def test_maps_config_never_exposes_server_key(monkeypatch):
    monkeypatch.setattr(settings, "google_maps_browser_api_key", "browser-test-key")
    monkeypatch.setattr(settings, "google_maps_server_api_key", "SUPER-SECRET-SERVER-KEY")
    headers = _login("student@campus360.edu", "Student@123")

    resp = client.get("/api/navigation/maps-config", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["browser_maps_configured"] is True
    assert body["browser_api_key"] == "browser-test-key"
    assert body["server_routes_configured"] is True
    assert "SUPER-SECRET-SERVER-KEY" not in resp.text
    # No fabricated coordinates in seed
    assert body["configured_locations_count"] == 0
    assert body["missing_coordinates_count"] == body["total_locations_count"]

    pub = client.get("/api/public/navigation/maps-config")
    assert pub.status_code == 200
    assert "SUPER-SECRET-SERVER-KEY" not in pub.text


def test_location_seed_has_no_fake_coordinates_and_links_entrances():
    headers = _login("student@campus360.edu", "Student@123")
    resp = client.get("/api/navigation/locations", headers=headers)
    assert resp.status_code == 200
    locs = {l["id"]: l for l in resp.json()}
    for required_id in ("main-gate", "admin-block", "academic-block", "canteen", "auditorium", "parking", "hostel-block", "sports-ground", "academic-room-302"):
        assert required_id in locs
        assert locs[required_id]["latitude"] is None
        assert locs[required_id]["longitude"] is None
        assert locs[required_id]["has_coordinates"] is False
    assert locs["academic-room-302"]["entrance_node_id"] == "academic-entrance-g1"
    assert locs["academic-room-302"]["indoor_node_id"] == "academic-room-302"


def test_search_prioritizes_campus_locations():
    headers = _login("student@campus360.edu", "Student@123")
    resp = client.get("/api/navigation/search?q=CSE+Lab+302&include_external=false", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["campus_locations"]) >= 1
    assert data["campus_locations"][0]["id"] == "academic-room-302"
    assert data["external_status"] == "skipped"


def test_hybrid_route_without_coords_still_returns_indoor_route():
    headers = _login("student@campus360.edu", "Student@123")
    resp = client.post(
        "/api/navigation/hybrid-route",
        headers=headers,
        json={
            "source_location_id": "main-gate",
            "destination_location_id": "academic-room-302",
            "accessible": True,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["mode"] == "hybrid"
    assert data["outdoor"]["status"] == "missing_coordinates"
    assert data["transition"]["entrance_node_id"] == "academic-entrance-g1"
    assert data["transition"]["qr_code"] == "QR-ACADEMIC-ENTRANCE"
    assert data["indoor"]["path"][0] == "academic-entrance-g1"
    assert data["indoor"]["path"][-1] == "academic-room-302"
    assert not any("stairs" in nid for nid in data["indoor"]["path"])
    assert data["combined_distance_m"] is None


def test_location_management_rbac_and_hybrid_route_with_mocked_google_api(monkeypatch):
    student_headers = _login("student@campus360.edu", "Student@123")
    mgmt_headers = _login("management@campus360.edu", "Management@123")

    # Student cannot update coordinates
    denied = client.put(
        "/api/navigation/locations/main-gate",
        headers=student_headers,
        json={"latitude": 17.385, "longitude": 78.4867},
    )
    assert denied.status_code == 403

    # Management sets coordinates for testing hybrid orchestration (test DB only)
    assert (
        client.put(
            "/api/navigation/locations/main-gate",
            headers=mgmt_headers,
            json={"latitude": 17.3850, "longitude": 78.4867},
        ).status_code
        == 200
    )
    assert (
        client.put(
            "/api/navigation/locations/academic-block",
            headers=mgmt_headers,
            json={"latitude": 17.3860, "longitude": 78.4875},
        ).status_code
        == 200
    )

    # Validation rejects half coordinates
    bad = client.put(
        "/api/navigation/locations/canteen",
        headers=mgmt_headers,
        json={"latitude": 17.385},
    )
    assert bad.status_code == 422

    # Hybrid route with missing server API key reports missing_api_key honestly
    monkeypatch.setattr(settings, "google_maps_server_api_key", None)
    no_key = client.post(
        "/api/navigation/hybrid-route",
        headers=student_headers,
        json={
            "source_location_id": "main-gate",
            "destination_location_id": "academic-room-302",
            "accessible": False,
        },
    )
    assert no_key.status_code == 200
    assert no_key.json()["outdoor"]["status"] == "missing_api_key"
    assert no_key.json()["indoor"]["path"][-1] == "academic-room-302"

    # Hybrid route with mocked Routes API v2 response + caching check
    monkeypatch.setattr(settings, "google_maps_server_api_key", "test-server-key")
    mock_google_payload = {
        "routes": [
            {
                "distanceMeters": 140,
                "duration": "120s",
                "description": "Main walkway",
                "routeLabels": ["DEFAULT_ROUTE"],
                "polyline": {"encodedPolyline": "_p~iF~ps|U_ulLnnqC"},
                "legs": [
                    {
                        "steps": [
                            {
                                "navigationInstruction": {"instructions": "Head east on Campus Drive", "maneuver": "STRAIGHT"},
                                "distanceMeters": 140,
                                "staticDuration": "120s",
                            }
                        ]
                    }
                ],
            }
        ]
    }
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = mock_google_payload
    mock_client_instance = MagicMock()
    mock_client_instance.post.return_value = mock_resp
    mock_client_instance.__enter__.return_value = mock_client_instance
    mock_client_instance.__exit__.return_value = False

    with patch("app.services.google_maps.httpx.Client", return_value=mock_client_instance):
        first = client.post(
            "/api/navigation/hybrid-route",
            headers=student_headers,
            json={
                "source_location_id": "main-gate",
                "destination_location_id": "academic-room-302",
                "accessible": True,
            },
        )
        assert first.status_code == 200
        body = first.json()
        assert body["mode"] == "hybrid"
        assert body["outdoor"]["status"] == "ready"
        assert body["outdoor"]["primary_route"]["distance_m"] == 140.0
        assert body["outdoor"]["cached"] is False
        assert body["combined_distance_m"] == pytest.approx(140.0 + body["indoor"]["total_distance_m"])

        # Second identical call hits MapApiCache without another HTTP request
        second = client.post(
            "/api/navigation/hybrid-route",
            headers=student_headers,
            json={
                "source_location_id": "main-gate",
                "destination_location_id": "academic-room-302",
                "accessible": True,
            },
        )
        assert second.status_code == 200
        assert second.json()["outdoor"]["cached"] is True
        assert mock_client_instance.post.call_count == 1


def test_visitor_public_navigation_restrictions():
    pub_locs = client.get("/api/public/navigation/locations")
    assert pub_locs.status_code == 200
    ids = {l["id"] for l in pub_locs.json()}
    assert "main-gate" in ids
    assert "hostel-block" not in ids  # private

    # Visitor can route to public destination (Central Library)
    ok = client.post(
        "/api/public/navigation/hybrid-route",
        json={
            "source_location_id": "main-gate",
            "destination_location_id": "central-library-201",
            "accessible": True,
        },
    )
    assert ok.status_code == 200
    assert ok.json()["indoor"]["path"][-1] == "central-library-201"

    # Visitor cannot route to non-public destination (hostel-block)
    blocked = client.post(
        "/api/public/navigation/hybrid-route",
        json={
            "source_location_id": "main-gate",
            "destination_location_id": "hostel-block",
        },
    )
    assert blocked.status_code == 403


def test_management_can_create_and_delete_location():
    mgmt_headers = _login("management@campus360.edu", "Management@123")
    created = client.post(
        "/api/navigation/locations",
        headers=mgmt_headers,
        json={
            "id": "innovation-lab-temp",
            "name": "Innovation Lab",
            "location_type": "laboratory",
            "building_name": "Academic Block",
            "floor_number": "F2",
            "is_public": True,
        },
    )
    assert created.status_code == 201
    deleted = client.delete("/api/navigation/locations/innovation-lab-temp", headers=mgmt_headers)
    assert deleted.status_code == 200


def test_seed_campus_locations_does_not_overwrite_existing_coords():
    db = SessionLocal()
    try:
        gate = db.get(CampusLocation, "main-gate")
        assert gate is not None and gate.latitude == 17.3850
        seed_campus_locations(db)
        db.refresh(gate)
        assert gate.latitude == 17.3850
        assert db.query(MapApiCache).count() >= 1
    finally:
        db.close()
