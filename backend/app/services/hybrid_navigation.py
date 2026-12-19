from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.campus import CampusLocation
from app.schemas.maps import (
    CampusLocationOut,
    HybridRouteRequest,
    HybridRouteResponseOut,
    IndoorRouteSegmentOut,
    LatLng,
    MapsConfigOut,
    OutdoorRouteOptionOut,
    OutdoorRouteResultOut,
    TransitionPointOut,
)
from app.services.google_maps import (
    MapsApiError,
    MapsNotConfiguredError,
    MapsRouteNotFoundError,
    compute_walking_route,
    parse_campus_boundary,
    validate_lat_lng,
)
from app.services.navigation import (
    CampusGraph,
    UnknownNodeError,
    UnreachableError,
    find_shortest_path,
    get_campus_graph,
)


def to_location_out(loc: CampusLocation) -> CampusLocationOut:
    has_coords = loc.latitude is not None and loc.longitude is not None
    return CampusLocationOut(
        id=loc.id,
        name=loc.name,
        location_type=loc.location_type,
        latitude=loc.latitude,
        longitude=loc.longitude,
        building_id=loc.building_id,
        building_name=loc.building_name,
        floor_number=loc.floor_number,
        room_number=loc.room_number,
        description=loc.description,
        entrance_info=loc.entrance_info,
        entrance_node_id=loc.entrance_node_id,
        indoor_node_id=loc.indoor_node_id,
        office_id=loc.office_id,
        place_id=loc.place_id,
        is_public=loc.is_public,
        is_entrance=loc.is_entrance,
        has_coordinates=has_coords,
        updated_at=loc.updated_at,
    )


def get_campus_center(db: Session) -> LatLng | None:
    """Return configured campus center or centroid of real DB coordinates; else None."""
    if settings.campus_center_lat is not None and settings.campus_center_lng is not None:
        try:
            lat, lng = validate_lat_lng(settings.campus_center_lat, settings.campus_center_lng)
            return LatLng(lat=lat, lng=lng)
        except ValueError:
            pass

    coords = [
        (loc.latitude, loc.longitude)
        for loc in db.scalars(select(CampusLocation)).all()
        if loc.latitude is not None and loc.longitude is not None
    ]
    if not coords:
        return None
    avg_lat = sum(c[0] for c in coords) / len(coords)
    avg_lng = sum(c[1] for c in coords) / len(coords)
    return LatLng(lat=round(avg_lat, 6), lng=round(avg_lng, 6))


def build_maps_config(db: Session, public_only: bool = False) -> MapsConfigOut:
    """Build browser-safe Google Maps config. Never exposes server API key."""
    stmt = select(CampusLocation).order_by(CampusLocation.name)
    if public_only:
        stmt = stmt.where(CampusLocation.is_public.is_(True))
    locations = db.scalars(stmt).all()
    missing_ids = [
        loc.id for loc in locations if loc.latitude is None or loc.longitude is None
    ]
    configured_count = len(locations) - len(missing_ids)

    browser_key = (settings.google_maps_browser_api_key or "").strip() or None
    server_key = (settings.google_maps_server_api_key or "").strip()
    boundary = [LatLng(**pt) for pt in parse_campus_boundary()]

    return MapsConfigOut(
        browser_maps_configured=bool(browser_key),
        browser_api_key=browser_key,
        map_id=(settings.google_maps_map_id or "").strip() or None,
        server_routes_configured=bool(server_key),
        campus_center=get_campus_center(db),
        campus_default_zoom=settings.campus_default_zoom,
        campus_boundary=boundary,
        default_gate_id=settings.default_campus_gate_id,
        configured_locations_count=configured_count,
        total_locations_count=len(locations),
        missing_coordinates_count=len(missing_ids),
        missing_coordinate_ids=missing_ids,
    )


