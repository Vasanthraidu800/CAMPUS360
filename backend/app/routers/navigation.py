from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user, require_role
from app.models.campus import CampusLocation, Office
from app.models.user import AuditLog, User, UserRole
from app.schemas.maps import (
    CampusLocationCreate,
    CampusLocationOut,
    CampusLocationUpdate,
    ExternalPlaceOut,
    GeocodeResponseOut,
    GeocodeResultOut,
    HybridRouteRequest,
    HybridRouteResponseOut,
    MapsConfigOut,
    OutdoorRouteOptionOut,
    OutdoorRouteRequest,
    OutdoorRouteResultOut,
    UnifiedSearchOut,
)
from app.schemas.navigation import (
    BuildingFloorsOut,
    BuildingSummaryOut,
    NavNodeOut,
    QRResolveOut,
    RouteRequest,
    RouteResponseOut,
)
from app.services.google_maps import (
    MapsApiError,
    MapsNotConfiguredError,
    MapsRouteNotFoundError,
    compute_walking_route,
    geocode_lookup,
    search_places,
)
from app.services.hybrid_navigation import (
    build_maps_config,
    compute_hybrid_route,
    get_campus_center,
    search_campus_locations,
    to_location_out,
)
from app.services.navigation import (
    UnknownBuildingError,
    UnknownNodeError,
    UnknownQRCodeError,
    UnreachableError,
    find_shortest_path,
    get_building_floors,
    get_campus_graph,
    list_buildings,
    list_destinations,
    resolve_qr_code,
)

router = APIRouter(prefix="/api/navigation", tags=["navigation"])
public_router = APIRouter(prefix="/api/public/navigation", tags=["visitor-navigation"])


def _maps_limit() -> str:
    return settings.maps_rate_limit


@router.get("/qr/{code}", response_model=QRResolveOut)
def get_qr_node(
    code: str,
    _: User = Depends(get_current_user),
) -> QRResolveOut:
    graph = get_campus_graph()
    try:
        data = resolve_qr_code(graph, code)
    except UnknownQRCodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    return QRResolveOut(**data)


@router.post("/route", response_model=RouteResponseOut)
def compute_route(
    payload: RouteRequest,
    _: User = Depends(get_current_user),
) -> RouteResponseOut:
    graph = get_campus_graph()
    try:
        result = find_shortest_path(
            graph,
            source_id=payload.source_id,
            destination_id=payload.destination_id,
            accessible=payload.accessible,
        )
    except UnknownNodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except UnreachableError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    return RouteResponseOut(**result)


@router.get("/buildings", response_model=list[BuildingSummaryOut])
def get_buildings(
    _: User = Depends(get_current_user),
) -> list[BuildingSummaryOut]:
    graph = get_campus_graph()
    return [BuildingSummaryOut(**b) for b in list_buildings(graph)]


@router.get("/floors/{building_id}", response_model=BuildingFloorsOut)
def get_floors_for_building(
    building_id: str,
    _: User = Depends(get_current_user),
) -> BuildingFloorsOut:
    graph = get_campus_graph()
    try:
        data = get_building_floors(graph, building_id)
    except UnknownBuildingError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    return BuildingFloorsOut(**data)


@router.get("/destinations", response_model=list[NavNodeOut])
def get_destinations(
    q: str | None = Query(default=None),
    _: User = Depends(get_current_user),
) -> list[NavNodeOut]:
    graph = get_campus_graph()
    return [NavNodeOut(**n) for n in list_destinations(graph, q=q)]


# ---------------------------------------------------------------------------
# Google Maps Platform & Campus Locations (Authenticated)
# ---------------------------------------------------------------------------


