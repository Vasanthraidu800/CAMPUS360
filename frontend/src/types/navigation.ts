export type NavNodeType =
  | "office"
  | "entrance"
  | "junction"
  | "stairs"
  | "lift"
  | "ramp";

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
