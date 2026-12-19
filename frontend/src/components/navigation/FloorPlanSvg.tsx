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
}

export function FloorPlanSvg({
  buildingName,
  floor,
  nodes,
  edges,
  routePath,
  sourceId,
  destinationId,
}: FloorPlanSvgProps) {
  const { t } = useTranslation();
  const descId = useId();

  const floorNodes = nodes.filter(
    (n) => n.building === buildingName && n.floor === floor
  );
  const floorNodeMap = new Map(floorNodes.map((n) => [n.id, n]));

  const floorEdges = edges.filter(
    (e) => floorNodeMap.has(e.from) && floorNodeMap.has(e.to)
  );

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
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-(--line) bg-(--bg)">
        <svg
          viewBox="-4 8 108 94"
          role="img"
          aria-label={`${buildingName} ${floor}`}
          aria-describedby={descId}
          className="h-64 w-full sm:h-80"
        >
          <desc id={descId}>
            {t("a11y.floorSvgDesc", { building: buildingName, floor })}
          </desc>
          {/* Subtle grid */}
          <defs>
            <pattern
              id="floor-grid"
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 10 0 L 0 0 0 10"
                fill="none"
                stroke="var(--line-strong)"
                strokeOpacity="0.05"
                strokeWidth="0.3"
              />
            </pattern>
          </defs>
          <rect x="-4" y="8" width="108" height="94" fill="url(#floor-grid)" />

          {/* Corridor / Floor Edges */}
          {floorEdges.map((edge, idx) => {
            const a = floorNodeMap.get(edge.from)!;
            const b = floorNodeMap.get(edge.to)!;
            return (
              <line
                key={`${edge.from}-${edge.to}-${idx}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="var(--line-strong)"
                strokeOpacity="0.22"
                strokeWidth="1.1"
                strokeDasharray={edge.kind === "ramp" ? "2 1.5" : undefined}
              />
            );
          })}

          {/* Highlighted Active Route Polylines */}
          {routeRuns.map((run, idx) => (
            <polyline
              key={`run-${idx}`}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={run.map((n) => `${n.x},${n.y}`).join(" ")}
            />
          ))}

          {/* Nodes */}
          {floorNodes.map((node) => {
            const isStart = node.id === sourceId && routePath.length > 0;
            const isEnd = node.id === destinationId && routePath.length > 0;
            const onRoute = routeSet.has(node.id);

            let fill = "var(--ink-2)";
            let tag = "";
            if (node.type === "office") {
              fill = isEnd ? "#B91C1C" : "var(--ink-2)";
            } else if (node.type === "classroom") {
              fill = isEnd ? "#B91C1C" : "#1E40AF";
            } else if (node.type === "lift") {
              fill = "var(--accent)";
              tag = "L";
            } else if (node.type === "stairs") {
              fill = "var(--muted)";
              tag = "S";
            } else if (node.type === "ramp") {
              fill = "#15803D";
              tag = "R";
            } else if (node.type === "entrance") {
              fill = "#15803D";
              tag = "E";
            } else {
              fill = onRoute ? "var(--accent)" : "var(--muted)";
            }

            const r = node.type === "junction" ? 1.5 : 2.6;

            return (
              <g key={node.id}>
                {(isStart || isEnd) && (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={4.3}
                    fill="none"
                    stroke={isStart ? "#16A34A" : "var(--accent)"}
                    strokeWidth="1.2"
                  />
                )}
                {node.type === "lift" || node.type === "stairs" ? (
                  <rect
                    x={node.x - 2.6}
                    y={node.y - 2.6}
                    width={5.2}
                    height={5.2}
                    rx={1.1}
                    fill={fill}
                    stroke="var(--bg)"
                    strokeWidth="0.6"
                  />
                ) : (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={r}
                    fill={fill}
                    stroke="var(--bg)"
                    strokeWidth="0.6"
                  />
                )}

                {tag && (
                  <text
                    x={node.x}
                    y={node.y + 0.9}
                    textAnchor="middle"
                    fontSize="2.5"
                    fontWeight="700"
                    fill="var(--on-solid)"
                  >
                    {tag}
                  </text>
                )}

                {node.type !== "junction" && (
                  <text
                    x={node.x}
                    y={node.y - 4.2}
                    textAnchor="middle"
                    fontSize="2.7"
                    fontWeight={
                      node.type === "office" || node.type === "classroom"
                        ? "600"
                        : "500"
                    }
                    fill="var(--ink)"
                  >
                    {node.name.length > 22
                      ? `${node.name.slice(0, 20)}…`
                      : node.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-(--ink-2)">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-(--solid)" />
          {t("navigation.legendOffice")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-(--accent)" />
          {t("navigation.legendLift")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-(--muted)" />
          {t("navigation.legendStairs")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#15803D]" />
          {t("navigation.legendRamp")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-[#16A34A]" />
          {t("navigation.legendStart")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-(--accent)" />
          {t("navigation.legendEnd")}
        </span>
      </div>
    </div>
  );
}
