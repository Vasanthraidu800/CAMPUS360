from __future__ import annotations

import heapq
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


class UnknownNodeError(ValueError):
    """Raised when source_id or destination_id is not in the graph."""


class UnreachableError(LookupError):
    """Raised when no valid path exists between source and destination."""


class UnknownQRCodeError(LookupError):
    """Raised when a QR code is not found."""


class UnknownBuildingError(LookupError):
    """Raised when a building_id is not found."""


@dataclass(frozen=True)
class GraphEdge:
    from_id: str
    to_id: str
    distance_m: float
    accessible: bool
    kind: str
    instruction: str


class CampusGraph:
    """In-memory campus indoor/outdoor navigation graph."""

    def __init__(self, data: dict[str, Any]) -> None:
        self.buildings: list[dict[str, Any]] = data.get("buildings", [])
        self.qr_codes: dict[str, str] = data.get("qr_codes", {})
        self.nodes: dict[str, dict[str, Any]] = {
            n["id"]: n for n in data.get("nodes", [])
        }
        self.raw_edges: list[dict[str, Any]] = data.get("edges", [])
        self.adj: dict[str, list[GraphEdge]] = {nid: [] for nid in self.nodes}

        for edge in self.raw_edges:
            u = edge["from"]
            v = edge["to"]
            dist = float(edge["distance_m"])
            acc = bool(edge["accessible"])
            kind = edge["kind"]
            instr = edge["instruction"]

            self.adj.setdefault(u, []).append(
                GraphEdge(
                    from_id=u,
                    to_id=v,
                    distance_m=dist,
                    accessible=acc,
                    kind=kind,
                    instruction=instr,
                )
            )
            rev_instr = _reverse_instruction(
                self.nodes.get(u, {}), self.nodes.get(v, {}), dist, kind
            )
            self.adj.setdefault(v, []).append(
                GraphEdge(
                    from_id=v,
                    to_id=u,
                    distance_m=dist,
                    accessible=acc,
                    kind=kind,
                    instruction=rev_instr,
                )
            )


def _reverse_instruction(
    orig_from: dict[str, Any],
    orig_to: dict[str, Any],
    distance_m: float,
    kind: str,
) -> str:
    dest_name = orig_from.get("name", orig_from.get("id", "destination"))
    dest_floor = orig_from.get("floor", "")
    building = orig_from.get("building", "")
    if kind == "lift":
        return f"Take the {building} lift to Floor {dest_floor}"
    if kind == "stairs":
        return f"Take the {building} stairs to Floor {dest_floor}"
    if kind == "outdoor":
        return f"Walk across the central courtyard to {dest_name}"
    if kind == "ramp":
        return f"Take the accessible ramp to {dest_name}"
    return f"Walk {int(distance_m) if distance_m.is_integer() else distance_m} m to {dest_name}"


def _default_graph_path() -> Path:
    import os
    env = os.getenv("CAMPUS_GRAPH_PATH")
    if env:
        return Path(env)
    for parent in Path(__file__).resolve().parents:
        cand = parent / "data" / "seed" / "campus_graph.json"
        if cand.exists():
            return cand
    return Path(__file__).resolve().parents[3] / "data" / "seed" / "campus_graph.json"


_cached_graph: CampusGraph | None = None


def get_campus_graph(path: Path | None = None) -> CampusGraph:
    global _cached_graph
    if path is not None:
        with path.open("r", encoding="utf-8") as f:
            return CampusGraph(json.load(f))
    if _cached_graph is None:
        graph_path = _default_graph_path()
        with graph_path.open("r", encoding="utf-8") as f:
            _cached_graph = CampusGraph(json.load(f))
    return _cached_graph


def find_shortest_path(
    graph: CampusGraph,
    source_id: str,
    destination_id: str,
    accessible: bool = False,
) -> dict[str, Any]:
    """Run Dijkstra's algorithm over the campus graph and build turn-by-turn steps."""
    if source_id not in graph.nodes:
        raise UnknownNodeError(f"Unknown source node: '{source_id}'")
    if destination_id not in graph.nodes:
        raise UnknownNodeError(f"Unknown destination node: '{destination_id}'")

    if source_id == destination_id:
        node = graph.nodes[source_id]
        return {
            "path": [source_id],
            "steps": [],
            "total_distance_m": 0.0,
            "estimated_minutes": 0.0,
            "accessible": accessible,
            "buildings_crossed": [node["building"]],
        }

    dist: dict[str, float] = {source_id: 0.0}
    prev_edge: dict[str, GraphEdge] = {}
    heap: list[tuple[float, str]] = [(0.0, source_id)]
    visited: set[str] = set()

    while heap:
        d, u = heapq.heappop(heap)
        if u in visited:
            continue
        visited.add(u)
        if u == destination_id:
            break

        for edge in graph.adj.get(u, []):
            if accessible and not edge.accessible:
                continue
            nd = d + edge.distance_m
            if nd < dist.get(edge.to_id, float("inf")):
                dist[edge.to_id] = nd
                prev_edge[edge.to_id] = edge
                heapq.heappush(heap, (nd, edge.to_id))

    if destination_id not in dist:
        reason = (
            "No accessible route exists between these locations."
            if accessible
            else "No route exists between these locations."
        )
        raise UnreachableError(reason)

    # Reconstruct edge sequence
    edges_taken: list[GraphEdge] = []
    curr = destination_id
    while curr != source_id:
        e = prev_edge[curr]
        edges_taken.append(e)
        curr = e.from_id
    edges_taken.reverse()

    path = [source_id] + [e.to_id for e in edges_taken]
    steps = _build_turn_by_turn_steps(graph, edges_taken)
    total_distance_m = round(sum(s["distance_m"] for s in steps), 2)
    estimated_minutes = round(total_distance_m / 80.0, 1)

    buildings_crossed: list[str] = []
    for nid in path:
        b = graph.nodes[nid]["building"]
        if b not in buildings_crossed:
            buildings_crossed.append(b)

    return {
        "path": path,
        "steps": steps,
        "total_distance_m": total_distance_m,
        "estimated_minutes": estimated_minutes,
        "accessible": accessible,
        "buildings_crossed": buildings_crossed,
    }


