# Google Maps Outdoor & Hybrid Campus Navigation — Integration & Verification Report

## 1. Architecture Overview

CAMPUS360 preserves its existing indoor graph-based navigation (`data/seed/campus_graph.json`, `heapq` Dijkstra in `backend/app/services/navigation.py`, `FloorPlanSvg.tsx`, `CampusOverviewSvg.tsx`, QR anchors, and accessible lift/ramp routing) and layers official Google Maps Platform integration directly alongside it:

```text
COLLEGE GATE / USER GPS
        │
        ▼
[Step 1] Google Maps Routes API v2 (outdoor walking route, distance, ETA, alternatives)
        │
        ▼
[Handover] Building Entrance Anchor (e.g. Academic Block Main Entrance · QR-ACADEMIC-ENTRANCE)
        │
        ▼
[Step 2] CAMPUS360 Indoor Dijkstra Graph (floor plan, stairs/lift/ramp, room/lab/office)
```

### Key Design Guarantees
- **No fabricated coordinates:** All seeded `CampusLocation` rows start with `latitude = null` and `longitude = null` until college management provides verified GPS values.
- **No fake routes or screenshots:** When API keys or coordinates are missing, the backend returns structured statuses (`missing_api_key`, `missing_coordinates`, `route_unavailable`, `error`) and the frontend displays an honest configuration panel while keeping indoor navigation completely functional.
- **Server key isolation:** `GOOGLE_MAPS_SERVER_API_KEY` is strictly backend-only and is never returned by `GET /api/navigation/maps-config` or `GET /api/public/navigation/maps-config`.
- **No automatic geolocation prompt:** Browser `navigator.geolocation.getCurrentPosition` is triggered only when the user explicitly clicks the GPS button.
- **No unnecessary SDK reloads:** `GoogleCampusMap` stays mounted across map layer switches (`Google Map` / `Overview` / `Indoor Floor`) and `loadGoogleMapsApi()` is a singleton loader.
- **Campus-first search:** `/api/navigation/search` queries `campus_locations` first (exact/prefix/room/building scoring) and appends external Google Places results separately only when `include_external=true`.
- **DB-backed caching:** `map_api_cache` caches Geocoding and Places responses (`3600s` default) and Routes responses (`300s` default) across restarts on both SQLite and PostgreSQL.

## 2. Database Schema

Added two additive tables in `backend/app/models/campus.py` (created automatically by `Base.metadata.create_all` with zero destructive migrations and zero modification to existing `offices` / `services` / `documents` records):

- **`campus_locations`:** `id`, `name`, `location_type`, `latitude` (nullable), `longitude` (nullable), `building_id`, `building_name`, `floor_number`, `room_number`, `description`, `entrance_info`, `entrance_node_id`, `indoor_node_id`, `office_id` (FK -> `offices.id`), `place_id`, `is_public`, `is_entrance`, `updated_at`.
- **`map_api_cache`:** `cache_key`, `namespace`, `payload_json`, `expires_at`, `created_at`.

## 3. API Endpoints Added (Existing 5 Indoor Endpoints Unchanged)

### Existing Authenticated Indoor Endpoints (Preserved)
- `GET /api/navigation/qr/{code}`
- `POST /api/navigation/route`
- `GET /api/navigation/buildings`
- `GET /api/navigation/floors/{building_id}`
- `GET /api/navigation/destinations`

### New Authenticated Endpoints (`/api/navigation`)
- `GET /api/navigation/maps-config` — browser-safe config & coordinate readiness counts (never exposes server key).
- `GET /api/navigation/locations` — list/filter campus locations (`?q=&type=&has_coords=`).
- `GET /api/navigation/locations/{location_id}` — single location details.
- `POST /api/navigation/locations` — create campus location (`management`, `admin` only; audited).
- `PUT /api/navigation/locations/{location_id}` — update location & real GPS coordinates (`management`, `admin` only; audited).
- `DELETE /api/navigation/locations/{location_id}` — delete location (`management`, `admin` only; audited).
- `GET /api/navigation/search?q=&include_external=false` — campus-first search + optional Google Places (rate-limited).
- `POST /api/navigation/outdoor-route` — Google Routes API v2 walking route (rate-limited).
- `POST /api/navigation/hybrid-route` — intelligent `indoor_only` / `outdoor_only` / `hybrid` route builder (rate-limited).
- `GET /api/navigation/geocode` — forward/reverse Google Geocoding API proxy with caching (rate-limited).

