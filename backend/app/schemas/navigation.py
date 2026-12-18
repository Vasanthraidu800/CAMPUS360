from pydantic import BaseModel, Field


class NavNodeOut(BaseModel):
    id: str
    name: str
    building: str
    floor: str
    x: float
    y: float
    type: str


class NavEdgeOut(BaseModel):
    from_id: str = Field(alias="from")
    to_id: str = Field(alias="to")
    distance_m: float
    accessible: bool
    kind: str
    instruction: str

    model_config = {"populate_by_name": True}


class QRResolveOut(BaseModel):
    code: str
    node: NavNodeOut
    building: str
    floor: str


class RouteRequest(BaseModel):
    source_id: str
    destination_id: str
    accessible: bool = False


class RouteStepOut(BaseModel):
    from_id: str = Field(alias="from")
    to: str
    instruction: str
    distance_m: float
    floor_change: bool

    model_config = {"populate_by_name": True}


class RouteResponseOut(BaseModel):
    path: list[str]
    steps: list[RouteStepOut]
    total_distance_m: float
    estimated_minutes: float
    accessible: bool
    buildings_crossed: list[str]


class BuildingSummaryOut(BaseModel):
    id: str
    name: str
    floors: list[str]
    node_count: int


class BuildingInfoOut(BaseModel):
    id: str
    name: str
    floors: list[str]


class BuildingFloorsOut(BaseModel):
    building: BuildingInfoOut
    nodes: list[NavNodeOut]
    edges: list[NavEdgeOut]
