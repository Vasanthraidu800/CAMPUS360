export type NavNodeType =
  | "office"
  | "classroom"
  | "entrance"
  | "junction"
  | "stairs"
  | "lift"
  | "ramp";

export type LocationType =
  | "gate"
  | "building"
  | "academic_block"
  | "admin_block"
  | "library"
  | "laboratory"
  | "classroom"
  | "office"
  | "canteen"
  | "auditorium"
  | "parking"
  | "hostel"
  | "sports"
  | "facility"
  | "entrance";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface NavNode {
  id: string;
  name: string;
  building: string;
  floor: string;
  x: number;
  y: number;
  type: NavNodeType | string;
}

export interface NavEdge {
  from: string;
  to: string;
  distance_m: number;
  accessible: boolean;
  kind: "corridor" | "stairs" | "lift" | "ramp" | "outdoor" | string;
  instruction: string;
}

export interface QRResolveResponse {
  code: string;
  node: NavNode;
  building: string;
  floor: string;
}

export interface RouteRequest {
  source_id: string;
  destination_id: string;
  accessible: boolean;
}

export interface RouteStep {
  from: string;
  to: string;
  instruction: string;
  distance_m: number;
  floor_change: boolean;
}

export interface RouteResponse {
  path: string[];
  steps: RouteStep[];
  total_distance_m: number;
  estimated_minutes: number;
  accessible: boolean;
  buildings_crossed: string[];
}

export interface BuildingSummary {
  id: string;
  name: string;
  floors: string[];
  node_count: number;
}

export interface BuildingFloorsResponse {
  building: {
    id: string;
    name: string;
    floors: string[];
  };
  nodes: NavNode[];
  edges: NavEdge[];
}

export interface CampusLocation {
  id: string;
  name: string;
  location_type: LocationType | string;
  latitude: number | null;
  longitude: number | null;
  building_id: string | null;
  building_name: string | null;
  floor_number: string | null;
  room_number: string | null;
  description: string;
  entrance_info: string | null;
  entrance_node_id: string | null;
  indoor_node_id: string | null;
  office_id: string | null;
  place_id: string | null;
  is_public: boolean;
  is_entrance: boolean;
  has_coordinates: boolean;
  updated_at?: string | null;
}

export interface MapsConfigResponse {
  browser_maps_configured: boolean;
  browser_api_key: string | null;
  map_id: string | null;
  server_routes_configured: boolean;
  campus_center: LatLng | null;
  campus_default_zoom: number;
  campus_boundary: LatLng[];
  default_gate_id: string;
  configured_locations_count: number;
  total_locations_count: number;
  missing_coordinates_count: number;
  missing_coordinate_ids: string[];
}

export interface ExternalPlaceResult {
  place_id: string;
  name: string;
  formatted_address: string | null;
  latitude: number;
  longitude: number;
  primary_type: string | null;
  types: string[];
}

export interface UnifiedSearchResponse {
  query: string;
  campus_locations: CampusLocation[];
  external_places: ExternalPlaceResult[];
  external_status: "skipped" | "ok" | "missing_api_key" | "error";
  external_message: string | null;
  cached: boolean;
}

export interface OutdoorRouteStep {
  instruction: string;
  distance_m: number;
  duration_s: number;
  maneuver: string | null;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
}

export interface OutdoorRouteOption {
  index: number;
  label: string;
  route_labels: string[];
  distance_m: number;
  duration_seconds: number;
  estimated_minutes: number;
  encoded_polyline: string;
  steps: OutdoorRouteStep[];
}

export interface OutdoorRouteResult {
  status:
    | "ready"
    | "missing_api_key"
    | "missing_coordinates"
    | "route_unavailable"
    | "error";
  message: string | null;
  provider: string | null;
  origin: LatLng | null;
  destination: LatLng | null;
  primary_route: OutdoorRouteOption | null;
  alternative_routes: OutdoorRouteOption[];
  missing_coordinate_locations: string[];
  cached: boolean;
}

export interface TransitionPoint {
  building_id: string | null;
  building_name: string;
  entrance_location_id: string | null;
  entrance_node_id: string;
  entrance_name: string;
  entrance_info: string | null;
  qr_code: string | null;
  latitude: number | null;
  longitude: number | null;
  handover_instruction: string;
}

export interface IndoorRouteSegment {
  source_node_id: string;
  destination_node_id: string;
  floor_number: string | null;
  room_number: string | null;
  path: string[];
  steps: RouteStep[];
  total_distance_m: number;
  estimated_minutes: number;
  accessible: boolean;
  buildings_crossed: string[];
}

export type HybridMode = "indoor_only" | "outdoor_only" | "hybrid";

export interface HybridRouteResponse {
  mode: HybridMode;
  destination_name: string;
  destination_location: CampusLocation | null;
  source_location: CampusLocation | null;
  outdoor: OutdoorRouteResult | null;
  transition: TransitionPoint | null;
  indoor: IndoorRouteSegment | null;
  combined_distance_m: number | null;
  combined_estimated_minutes: number | null;
  notes: string[];
}

export interface GeocodeResultItem {
  place_id: string | null;
  formatted_address: string | null;
  latitude: number;
  longitude: number;
  types: string[];
}

export interface GeocodeResponse {
  mode: "forward" | "reverse";
  results: GeocodeResultItem[];
  cached: boolean;
}
