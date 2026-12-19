from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

LocationType = Literal[
    "gate",
    "building",
    "academic_block",
    "admin_block",
    "library",
    "laboratory",
    "classroom",
    "office",
    "canteen",
    "auditorium",
    "parking",
    "hostel",
    "sports",
    "facility",
    "entrance",
]


class LatLng(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)


class CampusLocationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    location_type: str
    latitude: float | None = None
    longitude: float | None = None
    building_id: str | None = None
    building_name: str | None = None
    floor_number: str | None = None
    room_number: str | None = None
    description: str = ""
    entrance_info: str | None = None
    entrance_node_id: str | None = None
    indoor_node_id: str | None = None
    office_id: str | None = None
    place_id: str | None = None
    is_public: bool = True
    is_entrance: bool = False
    has_coordinates: bool = False
    updated_at: datetime | None = None


class CampusLocationCreate(BaseModel):
    id: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9][a-z0-9_-]*$")
    name: str = Field(min_length=2, max_length=160)
    location_type: LocationType
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    building_id: str | None = Field(default=None, max_length=80)
    building_name: str | None = Field(default=None, max_length=120)
    floor_number: str | None = Field(default=None, max_length=40)
    room_number: str | None = Field(default=None, max_length=40)
    description: str = Field(default="", max_length=1000)
    entrance_info: str | None = Field(default=None, max_length=500)
    entrance_node_id: str | None = Field(default=None, max_length=80)
    indoor_node_id: str | None = Field(default=None, max_length=80)
    office_id: str | None = Field(default=None, max_length=80)
    place_id: str | None = Field(default=None, max_length=160)
    is_public: bool = True
    is_entrance: bool = False

    @field_validator("longitude")
    @classmethod
    def check_lat_lng_pair(cls, v: float | None, info) -> float | None:
        lat = info.data.get("latitude")
        if (lat is None) != (v is None):
            raise ValueError("Provide both latitude and longitude together, or leave both empty.")
        return v


class CampusLocationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    location_type: LocationType | None = None
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    building_id: str | None = Field(default=None, max_length=80)
    building_name: str | None = Field(default=None, max_length=120)
    floor_number: str | None = Field(default=None, max_length=40)
    room_number: str | None = Field(default=None, max_length=40)
    description: str | None = Field(default=None, max_length=1000)
    entrance_info: str | None = Field(default=None, max_length=500)
    entrance_node_id: str | None = Field(default=None, max_length=80)
    indoor_node_id: str | None = Field(default=None, max_length=80)
    office_id: str | None = Field(default=None, max_length=80)
    place_id: str | None = Field(default=None, max_length=160)
    is_public: bool | None = None
    is_entrance: bool | None = None


class MapsConfigOut(BaseModel):
    browser_maps_configured: bool
    browser_api_key: str | None = None
    map_id: str | None = None
    server_routes_configured: bool
    campus_center: LatLng | None = None
    campus_default_zoom: int = 17
    campus_boundary: list[LatLng] = Field(default_factory=list)
    default_gate_id: str = "main-gate"
    configured_locations_count: int = 0
    total_locations_count: int = 0
    missing_coordinates_count: int = 0
    missing_coordinate_ids: list[str] = Field(default_factory=list)


class ExternalPlaceOut(BaseModel):
    place_id: str
    name: str
    formatted_address: str | None = None
    latitude: float
    longitude: float
    primary_type: str | None = None
    types: list[str] = Field(default_factory=list)


class UnifiedSearchOut(BaseModel):
    query: str
    campus_locations: list[CampusLocationOut] = Field(default_factory=list)
    external_places: list[ExternalPlaceOut] = Field(default_factory=list)
    external_status: Literal["skipped", "ok", "missing_api_key", "error"] = "skipped"
    external_message: str | None = None
    cached: bool = False


class OutdoorRouteRequest(BaseModel):
    origin_lat: float = Field(ge=-90.0, le=90.0)
    origin_lng: float = Field(ge=-180.0, le=180.0)
    destination_lat: float = Field(ge=-90.0, le=90.0)
    destination_lng: float = Field(ge=-180.0, le=180.0)
    compute_alternatives: bool = True


class OutdoorRouteStepOut(BaseModel):
    instruction: str
    distance_m: float
    duration_s: float
    maneuver: str | None = None
    start_lat: float | None = None
    start_lng: float | None = None
    end_lat: float | None = None
    end_lng: float | None = None


class OutdoorRouteOptionOut(BaseModel):
    index: int
    label: str
    route_labels: list[str] = Field(default_factory=list)
    distance_m: float
    duration_seconds: float
    estimated_minutes: float
    encoded_polyline: str
    steps: list[OutdoorRouteStepOut] = Field(default_factory=list)


class OutdoorRouteResultOut(BaseModel):
    status: Literal[
        "ready",
        "missing_api_key",
        "missing_coordinates",
        "route_unavailable",
        "error",
    ]
    message: str | None = None
    provider: str | None = None
    origin: LatLng | None = None
    destination: LatLng | None = None
    primary_route: OutdoorRouteOptionOut | None = None
    alternative_routes: list[OutdoorRouteOptionOut] = Field(default_factory=list)
    missing_coordinate_locations: list[str] = Field(default_factory=list)
    cached: bool = False


class HybridRouteRequest(BaseModel):
    origin_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    origin_lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    source_location_id: str | None = None
    source_node_id: str | None = None
    destination_location_id: str | None = None
    destination_node_id: str | None = None
    destination_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    destination_lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    destination_label: str | None = None
    accessible: bool = False
    compute_alternatives: bool = True

    @field_validator("origin_lng")
    @classmethod
    def check_origin_pair(cls, v: float | None, info) -> float | None:
        if (info.data.get("origin_lat") is None) != (v is None):
            raise ValueError("Provide both origin_lat and origin_lng together.")
        return v

    @field_validator("destination_lng")
    @classmethod
    def check_dest_pair(cls, v: float | None, info) -> float | None:
        if (info.data.get("destination_lat") is None) != (v is None):
            raise ValueError("Provide both destination_lat and destination_lng together.")
        return v


class TransitionPointOut(BaseModel):
    building_id: str | None = None
    building_name: str
    entrance_location_id: str | None = None
    entrance_node_id: str
    entrance_name: str
    entrance_info: str | None = None
    qr_code: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    handover_instruction: str


class IndoorRouteSegmentOut(BaseModel):
    source_node_id: str
    destination_node_id: str
    floor_number: str | None = None
    room_number: str | None = None
    path: list[str]
    steps: list[dict]
    total_distance_m: float
    estimated_minutes: float
    accessible: bool
    buildings_crossed: list[str]


class HybridRouteResponseOut(BaseModel):
    mode: Literal["indoor_only", "outdoor_only", "hybrid"]
    destination_name: str
    destination_location: CampusLocationOut | None = None
    source_location: CampusLocationOut | None = None
    outdoor: OutdoorRouteResultOut | None = None
    transition: TransitionPointOut | None = None
    indoor: IndoorRouteSegmentOut | None = None
    combined_distance_m: float | None = None
    combined_estimated_minutes: float | None = None
    notes: list[str] = Field(default_factory=list)


class GeocodeResultOut(BaseModel):
    place_id: str | None = None
    formatted_address: str | None = None
    latitude: float
    longitude: float
    types: list[str] = Field(default_factory=list)


class GeocodeResponseOut(BaseModel):
    mode: Literal["forward", "reverse"]
    results: list[GeocodeResultOut] = Field(default_factory=list)
    cached: bool = False