def _build_turn_by_turn_steps(
    graph: CampusGraph, edges_taken: list[GraphEdge]
) -> list[dict[str, Any]]:
    """Merge consecutive corridor edges on the same floor; keep floor changes separate."""
    steps: list[dict[str, Any]] = []
    i = 0
    while i < len(edges_taken):
        edge = edges_taken[i]
        from_node = graph.nodes[edge.from_id]
        to_node = graph.nodes[edge.to_id]

        if edge.kind in ("stairs", "lift"):
            steps.append(
                {
                    "from": edge.from_id,
                    "to": edge.to_id,
                    "instruction": edge.instruction,
                    "distance_m": edge.distance_m,
                    "floor_change": True,
                }
            )
            i += 1
            continue

        if edge.kind == "corridor":
            merged_dist = edge.distance_m
            start_id = edge.from_id
            end_id = edge.to_id
            floor = from_node["floor"]
            last_instruction = edge.instruction
            j = i + 1
            while j < len(edges_taken):
                nxt = edges_taken[j]
                nxt_from = graph.nodes[nxt.from_id]
                nxt_to = graph.nodes[nxt.to_id]
                if (
                    nxt.kind == "corridor"
                    and nxt_from["floor"] == floor
                    and nxt_to["floor"] == floor
                    and nxt_from["building"] == from_node["building"]
                ):
                    merged_dist += nxt.distance_m
                    end_id = nxt.to_id
                    last_instruction = nxt.instruction
                    j += 1
                else:
                    break

            if j > i + 1:
                end_name = graph.nodes[end_id]["name"]
                dist_str = (
                    int(merged_dist) if merged_dist.is_integer() else merged_dist
                )
                instruction = f"Walk {dist_str} m along {floor} corridor to {end_name}"
            else:
                instruction = last_instruction

            steps.append(
                {
                    "from": start_id,
                    "to": end_id,
                    "instruction": instruction,
                    "distance_m": round(merged_dist, 2),
                    "floor_change": False,
                }
            )
            i = j
            continue

        # outdoor or ramp
        steps.append(
            {
                "from": edge.from_id,
                "to": edge.to_id,
                "instruction": edge.instruction,
                "distance_m": edge.distance_m,
                "floor_change": False,
            }
        )
        i += 1

    return steps


def resolve_qr_code(graph: CampusGraph, code: str) -> dict[str, Any]:
    node_id = graph.qr_codes.get(code)
    if not node_id or node_id not in graph.nodes:
        raise UnknownQRCodeError(f"Unknown QR code: '{code}'")
    node = graph.nodes[node_id]
    return {
        "code": code,
        "node": node,
        "building": node["building"],
        "floor": node["floor"],
    }


def list_buildings(graph: CampusGraph) -> list[dict[str, Any]]:
    result = []
    for b in graph.buildings:
        b_name = b["name"]
        b_nodes = [n for n in graph.nodes.values() if n["building"] == b_name]
        result.append(
            {
                "id": b["id"],
                "name": b_name,
                "floors": b["floors"],
                "node_count": len(b_nodes),
            }
        )
    return result


def get_building_floors(graph: CampusGraph, building_id: str) -> dict[str, Any]:
    building = next((b for b in graph.buildings if b["id"] == building_id), None)
    if building is None:
        raise UnknownBuildingError(f"Unknown building: '{building_id}'")
    b_name = building["name"]
    nodes = [n for n in graph.nodes.values() if n["building"] == b_name]
    node_ids = {n["id"] for n in nodes}
    edges = [
        e
        for e in graph.raw_edges
        if e["from"] in node_ids and e["to"] in node_ids
    ]
    return {
        "building": building,
        "nodes": nodes,
        "edges": edges,
    }


def list_destinations(
    graph: CampusGraph, q: str | None = None
) -> list[dict[str, Any]]:
    offices = [n for n in graph.nodes.values() if n.get("type") in ("office", "classroom")]
    if q:
        needle = q.strip().lower()
        offices = [
            n
            for n in offices
            if needle in n["name"].lower()
            or needle in n["id"].lower()
            or needle in n["building"].lower()
            or needle in n["floor"].lower()
        ]
    return sorted(offices, key=lambda n: (n["building"], n["floor"], n["name"]))


def get_room_display_info(graph: CampusGraph, node_id: str) -> tuple[str, str | None, str | None, bool]:
    """Return (room_name, building, floor, navigable) for a graph node ID."""
    node = graph.nodes.get(node_id)
    if node is None:
        return node_id, None, None, False
    return node.get("name", node_id), node.get("building"), node.get("floor"), True
