from __future__ import annotations

import hashlib
import json
import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.campus import MapApiCache

ROUTES_API_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
PLACES_SEARCH_TEXT_URL = "https://places.googleapis.com/v1/places:searchText"
GEOCODE_API_URL = "https://maps.googleapis.com/maps/api/geocode/json"

ROUTES_FIELD_MASK = ",".join(
    [
        "routes.distanceMeters",
        "routes.duration",
        "routes.polyline.encodedPolyline",
        "routes.description",
        "routes.routeLabels",
        "routes.legs.distanceMeters",
        "routes.legs.duration",
        "routes.legs.steps.navigationInstruction",
        "routes.legs.steps.distanceMeters",
        "routes.legs.steps.staticDuration",
        "routes.legs.steps.startLocation",
        "routes.legs.steps.endLocation",
    ]
)

PLACES_FIELD_MASK = ",".join(
    [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.location",
        "places.types",
        "places.primaryTypeDisplayName",
    ]
)


class MapsNotConfiguredError(RuntimeError):
    """Raised when GOOGLE_MAPS_SERVER_API_KEY is not configured."""


class MapsApiError(RuntimeError):
    """Raised when an upstream Google Maps Platform request fails."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


class MapsRouteNotFoundError(LookupError):
    """Raised when Google Routes API returns zero walking routes."""


def validate_lat_lng(lat: float, lng: float) -> tuple[float, float]:
    """Validate WGS84 latitude/longitude bounds and finiteness."""
    if not (math.isfinite(lat) and math.isfinite(lng)):
        raise ValueError("Coordinates must be finite numbers.")
    if lat < -90.0 or lat > 90.0:
        raise ValueError("Latitude must be between -90 and 90.")
    if lng < -180.0 or lng > 180.0:
        raise ValueError("Longitude must be between -180 and 180.")
    return float(lat), float(lng)


def parse_campus_boundary() -> list[dict[str, float]]:
    """Parse optional CAMPUS_BOUNDARY_JSON env var into validated polygon vertices."""
    raw = (settings.campus_boundary_json or "").strip()
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return []
    if not isinstance(parsed, list):
        return []
    points: list[dict[str, float]] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        if "lat" in item and "lng" in item:
            try:
                lat, lng = validate_lat_lng(float(item["lat"]), float(item["lng"]))
                points.append({"lat": lat, "lng": lng})
            except (TypeError, ValueError):
                return []
    return points if len(points) >= 3 else []


def _parse_duration_seconds(duration_str: str | None) -> float:
    if not duration_str:
        return 0.0
    match = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)s", duration_str.strip())
    return float(match.group(1)) if match else 0.0


def _cache_key(namespace: str, payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(f"{namespace}:{canonical}".encode("utf-8")).hexdigest()
    return f"{namespace}:{digest[:90]}"


def _get_cached(db: Session, key: str) -> Any | None:
    entry = db.get(MapApiCache, key)
    if entry is None:
        return None
    expires = entry.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        try:
            db.delete(entry)
            db.commit()
        except Exception:
            db.rollback()
        return None
    try:
        return json.loads(entry.payload_json)
    except json.JSONDecodeError:
        return None


def _set_cached(db: Session, key: str, namespace: str, payload: Any, ttl_seconds: int) -> None:
    if ttl_seconds <= 0:
        return
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=ttl_seconds)
    encoded = json.dumps(payload)
    try:
        existing = db.get(MapApiCache, key)
        if existing is not None:
            existing.payload_json = encoded
            existing.expires_at = expires_at
        else:
            db.add(
                MapApiCache(
                    cache_key=key,
                    namespace=namespace,
                    payload_json=encoded,
                    expires_at=expires_at,
                    created_at=now,
                )
            )
        db.commit()
    except Exception:
        db.rollback()


def _require_server_key() -> str:
    key = (settings.google_maps_server_api_key or "").strip()
    if not key:
        raise MapsNotConfiguredError(
            "GOOGLE_MAPS_SERVER_API_KEY is not configured on the backend."
        )
    return key


def _extract_google_error(resp: httpx.Response, fallback: str) -> str:
    try:
        data = resp.json()
    except Exception:
        return fallback
    if isinstance(data, dict):
        err = data.get("error")
        if isinstance(err, dict) and isinstance(err.get("message"), str):
            return err["message"]
        if isinstance(data.get("error_message"), str):
            return data["error_message"]
    return fallback


def compute_walking_route(
    db: Session,
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    compute_alternatives: bool = True,
) -> dict[str, Any]:
    """Call Google Routes API v2 for outdoor walking routes with DB caching."""
    o_lat, o_lng = validate_lat_lng(origin_lat, origin_lng)
    d_lat, d_lng = validate_lat_lng(dest_lat, dest_lng)
    api_key = _require_server_key()

    key = _cache_key(
        "routes",
        {
            "o": [round(o_lat, 5), round(o_lng, 5)],
            "d": [round(d_lat, 5), round(d_lng, 5)],
            "alt": bool(compute_alternatives),
        },
    )
    cached = _get_cached(db, key)
    if cached is not None:
        return {**cached, "cached": True}

    body: dict[str, Any] = {
        "origin": {"location": {"latLng": {"latitude": o_lat, "longitude": o_lng}}},
        "destination": {"location": {"latLng": {"latitude": d_lat, "longitude": d_lng}}},
        "travelMode": "WALK",
        "computeAlternativeRoutes": bool(compute_alternatives),
        "languageCode": "en-US",
        "units": "METRIC",
    }
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": ROUTES_FIELD_MASK,
    }

    try:
        with httpx.Client(timeout=settings.google_maps_timeout_seconds) as client:
            resp = client.post(ROUTES_API_URL, headers=headers, json=body)
    except httpx.TimeoutException as exc:
        raise MapsApiError("Google Routes API request timed out.", status_code=504) from exc
    except httpx.HTTPError as exc:
        raise MapsApiError("Network error while contacting Google Routes API.", status_code=502) from exc

    if resp.status_code != 200:
        msg = _extract_google_error(resp, f"Google Routes API error (HTTP {resp.status_code}).")
        status_code = 400 if resp.status_code in (400, 403, 404) else 502
        raise MapsApiError(msg, status_code=status_code)

    raw_routes = resp.json().get("routes", [])
    if not raw_routes:
        raise MapsRouteNotFoundError("No outdoor walking route found between these coordinates.")

    parsed_routes: list[dict[str, Any]] = []
    for idx, r in enumerate(raw_routes):
        distance_m = float(r.get("distanceMeters") or 0)
        duration_s = _parse_duration_seconds(r.get("duration"))
        steps_out: list[dict[str, Any]] = []
        for leg in r.get("legs", []) or []:
            for step in leg.get("steps", []) or []:
                nav_instr = step.get("navigationInstruction") or {}
                instruction = (nav_instr.get("instructions") or "").strip() or "Continue walking"
                start_ll = ((step.get("startLocation") or {}).get("latLng") or {})
                end_ll = ((step.get("endLocation") or {}).get("latLng") or {})
                steps_out.append(
                    {
                        "instruction": instruction,
                        "distance_m": float(step.get("distanceMeters") or 0),
                        "duration_s": _parse_duration_seconds(step.get("staticDuration")),
                        "maneuver": nav_instr.get("maneuver"),
                        "start_lat": start_ll.get("latitude"),
                        "start_lng": start_ll.get("longitude"),
                        "end_lat": end_ll.get("latitude"),
                        "end_lng": end_ll.get("longitude"),
                    }
                )
        parsed_routes.append(
            {
                "index": idx,
                "label": r.get("description") or ("Recommended walking route" if idx == 0 else f"Alternative route {idx}"),
                "route_labels": list(r.get("routeLabels") or []),
                "distance_m": round(distance_m, 1),
                "duration_seconds": round(duration_s, 1),
                "estimated_minutes": round(duration_s / 60.0, 1),
                "encoded_polyline": ((r.get("polyline") or {}).get("encodedPolyline") or ""),
                "steps": steps_out,
            }
        )

    result: dict[str, Any] = {
        "provider": "google_routes_v2",
        "origin": {"lat": o_lat, "lng": o_lng},
        "destination": {"lat": d_lat, "lng": d_lng},
        "primary_route": parsed_routes[0],
        "alternative_routes": parsed_routes[1:],
        "cached": False,
    }
    _set_cached(db, key, "routes", result, settings.google_maps_route_cache_ttl_seconds)
    return result


def search_places(
    db: Session,
    query: str,
    bias_lat: float | None = None,
    bias_lng: float | None = None,
    max_results: int = 5,
) -> dict[str, Any]:
    """Search Google Places API (New) with optional campus location bias and DB caching."""
    cleaned = query.strip()
    if not cleaned:
        return {"places": [], "cached": False}
    api_key = _require_server_key()

    has_bias = bias_lat is not None and bias_lng is not None
    if has_bias:
        b_lat, b_lng = validate_lat_lng(float(bias_lat), float(bias_lng))
    else:
        b_lat = b_lng = None

    key = _cache_key(
        "places",
        {
            "q": cleaned.lower(),
            "bias": [round(b_lat, 4), round(b_lng, 4)] if has_bias and b_lat is not None and b_lng is not None else None,
            "max": int(max_results),
        },
    )
    cached = _get_cached(db, key)
    if cached is not None:
        return {**cached, "cached": True}

    body: dict[str, Any] = {
        "textQuery": cleaned,
        "pageSize": max(1, min(int(max_results), 10)),
        "languageCode": "en",
    }
    if has_bias and b_lat is not None and b_lng is not None:
        body["locationBias"] = {
            "circle": {
                "center": {"latitude": b_lat, "longitude": b_lng},
                "radius": 2000.0,
            }
        }

    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": PLACES_FIELD_MASK,
    }
    try:
        with httpx.Client(timeout=settings.google_maps_timeout_seconds) as client:
            resp = client.post(PLACES_SEARCH_TEXT_URL, headers=headers, json=body)
    except httpx.TimeoutException as exc:
        raise MapsApiError("Google Places API request timed out.", status_code=504) from exc
    except httpx.HTTPError as exc:
        raise MapsApiError("Network error while contacting Google Places API.", status_code=502) from exc

    if resp.status_code != 200:
        msg = _extract_google_error(resp, f"Google Places API error (HTTP {resp.status_code}).")
        status_code = 400 if resp.status_code in (400, 403, 404) else 502
        raise MapsApiError(msg, status_code=status_code)

    places_out: list[dict[str, Any]] = []
    for p in resp.json().get("places", []) or []:
        loc = p.get("location") or {}
        lat = loc.get("latitude")
        lng = loc.get("longitude")
        if lat is None or lng is None:
            continue
        display_name = ((p.get("displayName") or {}).get("text") or "").strip()
        if not display_name:
            continue
        primary_type = ((p.get("primaryTypeDisplayName") or {}).get("text") or "").strip() or None
        places_out.append(
            {
                "place_id": str(p.get("id") or ""),
                "name": display_name,
                "formatted_address": p.get("formattedAddress"),
                "latitude": float(lat),
                "longitude": float(lng),
                "primary_type": primary_type,
                "types": list(p.get("types") or []),
            }
        )

    result = {"places": places_out, "cached": False}
    _set_cached(db, key, "places", result, settings.google_maps_cache_ttl_seconds)
    return result


def geocode_lookup(
    db: Session,
    address: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
) -> dict[str, Any]:
    """Forward or reverse geocode via Google Geocoding API with DB caching."""
    api_key = _require_server_key()

    if address and address.strip():
        mode = "forward"
        query_params: dict[str, str] = {"address": address.strip(), "key": api_key}
        cache_payload: dict[str, Any] = {"mode": mode, "address": address.strip().lower()}
    elif lat is not None and lng is not None:
        v_lat, v_lng = validate_lat_lng(lat, lng)
        mode = "reverse"
        query_params = {"latlng": f"{v_lat},{v_lng}", "key": api_key}
        cache_payload = {"mode": mode, "lat": round(v_lat, 5), "lng": round(v_lng, 5)}
    else:
        raise ValueError("Provide either 'address' or both 'lat' and 'lng'.")

    key = _cache_key("geocode", cache_payload)
    cached = _get_cached(db, key)
    if cached is not None:
        return {**cached, "cached": True}

    try:
        with httpx.Client(timeout=settings.google_maps_timeout_seconds) as client:
            resp = client.get(GEOCODE_API_URL, params=query_params)
    except httpx.TimeoutException as exc:
        raise MapsApiError("Google Geocoding API request timed out.", status_code=504) from exc
    except httpx.HTTPError as exc:
        raise MapsApiError("Network error while contacting Google Geocoding API.", status_code=502) from exc

    if resp.status_code != 200:
        raise MapsApiError(f"Google Geocoding API error (HTTP {resp.status_code}).", status_code=502)

    data = resp.json()
    g_status = str(data.get("status") or "")
    if g_status == "ZERO_RESULTS":
        result = {"mode": mode, "results": [], "cached": False}
        _set_cached(db, key, "geocode", result, settings.google_maps_cache_ttl_seconds)
        return result
    if g_status != "OK":
        msg = data.get("error_message") or f"Geocoding failed with status {g_status}."
        raise MapsApiError(msg, status_code=400 if g_status in ("REQUEST_DENIED", "INVALID_REQUEST") else 502)

    results_out: list[dict[str, Any]] = []
    for item in (data.get("results") or [])[:5]:
        loc = ((item.get("geometry") or {}).get("location") or {})
        r_lat = loc.get("lat")
        r_lng = loc.get("lng")
        if r_lat is None or r_lng is None:
            continue
        results_out.append(
            {
                "place_id": item.get("place_id"),
                "formatted_address": item.get("formatted_address"),
                "latitude": float(r_lat),
                "longitude": float(r_lng),
                "types": list(item.get("types") or []),
            }
        )

    result = {"mode": mode, "results": results_out, "cached": False}
    _set_cached(db, key, "geocode", result, settings.google_maps_cache_ttl_seconds)
    return result

