from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.security import get_current_user
from app.models.user import User
from app.schemas.navigation import (
    BuildingFloorsOut,
    BuildingSummaryOut,
    NavNodeOut,
    QRResolveOut,
    RouteRequest,
    RouteResponseOut,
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