def search_campus_locations(
    db: Session,
    q: str,
    public_only: bool = False,
    location_type: str | None = None,
    has_coords: bool | None = None,
) -> list[CampusLocation]:
    stmt = select(CampusLocation)
    if public_only:
        stmt = stmt.where(CampusLocation.is_public.is_(True))
    if location_type and location_type.strip():
        stmt = stmt.where(CampusLocation.location_type == location_type.strip().lower())
    items = list(db.scalars(stmt.order_by(CampusLocation.name)).all())

    if has_coords is True:
        items = [l for l in items if l.latitude is not None and l.longitude is not None]
    elif has_coords is False:
        items = [l for l in items if l.latitude is None or l.longitude is None]

    needle = (q or "").strip().lower()
    if not needle:
        return items

    def score(loc: CampusLocation) -> tuple[int, str]:
        name_l = loc.name.lower()
        id_l = loc.id.lower()
        b_l = (loc.building_name or "").lower()
        r_l = (loc.room_number or "").lower()
        t_l = loc.location_type.lower()
        d_l = (loc.description or "").lower()
        if name_l == needle or id_l == needle:
            return (0, name_l)
        if name_l.startswith(needle):
            return (1, name_l)
        if needle in name_l or needle in r_l:
            return (2, name_l)
        if needle in b_l or needle in t_l or needle in id_l:
            return (3, name_l)
        if needle in d_l:
            return (4, name_l)
        return (99, name_l)

    scored = [(score(loc), loc) for loc in items]
    matched = [pair for pair in scored if pair[0][0] < 99]
    matched.sort(key=lambda pair: pair[0])
    return [pair[1] for pair in matched]


def _qr_for_node(graph: CampusGraph, node_id: str) -> str | None:
    for code, mapped_id in graph.qr_codes.items():
        if mapped_id == node_id:
            return code
    return None


def _building_entrance_location(
    db: Session,
    building_id: str | None,
    entrance_node_id: str | None,
) -> CampusLocation | None:
    if building_id:
        loc = db.get(CampusLocation, building_id)
        if loc is not None:
            return loc
    if entrance_node_id:
        stmt = select(CampusLocation).where(
            CampusLocation.entrance_node_id == entrance_node_id,
            CampusLocation.is_entrance.is_(True),
        )
        loc = db.scalar(stmt)
        if loc is not None:
            return loc
    return None


def _attempt_outdoor_route(
    db: Session,
    origin_lat: float | None,
    origin_lng: float | None,
    origin_label: str,
    dest_lat: float | None,
    dest_lng: float | None,
    dest_label: str,
    compute_alternatives: bool,
) -> OutdoorRouteResultOut:
    missing: list[str] = []
    if origin_lat is None or origin_lng is None:
        missing.append(origin_label)
    if dest_lat is None or dest_lng is None:
        missing.append(dest_label)
    if missing:
        return OutdoorRouteResultOut(
            status="missing_coordinates",
            message=(
                f"Real GPS coordinates are not yet configured for: {', '.join(missing)}. "
                "Add coordinates via Management Locations or environment configuration to enable Google Maps walking directions."
            ),
            missing_coordinate_locations=missing,
        )

    try:
        raw = compute_walking_route(
            db,
            origin_lat=float(origin_lat),
            origin_lng=float(origin_lng),
            dest_lat=float(dest_lat),
            dest_lng=float(dest_lng),
            compute_alternatives=compute_alternatives,
        )
    except MapsNotConfiguredError as exc:
        return OutdoorRouteResultOut(
            status="missing_api_key",
            message=str(exc),
            origin=LatLng(lat=float(origin_lat), lng=float(origin_lng)),
            destination=LatLng(lat=float(dest_lat), lng=float(dest_lng)),
        )
    except MapsRouteNotFoundError as exc:
        return OutdoorRouteResultOut(
            status="route_unavailable",
            message=str(exc),
            origin=LatLng(lat=float(origin_lat), lng=float(origin_lng)),
            destination=LatLng(lat=float(dest_lat), lng=float(dest_lng)),
        )
    except (MapsApiError, ValueError) as exc:
        return OutdoorRouteResultOut(
            status="error",
            message=str(exc),
            origin=LatLng(lat=float(origin_lat), lng=float(origin_lng)),
            destination=LatLng(lat=float(dest_lat), lng=float(dest_lng)),
        )

    return OutdoorRouteResultOut(
        status="ready",
        provider=raw["provider"],
        origin=LatLng(**raw["origin"]),
        destination=LatLng(**raw["destination"]),
        primary_route=OutdoorRouteOptionOut(**raw["primary_route"]),
        alternative_routes=[OutdoorRouteOptionOut(**opt) for opt in raw["alternative_routes"]],
        cached=bool(raw.get("cached", False)),
    )