@router.get("/maps-config", response_model=MapsConfigOut)
def get_maps_config(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MapsConfigOut:
    """Return browser-safe Maps config. Never exposes server API key."""
    return build_maps_config(db, public_only=False)


@router.get("/locations", response_model=list[CampusLocationOut])
def list_campus_locations(
    q: str | None = Query(default=None),
    location_type: str | None = Query(default=None, alias="type"),
    has_coords: bool | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CampusLocationOut]:
    items = search_campus_locations(
        db,
        q=q or "",
        public_only=False,
        location_type=location_type,
        has_coords=has_coords,
    )
    return [to_location_out(loc) for loc in items]


@router.get("/locations/{location_id}", response_model=CampusLocationOut)
def get_campus_location(
    location_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CampusLocationOut:
    loc = db.get(CampusLocation, location_id)
    if loc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Location not found")
    return to_location_out(loc)


@router.post("/locations", response_model=CampusLocationOut, status_code=status.HTTP_201_CREATED)
def create_campus_location(
    payload: CampusLocationCreate,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CampusLocationOut:
    if db.get(CampusLocation, payload.id) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Location ID already exists")
    if payload.office_id and db.get(Office, payload.office_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")
    graph = get_campus_graph()
    if payload.indoor_node_id and payload.indoor_node_id not in graph.nodes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown indoor_node_id")
    if payload.entrance_node_id and payload.entrance_node_id not in graph.nodes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown entrance_node_id")

    loc = CampusLocation(**payload.model_dump())
    db.add(loc)
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="location_created",
            detail=f"CampusLocation {loc.id}",
        )
    )
    db.commit()
    db.refresh(loc)
    return to_location_out(loc)


@router.put("/locations/{location_id}", response_model=CampusLocationOut)
def update_campus_location(
    location_id: str,
    payload: CampusLocationUpdate,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CampusLocationOut:
    loc = db.get(CampusLocation, location_id)
    if loc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Location not found")

    updates = payload.model_dump(exclude_unset=True)
    next_lat = updates.get("latitude", loc.latitude)
    next_lng = updates.get("longitude", loc.longitude)
    if (next_lat is None) != (next_lng is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide both latitude and longitude together, or clear both.",
        )

    if updates.get("office_id") and db.get(Office, updates["office_id"]) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")
    graph = get_campus_graph()
    if updates.get("indoor_node_id") and updates["indoor_node_id"] not in graph.nodes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown indoor_node_id")
    if updates.get("entrance_node_id") and updates["entrance_node_id"] not in graph.nodes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown entrance_node_id")

    for field, value in updates.items():
        setattr(loc, field, value)

    db.add(
        AuditLog(
            user_id=current_user.id,
            action="location_updated",
            detail=f"CampusLocation {loc.id}",
        )
    )
    db.commit()
    db.refresh(loc)
    return to_location_out(loc)


@router.delete("/locations/{location_id}")
def delete_campus_location(
    location_id: str,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    loc = db.get(CampusLocation, location_id)
    if loc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Location not found")
    db.delete(loc)
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="location_deleted",
            detail=f"CampusLocation {location_id}",
        )
    )
    db.commit()
    return {"status": "deleted", "id": location_id}


@router.get("/search", response_model=UnifiedSearchOut)
@limiter.limit(_maps_limit)
def search_locations(
    request: Request,
    q: str = Query(default="", max_length=200),
    include_external: bool = Query(default=False),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnifiedSearchOut:
    """Search campus locations first, then optionally append Google Places results."""
    campus_matches = search_campus_locations(db, q=q, public_only=False)
    external_places: list[ExternalPlaceOut] = []
    ext_status = "skipped"
    ext_msg: str | None = None
    cached = False

    if include_external and q.strip():
        center = get_campus_center(db)
        try:
            res = search_places(
                db,
                query=q.strip(),
                bias_lat=center.lat if center else None,
                bias_lng=center.lng if center else None,
                max_results=5,
            )
            external_places = [ExternalPlaceOut(**p) for p in res["places"]]
            cached = bool(res.get("cached", False))
            ext_status = "ok"
        except MapsNotConfiguredError as exc:
            ext_status = "missing_api_key"
            ext_msg = str(exc)
        except (MapsApiError, ValueError) as exc:
            ext_status = "error"
            ext_msg = str(exc)

    return UnifiedSearchOut(
        query=q,
        campus_locations=[to_location_out(loc) for loc in campus_matches],
        external_places=external_places,
        external_status=ext_status,  # type: ignore[arg-type]
        external_message=ext_msg,
        cached=cached,
    )


@router.post("/outdoor-route", response_model=OutdoorRouteResultOut)
@limiter.limit(_maps_limit)
def compute_outdoor_route(
    request: Request,
    payload: OutdoorRouteRequest,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OutdoorRouteResultOut:
    """Compute outdoor walking routes via Google Routes API v2."""
    try:
        raw = compute_walking_route(
            db,
            origin_lat=payload.origin_lat,
            origin_lng=payload.origin_lng,
            dest_lat=payload.destination_lat,
            dest_lng=payload.destination_lng,
            compute_alternatives=payload.compute_alternatives,
        )
    except MapsNotConfiguredError as exc:
        return OutdoorRouteResultOut(status="missing_api_key", message=str(exc))
    except MapsRouteNotFoundError as exc:
        return OutdoorRouteResultOut(status="route_unavailable", message=str(exc))
    except (MapsApiError, ValueError) as exc:
        return OutdoorRouteResultOut(status="error", message=str(exc))

    return OutdoorRouteResultOut(
        status="ready",
        provider=raw["provider"],
        origin=raw["origin"],
        destination=raw["destination"],
        primary_route=OutdoorRouteOptionOut(**raw["primary_route"]),
        alternative_routes=[OutdoorRouteOptionOut(**opt) for opt in raw["alternative_routes"]],
        cached=bool(raw.get("cached", False)),
    )


@router.post("/hybrid-route", response_model=HybridRouteResponseOut)
@limiter.limit(_maps_limit)
def compute_hybrid_route_endpoint(
    request: Request,
    payload: HybridRouteRequest,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> HybridRouteResponseOut:
    """Intelligently compute indoor-only, outdoor-only, or hybrid route."""
    try:
        return compute_hybrid_route(db, payload, public_only=False)
    except UnknownNodeError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except UnreachableError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/geocode", response_model=GeocodeResponseOut)
@limiter.limit(_maps_limit)
def geocode_endpoint(
    request: Request,
    address: str | None = Query(default=None, max_length=300),
    lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    lng: float | None = Query(default=None, ge=-180.0, le=180.0),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GeocodeResponseOut:
    """Cached forward or reverse geocoding via Google Geocoding API."""
    if not address and (lat is None or lng is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide either 'address' or both 'lat' and 'lng'.",
        )
    try:
        raw = geocode_lookup(db, address=address, lat=lat, lng=lng)
    except MapsNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except MapsApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    return GeocodeResponseOut(
        mode=raw["mode"],
        results=[GeocodeResultOut(**r) for r in raw["results"]],
        cached=bool(raw.get("cached", False)),
    )


# ---------------------------------------------------------------------------
# Public Visitor Navigation (Read-only, public campus destinations only)
# ---------------------------------------------------------------------------


@public_router.get("/maps-config", response_model=MapsConfigOut)
def get_public_maps_config(db: Session = Depends(get_db)) -> MapsConfigOut:
    return build_maps_config(db, public_only=True)


@public_router.get("/locations", response_model=list[CampusLocationOut])
def list_public_campus_locations(
    q: str | None = Query(default=None),
    location_type: str | None = Query(default=None, alias="type"),
    db: Session = Depends(get_db),
) -> list[CampusLocationOut]:
    items = search_campus_locations(
        db, q=q or "", public_only=True, location_type=location_type
    )
    return [to_location_out(loc) for loc in items]


@public_router.get("/search", response_model=UnifiedSearchOut)
@limiter.limit(_maps_limit)
def search_public_locations(
    request: Request,
    q: str = Query(default="", max_length=200),
    db: Session = Depends(get_db),
) -> UnifiedSearchOut:
    campus_matches = search_campus_locations(db, q=q, public_only=True)
    return UnifiedSearchOut(
        query=q,
        campus_locations=[to_location_out(loc) for loc in campus_matches],
        external_places=[],
        external_status="skipped",
    )


@public_router.get("/buildings", response_model=list[BuildingSummaryOut])
def get_public_buildings() -> list[BuildingSummaryOut]:
    graph = get_campus_graph()
    return [BuildingSummaryOut(**b) for b in list_buildings(graph)]


@public_router.get("/floors/{building_id}", response_model=BuildingFloorsOut)
def get_public_floors_for_building(building_id: str) -> BuildingFloorsOut:
    graph = get_campus_graph()
    try:
        data = get_building_floors(graph, building_id)
    except UnknownBuildingError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return BuildingFloorsOut(**data)


@public_router.post("/hybrid-route", response_model=HybridRouteResponseOut)
@limiter.limit(_maps_limit)
def compute_public_hybrid_route(
    request: Request,
    payload: HybridRouteRequest,
    db: Session = Depends(get_db),
) -> HybridRouteResponseOut:
    """Visitor-safe hybrid routing restricted to public campus destinations."""
    try:
        return compute_hybrid_route(db, payload, public_only=True)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except UnknownNodeError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except UnreachableError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
