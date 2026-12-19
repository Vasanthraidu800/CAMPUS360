import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { NavEdge, NavNode } from "../../types/navigation";

interface FloorPlanSvgProps {
  buildingName: string;
  floor: string;
  nodes: NavNode[];
  edges: NavEdge[];
  routePath: string[];
  sourceId: string;
  destinationId: string;
  onSelectNode?: (nodeId: string) => void;
  highlightedNodeId?: string | null;
}

const PERIMETER_TREES: [number, number, number][] = [
  [1, 16, 1.8],
  [4, 21, 1.3],
  [2, 52, 1.6],
  [3, 86, 1.9],
  [97, 18, 1.7],
  [95, 23, 1.2],
  [98, 56, 1.5],
  [96, 84, 1.8],
  [32, 95, 1.3],
  [70, 96, 1.4],
];

export function FloorPlanSvg({
  buildingName,
  floor,
  nodes,
  edges,
  routePath,
  sourceId,
  destinationId,
  onSelectNode,
  highlightedNodeId,
}: FloorPlanSvgProps) {
  const { t } = useTranslation();
  const descId = useId();

  const floorNodes = nodes.filter(
    (n) => n.building === buildingName && n.floor === floor
  );
  const floorNodeMap = new Map(floorNodes.map((n) => [n.id, n]));

  // Deduplicate undirected edges for cleaner white corridor rendering
  const floorEdges = edges.filter((e, idx, arr) => {
    if (!floorNodeMap.has(e.from) || !floorNodeMap.has(e.to)) return false;
    const key = [e.from, e.to].sort().join("::");
    return (
      idx ===
      arr.findIndex((other) => [other.from, other.to].sort().join("::") === key)
    );
  });

  // Build contiguous polyline point sequences for segments on this floor
  const routeRuns: NavNode[][] = [];
  let currentRun: NavNode[] = [];
  for (const nid of routePath) {
    const node = floorNodeMap.get(nid);
    if (node) {
      currentRun.push(node);
    } else {
      if (currentRun.length >= 2) routeRuns.push(currentRun);
      currentRun = [];
    }
  }
  if (currentRun.length >= 2) routeRuns.push(currentRun);

  const routeSet = new Set(routePath);

  return (
    <svg
      viewBox="-4 8 108 94"
      role="img"
      aria-label={`${buildingName} ${floor}`}
      aria-describedby={descId}
      className="h-full w-full select-none"
      preserveAspectRatio="xMidYMid meet"
    >
      <desc id={descId}>
        {t("a11y.floorSvgDesc", { building: buildingName, floor })}
      </desc>

      {/* Landscaped mint campus rim */}
      <rect x="-12" y="0" width="124" height="110" fill="#E6F5EC" />

      {/* Outer campus walkway lines */}
      <g fill="#FFFFFF" stroke="#DCE2EC" strokeWidth="0.35">
        <rect x="-10" y="10" width="120" height="4.2" />
        <rect x="-10" y="92" width="120" height="4.2" />
      </g>

      {/* Perimeter soft foliage dots */}
      <g opacity="0.7">
        {PERIMETER_TREES.map(([cx, cy, r], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={r}
            fill={idx % 2 === 0 ? "#B7E6CC" : "#A2DCBE"}
          />
        ))}
      </g>

      {/* Main building floor shell with subtle elevation */}
      <rect
        x="7"
        y="19"
        width="87"
        height="71"
        rx="4"
        fill="#0B1F3A"
        opacity="0.06"
      />
      <rect
        x="6"
        y="17.5"
        width="87"
        height="71"
        rx="4"
        fill="#F4F4FA"
        stroke="#C9CBE0"
        strokeWidth="0.7"
      />

      {/* Subtle architectural floor watermark */}
      <text
        x="49.5"
        y="24"
        textAnchor="middle"
        fontSize="2.2"
        fontWeight="600"
        letterSpacing="0.22"
        fill="#64748B"
      >
        {`${buildingName.toUpperCase()} · ${floor}`}
      </text>

      {/* Wide white corridors with soft border casing */}
      {floorEdges.map((edge, idx) => {
        const a = floorNodeMap.get(edge.from)!;
        const b = floorNodeMap.get(edge.to)!;
        return (
          <g key={`corridor-${edge.from}-${edge.to}-${idx}`}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#D5DAE6"
              strokeWidth="4.4"
              strokeLinecap="round"
            />
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#FFFFFF"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={edge.kind === "ramp" ? "2.4 1.6" : undefined}
            />
          </g>
        );
      })}

      {/* Highlighted Active Route — dashed indigo path with white casing */}
      {routeRuns.map((run, idx) => {
        const pts = run.map((n) => `${n.x},${n.y}`).join(" ");
        return (
          <g key={`run-${idx}`}>
            <polyline
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="3.0"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={pts}
            />
            <polyline
              fill="none"
              stroke="#1D4ED8"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="2.4 1.8"
              points={pts}
            />
          </g>
        );
      })}

      {/* Nodes / Rooms */}
      {floorNodes.map((node) => {
        const isStart = node.id === sourceId && routePath.length > 0;
        const isEnd = node.id === destinationId && routePath.length > 0;
        const isHighlighted = node.id === highlightedNodeId;
        const onRoute = routeSet.has(node.id);
        const isRoomLike = node.type === "office" || node.type === "classroom";
        const isClickable = Boolean(onSelectNode) && node.type !== "junction";

        let fill = "#0B1F3A";
        let tag = "";
        if (isRoomLike) {
          fill = isEnd ? "#1D4ED8" : onRoute ? "#1E40AF" : "#7B7FA0";
        } else if (node.type === "lift") {
          fill = "#0369A1";
          tag = "L";
        } else if (node.type === "stairs") {
          fill = "#64748B";
          tag = "S";
        } else if (node.type === "ramp") {
          fill = "#15803D";
          tag = "R";
        } else if (node.type === "entrance") {
          fill = "#15803D";
          tag = "E";
        } else {
          fill = onRoute ? "#1D4ED8" : "#B8BCD0";
        }

        const labelText =
          node.name.length > 22 ? `${node.name.slice(0, 20)}…` : node.name;
        const pillWidth = Math.max(10, Math.min(28, labelText.length * 1.45 + 3.6));

        return (
          <g
            key={node.id}
            role={isClickable ? "button" : undefined}
            tabIndex={isClickable ? 0 : undefined}
            aria-label={isClickable ? node.name : undefined}
            onClick={isClickable ? () => onSelectNode?.(node.id) : undefined}
            onKeyDown={
              isClickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectNode?.(node.id);
                    }
                  }
                : undefined
            }
            className={isClickable ? "cursor-pointer focus:outline-none" : undefined}
          >
            {/* Room card pad behind offices / classrooms matching Figma building pads */}
            {isRoomLike && (
              <rect
                x={node.x - 6.8}
                y={node.y - 4.8}
                width={13.6}
                height={9.6}
                rx={2.1}
                fill={isEnd || isHighlighted ? "#DBEAFE" : "#EFEFF8"}
                stroke={isEnd || isHighlighted ? "#1D4ED8" : "#C4C6DA"}
                strokeWidth={isEnd || isHighlighted ? 0.65 : 0.4}
              />
            )}

            {/* Pulsing / focus ring for Start, End, or Active Step */}
            {isHighlighted && !isStart && !isEnd && (
              <circle
                cx={node.x}
                cy={node.y}
                r={5.0}
                fill="#1D4ED8"
                opacity="0.16"
              />
            )}

            {isStart && (
              <g>
                <circle cx={node.x} cy={node.y} r={3.9} fill="#3B82F6" opacity="0.2" />
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={2.4}
                  fill="#3B82F6"
                  stroke="#FFFFFF"
                  strokeWidth="0.9"
                />
              </g>
            )}

            {isEnd && (
              <g>
                <circle cx={node.x} cy={node.y} r={4.6} fill="#1D4ED8" opacity="0.18" />
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={3.1}
                  fill="#1D4ED8"
                  stroke="#FFFFFF"
                  strokeWidth="0.95"
                />
                <circle cx={node.x} cy={node.y} r={1.0} fill="#FFFFFF" />
              </g>
            )}

            {!isStart && !isEnd && (
              <>
                {node.type === "lift" || node.type === "stairs" ? (
                  <rect
                    x={node.x - 2.8}
                    y={node.y - 2.8}
                    width={5.6}
                    height={5.6}
                    rx={1.3}
                    fill={fill}
                    stroke="#FFFFFF"
                    strokeWidth="0.7"
                  />
                ) : (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={node.type === "junction" ? 1.15 : 2.3}
                    fill={fill}
                    stroke="#FFFFFF"
                    strokeWidth="0.65"
                  />
                )}
                {tag && (
                  <text
                    x={node.x}
                    y={node.y + 0.95}
                    textAnchor="middle"
                    fontSize="2.5"
                    fontWeight="700"
                    fill="#FFFFFF"
                  >
                    {tag}
                  </text>
                )}
              </>
            )}

            {/* White-pill label for non-junction nodes */}
            {node.type !== "junction" && (
              <g>
                <rect
                  x={node.x - pillWidth / 2}
                  y={node.y - (isRoomLike ? 9.8 : 8.2)}
                  width={pillWidth}
                  height={3.9}
                  rx={1.6}
                  fill={isEnd ? "#1D4ED8" : "#FFFFFF"}
                  stroke={isEnd ? "#1D4ED8" : "#E2E8F0"}
                  strokeWidth="0.3"
                />
                <text
                  x={node.x}
                  y={node.y - (isRoomLike ? 7.15 : 5.55)}
                  textAnchor="middle"
                  fontSize="2.2"
                  fontWeight={isRoomLike || isEnd || isStart ? "600" : "500"}
                  fill={isEnd ? "#FFFFFF" : "#0B1F3A"}
                >
                  {labelText}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