def _compute_indoor_segment(
    graph: CampusGraph,
    source_node_id: str,
    dest_node_id: str,
    accessible: bool,
    dest_loc: CampusLocation | None,
) -> IndoorRouteSegmentOut:
    res = find_shortest_path(
        graph,
        source_id=source_node_id,
        destination_id=dest_node_id,
        accessible=accessible,
    )
    dest_node = graph.nodes.get(dest_node_id, {})
    return IndoorRouteSegmentOut(
        source_node_id=source_node_id,
        destination_node_id=dest_node_id,
        floor_number=(dest_loc.floor_number if dest_loc and dest_loc.floor_number else dest_node.get("floor")),
        room_number=(dest_loc.room_number if dest_loc else None),
        path=res["path"],
        steps=res["steps"],
        total_distance_m=res["total_distance_m"],
        estimated_minutes=res["estimated_minutes"],
        accessible=res["accessible"],
        buildings_crossed=res["buildings_crossed"],
    )


def compute_hybrid_route(
    db: Session,
    payload: HybridRouteRequest,
    public_only: bool = False,
) -> HybridRouteResponseOut:
    """Compute indoor-only, outdoor-only, or hybrid outdoor->entrance->indoor route."""
    graph = get_campus_graph()
    notes: list[str] = []

    # Resolve source
    source_loc: CampusLocation | None = None
    source_node_id = payload.source_node_id
    origin_lat = payload.origin_lat
    origin_lng = payload.origin_lng
    origin_label = "Current location"

    if payload.source_location_id:
        source_loc = db.get(CampusLocation, payload.source_location_id)
        if source_loc is None:
            raise UnknownNodeError(f"Unknown source location: '{payload.source_location_id}'")
        if public_only and not source_loc.is_public:
            raise UnknownNodeError("Selected starting location is not available for visitors.")
        origin_label = source_loc.name
        if origin_lat is None and source_loc.latitude is not None and source_loc.longitude is not None:
            origin_lat = source_loc.latitude
            origin_lng = source_loc.longitude
        if not source_node_id and source_loc.indoor_node_id:
            source_node_id = source_loc.indoor_node_id
    elif source_node_id:
        if source_node_id not in graph.nodes:
            raise UnknownNodeError(f"Unknown source node: '{source_node_id}'")
        origin_label = graph.nodes[source_node_id]["name"]
        matched_loc = db.scalar(
            select(CampusLocation).where(CampusLocation.indoor_node_id == source_node_id)
        )
        if matched_loc is not None:
            source_loc = matched_loc
            if origin_lat is None and matched_loc.latitude is not None and matched_loc.longitude is not None:
                origin_lat = matched_loc.latitude
                origin_lng = matched_loc.longitude
    elif origin_lat is None or origin_lng is None:
        # Default to campus main gate when nothing explicit is supplied
        gate = db.get(CampusLocation, settings.default_campus_gate_id)
        if gate is not None:
            source_loc = gate
            origin_label = gate.name
            origin_lat = gate.latitude
            origin_lng = gate.longitude

    # Resolve destination
    dest_loc: CampusLocation | None = None
    dest_node_id = payload.destination_node_id
    dest_lat = payload.destination_lat
    dest_lng = payload.destination_lng
    dest_name = payload.destination_label or "Destination"

    if payload.destination_location_id:
        dest_loc = db.get(CampusLocation, payload.destination_location_id)
        if dest_loc is None:
            raise UnknownNodeError(f"Unknown destination location: '{payload.destination_location_id}'")
        if public_only and not dest_loc.is_public:
            raise PermissionError("This campus destination is restricted. Please sign in for full access.")
        dest_name = dest_loc.name
        if dest_lat is None and dest_loc.latitude is not None and dest_loc.longitude is not None:
            dest_lat = dest_loc.latitude
            dest_lng = dest_loc.longitude
        if not dest_node_id and dest_loc.indoor_node_id:
            dest_node_id = dest_loc.indoor_node_id
    elif dest_node_id:
        if dest_node_id not in graph.nodes:
            raise UnknownNodeError(f"Unknown destination node: '{dest_node_id}'")
        dest_name = graph.nodes[dest_node_id]["name"]
        matched_dest = db.scalar(
            select(CampusLocation).where(CampusLocation.indoor_node_id == dest_node_id)
        )
        if matched_dest is not None:
            if public_only and not matched_dest.is_public:
                raise PermissionError("This campus destination is restricted. Please sign in for full access.")
            dest_loc = matched_dest
            dest_name = matched_dest.name
            if dest_lat is None and matched_dest.latitude is not None and matched_dest.longitude is not None:
                dest_lat = matched_dest.latitude
                dest_lng = matched_dest.longitude
    elif dest_lat is None or dest_lng is None:
        raise UnknownNodeError("Provide a destination location, indoor node, or destination coordinates.")

    # CASE 1: Indoor-only (explicit indoor source AND indoor destination, no GPS override)
    if (
        source_node_id
        and dest_node_id
        and payload.origin_lat is None
        and source_node_id in graph.nodes
        and dest_node_id in graph.nodes
    ):
        indoor = _compute_indoor_segment(
            graph,
            source_node_id=source_node_id,
            dest_node_id=dest_node_id,
            accessible=payload.accessible,
            dest_loc=dest_loc,
        )
        return HybridRouteResponseOut(
            mode="indoor_only",
            destination_name=dest_name,
            destination_location=to_location_out(dest_loc) if dest_loc else None,
            source_location=to_location_out(source_loc) if source_loc else None,
            indoor=indoor,
            combined_distance_m=indoor.total_distance_m,
            combined_estimated_minutes=indoor.estimated_minutes,
            notes=[
                "Route uses CAMPUS360's indoor graph (Dijkstra shortest path) across connected floors."
            ],
        )

    # CASE 2: Outdoor-only (destination has no indoor node)
    if not dest_node_id or dest_node_id not in graph.nodes:
        outdoor = _attempt_outdoor_route(
            db,
            origin_lat=origin_lat,
            origin_lng=origin_lng,
            origin_label=origin_label,
            dest_lat=dest_lat,
            dest_lng=dest_lng,
            dest_label=dest_name,
            compute_alternatives=payload.compute_alternatives,
        )
        combined_dist = outdoor.primary_route.distance_m if outdoor.primary_route else None
        combined_min = outdoor.primary_route.estimated_minutes if outdoor.primary_route else None
        if outdoor.status != "ready" and outdoor.message:
            notes.append(outdoor.message)
        return HybridRouteResponseOut(
            mode="outdoor_only",
            destination_name=dest_name,
            destination_location=to_location_out(dest_loc) if dest_loc else None,
            source_location=to_location_out(source_loc) if source_loc else None,
            outdoor=outdoor,
            combined_distance_m=combined_dist,
            combined_estimated_minutes=combined_min,
            notes=notes,
        )

    # CASE 3: Hybrid (outdoor origin -> building entrance -> indoor Dijkstra -> room/lab/office)
    dest_node = graph.nodes[dest_node_id]
    building_name = (dest_loc.building_name if dest_loc and dest_loc.building_name else dest_node["building"])
    building_id = dest_loc.building_id if dest_loc else None
    entrance_node_id = (dest_loc.entrance_node_id if dest_loc else None)

    if not entrance_node_id:
        for b in graph.buildings:
            if b["name"] == building_name:
                building_id = building_id or b["id"]
                candidate = next(
                    (
                        n["id"]
                        for n in graph.nodes.values()
                        if n["building"] == building_name and n.get("type") == "entrance"
                    ),
                    None,
                )
                entrance_node_id = candidate
                break

    if not entrance_node_id or entrance_node_id not in graph.nodes:
        # Safety fallback: run indoor route from source if available, else destination building node
        raise UnreachableError(f"No building entrance anchor configured for '{dest_name}'.")

    entrance_node = graph.nodes[entrance_node_id]
    entrance_loc = _building_entrance_location(db, building_id, entrance_node_id)
    entrance_lat = entrance_loc.latitude if entrance_loc and entrance_loc.latitude is not None else dest_lat
    entrance_lng = entrance_loc.longitude if entrance_loc and entrance_loc.longitude is not None else dest_lng
    entrance_label = entrance_loc.name if entrance_loc else entrance_node["name"]
    qr_code = _qr_for_node(graph, entrance_node_id)

    outdoor = _attempt_outdoor_route(
        db,
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        origin_label=origin_label,
        dest_lat=entrance_lat,
        dest_lng=entrance_lng,
        dest_label=f"{entrance_label} (building entrance)",
        compute_alternatives=payload.compute_alternatives,
    )

    indoor = _compute_indoor_segment(
        graph,
        source_node_id=entrance_node_id,
        dest_node_id=dest_node_id,
        accessible=payload.accessible,
        dest_loc=dest_loc,
    )

    qr_hint = f" (QR anchor: {qr_code})" if qr_code else ""
    handover_instruction = (
        f"When you arrive at {entrance_node['name']}{qr_hint}, switch to CAMPUS360 Indoor Navigation "
        f"to follow the floor plan to {dest_name} (Floor {indoor.floor_number or dest_node.get('floor')})."
    )
    transition = TransitionPointOut(
        building_id=building_id,
        building_name=building_name,
        entrance_location_id=entrance_loc.id if entrance_loc else None,
        entrance_node_id=entrance_node_id,
        entrance_name=entrance_node["name"],
        entrance_info=(
            dest_loc.entrance_info
            if dest_loc and dest_loc.entrance_info
            else (entrance_loc.entrance_info if entrance_loc else None)
        ),
        qr_code=qr_code,
        latitude=entrance_lat,
        longitude=entrance_lng,
        handover_instruction=handover_instruction,
    )

    if outdoor.status == "ready" and outdoor.primary_route is not None:
        combined_dist: float | None = round(
            outdoor.primary_route.distance_m + indoor.total_distance_m, 1
        )
        combined_min: float | None = round(
            outdoor.primary_route.estimated_minutes + indoor.estimated_minutes, 1
        )
    else:
        combined_dist = None
        combined_min = None
        if outdoor.message:
            notes.append(outdoor.message)
        notes.append(
            "Indoor route from the building entrance to the selected room is computed using CAMPUS360's verified floor graph."
        )

    return HybridRouteResponseOut(
        mode="hybrid",
        destination_name=dest_name,
        destination_location=to_location_out(dest_loc) if dest_loc else None,
        source_location=to_location_out(source_loc) if source_loc else None,
        outdoor=outdoor,
        transition=transition,
        indoor=indoor,
        combined_distance_m=combined_dist,
        combined_estimated_minutes=combined_min,
        notes=notes,
    )