### New Public Visitor Endpoints (`/api/public/navigation`, Read-Only)
- `GET /api/public/navigation/maps-config`
- `GET /api/public/navigation/locations` (`is_public = true` only)
- `GET /api/public/navigation/search` (`is_public = true` campus locations only)
- `GET /api/public/navigation/buildings`
- `GET /api/public/navigation/floors/{building_id}`
- `POST /api/public/navigation/hybrid-route` (restricts destinations to `is_public = true`; returns `403` for restricted destinations)

## 4. Google Cloud Configuration & Key Restrictions

1. Enable **Billing** on your Google Cloud project.
2. Activate APIs:
   - **Maps JavaScript API**
   - **Routes API**
   - **Places API (New)**
   - **Geocoding API**
3. Create **two separate API keys**:
   - **Browser key (`VITE_GOOGLE_MAPS_BROWSER_API_KEY`):**
     - Application restriction: **Websites (HTTP referrers)** — e.g. `http://localhost:5173/*`, `https://your-domain/*`.
     - API restriction: **Maps JavaScript API** only.
   - **Server key (`GOOGLE_MAPS_SERVER_API_KEY`):**
     - Application restriction: **IP addresses** (backend server egress IP).
     - API restriction: **Routes API**, **Places API (New)**, **Geocoding API** only.
4. Optional Cloud Map ID (`VITE_GOOGLE_MAPS_MAP_ID` / `GOOGLE_MAPS_MAP_ID`) if you want custom Cloud Map Styling.

## 5. Seeded Locations Requiring Actual College Coordinates

All seeded records currently have `latitude: null`, `longitude: null` so no coordinates are invented:

- **Outdoor landmarks:** `main-gate`, `admin-block`, `academic-block`, `canteen`, `auditorium`, `parking`, `hostel-block` (private), `sports-ground`.
- **Admin Block indoor nodes (linked to `admin-entrance-g1`):** `accounts-office-103`, `hostel-office-104`, `transport-office-105`, `principal-office-100`, `admin-office-101`, `exam-cell-102`, `student-affairs-106`.
- **Academic Block indoor nodes (linked to `academic-entrance-g1`):** `academic-room-101`, `academic-room-102`, `academic-room-204`, `central-library-201`, `it-helpdesk-202`, `academic-room-302` (CSE Lab 302), `placement-cell-301`.

**Minimum coordinates needed to activate hybrid routing from the gate:** `main-gate`, `admin-block`, and `academic-block`.

## 6. Verification Checklist (Honest Status)

| Item | Status | Notes |
|---|---|---|
| Backend schema, hybrid service, RBAC, visitor endpoints | Implemented & unit-tested | See `backend/tests/test_google_maps_hybrid.py` |
| Existing indoor navigation (`test_navigation.py`) | Preserved & tested | All 5 existing indoor routes unchanged & still require auth |
| Frontend loader, `GoogleCampusMap`, `CampusLocationsManager`, upgraded `NavigationPage`, `/visitor/navigation` | Implemented, type-checked & built | `npm test` (`8/8`), `npm run build` passed |
| Mocked Routes API v2 + DB caching (`MapApiCache`) | Tested | Verified single HTTP call on repeated identical request |
| Live Google Maps rendering, live walking routes, live Places/Geocoding calls | **Awaiting user credentials & real coordinates** | Configure `VITE_GOOGLE_MAPS_BROWSER_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY`, and college coordinates |
| Git commit & push | **Blocked (not a Git repo)** | Workspace directory has no `.git` folder |
